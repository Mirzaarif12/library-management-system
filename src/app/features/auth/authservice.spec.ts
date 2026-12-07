import { Component } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { Login } from './login/login';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { LoginUser } from './authservice';
import { AuthService } from './authservice';
import { ChangePassword } from './change-password';
import { ForgotPassword } from './forgot-password';
import { ResetPassword } from './reset-password';
import { authInterceptor } from './auth.interceptor';

@Component({ template: '' })
class RenderHost {}

const loginUser: LoginUser = {
  userId: 34,
  name: 'Test administrator',
  email: 'admin@example.test',
  role: 'SuperAdmin',
  isActive: true,
  tokenAdmin: 'test-token',
};

function createService(): AuthService {
  TestBed.configureTestingModule({
    imports: [RenderHost],
    providers: [provideHttpClient(), provideHttpClientTesting()],
  });
  const service = TestBed.inject(AuthService);
  const host = TestBed.createComponent(RenderHost);
  host.detectChanges();
  TestBed.tick();
  return service;
}

const savedSession = {
  user: { id: '34', email: loginUser.email, role: 'admin' },
  token: loginUser.tokenAdmin,
};

describe('AuthService API login and session', () => {
  beforeEach(() => sessionStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    TestBed.inject(HttpTestingController).verify();
  });

  it('starts signed out and finishes session initialization', async () => {
    const auth = createService();
    await auth.ready;
    expect(auth.currentUser()).toBeNull();
    expect(auth.getAccessToken()).toBeNull();
    expect(auth.isSignedIn()).toBe(false);
  });

  it('sends the API contract without trimming the password', () => {
    const auth = createService();
    let accepted = false;
    auth.login('  admin@example.test  ', ' password ').subscribe((response) => {
      accepted = response.status;
    });
    const request = TestBed.inject(HttpTestingController).expectOne(
      '/api/ExternalAuth/LoginExternal',
    );
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ email: loginUser.email, password: ' password ' });
    request.flush({ status: true, errorCode: 0, statusMsg: '', body: loginUser });
    expect(accepted).toBe(true);
    // Request completion alone must not accept a session before response checks.
    expect(auth.isSignedIn()).toBe(false);
  });

  it('maps the confirmed role, saves the session, and never saves a password', () => {
    const auth = createService();
    expect(auth.completeLogin(loginUser)).toBe(true);
    expect(auth.currentUser()).toEqual(savedSession.user);
    expect(auth.isSignedIn()).toBe(true);
    expect(JSON.parse(sessionStorage.getItem('library-session')!)).toEqual(savedSession);
  });

  it('rejects inactive users, unknown roles, and empty tokens', () => {
    const auth = createService();
    for (const user of [
      { ...loginUser, isActive: false },
      { ...loginUser, role: 'UnknownRole' },
      { ...loginUser, tokenAdmin: '   ' },
    ]) {
      expect(auth.completeLogin(user)).toBe(false);
    }
    expect(auth.isSignedIn()).toBe(false);
    expect(sessionStorage.getItem('library-session')).toBeNull();
  });

  it('restores a session after service recreation', async () => {
    const auth = createService();
    auth.completeLogin(loginUser);
    TestBed.resetTestingModule();
    const restored = createService();
    await restored.ready;
    expect(restored.currentUser()).toEqual(savedSession.user);
    expect(restored.getAccessToken()).toBe(loginUser.tokenAdmin);
    expect(restored.isSignedIn()).toBe(true);
  });

  it('discards malformed JSON and releases the guards waiting on ready', async () => {
    sessionStorage.setItem('library-session', '{broken');
    const auth = createService();
    await auth.ready;
    expect(auth.isSignedIn()).toBe(false);
    expect(sessionStorage.getItem('library-session')).toBeNull();
  });

  it('rejects a stored session with an unsupported role', () => {
    sessionStorage.setItem(
      'library-session',
      JSON.stringify({
        ...savedSession,
        user: { ...savedSession.user, role: 'UnknownRole' },
      }),
    );
    const auth = createService();
    expect(auth.isSignedIn()).toBe(false);
    expect(sessionStorage.getItem('library-session')).toBeNull();
  });

  it('does not let broken demo storage prevent real session restoration', () => {
    localStorage.setItem('library-auth-accounts', '{broken');
    sessionStorage.setItem('library-session', JSON.stringify(savedSession));
    expect(createService().isSignedIn()).toBe(true);
  });

  it('clears both memory and saved session on logout', () => {
    const auth = createService();
    auth.completeLogin(loginUser);
    auth.signOut();
    expect(auth.currentUser()).toBeNull();
    expect(auth.getAccessToken()).toBeNull();
    expect(sessionStorage.getItem('library-session')).toBeNull();
  });

  it('keeps login usable in memory when saving storage fails', () => {
    const auth = createService();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Blocked');
    });
    expect(auth.completeLogin(loginUser)).toBe(true);
    expect(auth.isSignedIn()).toBe(true);
  });

  it('initializes signed out when storage access fails', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Blocked');
    });
    const auth = createService();
    await auth.ready;
    expect(auth.isSignedIn()).toBe(false);
  });
});

describe('API login form', () => {
  let fixture: ComponentFixture<Login>;
  let requests: HttpTestingController;
  const backendUser = {
    userId: 34,
    name: 'Admin',
    email: 'admin@example.test',
    role: 'SuperAdmin',
    isActive: true,
    tokenAdmin: 'test-token',
  };

  beforeEach(async () => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [Login],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(Login);
    await fixture.whenStable();
    requests = TestBed.inject(HttpTestingController);
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
  });

  afterEach(() => {
    requests.verify();
    sessionStorage.clear();
  });

  function submit(): void {
    const element = fixture.nativeElement as HTMLElement;
    for (const [id, value] of [
      ['login-email', backendUser.email],
      ['login-password', 'Password123!'],
    ]) {
      const input = element.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    element
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
  }

  it('saves a successful login before opening the dashboard', () => {
    submit();
    requests
      .expectOne('/api/ExternalAuth/LoginExternal')
      .flush({ status: true, body: backendUser });
    expect(TestBed.inject(AuthService).isSignedIn()).toBe(true);
    expect(TestBed.inject(Router).navigateByUrl).toHaveBeenCalledWith('/dashboard');
  });

  it('shows an API failure reported inside HTTP 200 without navigating', () => {
    submit();
    requests
      .expectOne('/api/ExternalAuth/LoginExternal')
      .flush({ status: false, body: null, statusMsg: 'Invalid credentials.' });
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent,
    ).toContain('Invalid credentials.');
    expect(TestBed.inject(Router).navigateByUrl).not.toHaveBeenCalled();
    expect(TestBed.inject(AuthService).isSignedIn()).toBe(false);
  });

  it('prevents duplicate requests and enables retry after an HTTP error', () => {
    submit();
    submit();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    requests
      .expectOne('/api/ExternalAuth/LoginExternal')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    fixture.detectChanges();
    expect(element.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(false);
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Unable to sign in');
    expect(TestBed.inject(Router).navigateByUrl).not.toHaveBeenCalled();
  });

  it('rejects unsupported backend roles', () => {
    submit();
    requests
      .expectOne('/api/ExternalAuth/LoginExternal')
      .flush({ status: true, body: { ...backendUser, role: 'Unknown' } });
    fixture.detectChanges();
    expect(TestBed.inject(AuthService).isSignedIn()).toBe(false);
    expect(TestBed.inject(Router).navigateByUrl).not.toHaveBeenCalled();
  });
});

describe('protected change-password form', () => {
  let fixture: ComponentFixture<ChangePassword>;
  let requests: HttpTestingController;
  const endpoint = '/api/ExternalAuth/ChangePassword';

  beforeEach(async () => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [ChangePassword],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    fixture = TestBed.createComponent(ChangePassword);
    await fixture.whenStable();
    TestBed.inject(AuthService).completeLogin(loginUser);
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    requests = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    requests.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  function fill(
    currentPassword = 'old-password',
    newPassword = 'new-password',
    confirmPassword = newPassword,
  ): void {
    const element = fixture.nativeElement as HTMLElement;
    for (const [id, value] of Object.entries({ currentPassword, newPassword, confirmPassword })) {
      const input = element.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
  }

  function save(): void {
    (fixture.nativeElement as HTMLElement)
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
  }

  it('validates required, different, and matching passwords before calling the API', () => {
    for (const values of [
      ['', '', ''],
      ['old', 'old', 'old'],
      ['old', 'new', 'other'],
      ['   ', 'new', 'new'],
    ]) {
      fill(values[0], values[1], values[2]);
      save();
      requests.expectNone(endpoint);
      expect((fixture.nativeElement as HTMLElement).querySelector('.field-error')).not.toBeNull();
    }
  });

  it('sends the exact body and bearer token, clears passwords, and confirms success', () => {
    fill(' old-password ', ' new-password ', ' new-password ');
    save();
    const request = requests.expectOne(endpoint);
    expect(request.request.method).toBe('POST');
    expect(request.request.headers.get('Authorization')).toBe('Bearer test-token');
    expect(request.request.body).toEqual({
      currentPassword: ' old-password ',
      newPassword: ' new-password ',
      confirmPassword: ' new-password ',
    });
    request.flush({
      status: true,
      errorCode: 0,
      statusMsg: 'Password changed successfully.',
      body: null,
    });
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[role="status"]')?.textContent).toContain(
      'Password changed successfully.',
    );
    expect(
      [...element.querySelectorAll<HTMLInputElement>('input')].every((input) => input.value === ''),
    ).toBe(true);
    expect(TestBed.inject(AuthService).isSignedIn()).toBe(true);
  });

  it('displays HTTP 400 backend messages and permits retry', () => {
    fill();
    save();
    requests
      .expectOne(endpoint)
      .flush(
        { status: false, statusMsg: 'Current password is incorrect.' },
        { status: 400, statusText: 'Bad Request' },
      );
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'Current password is incorrect.',
    );
    expect(element.querySelector('fieldset')!.disabled).toBe(false);
    expect(TestBed.inject(AuthService).isSignedIn()).toBe(true);
  });

  it('shows business errors returned with HTTP 200', () => {
    fill();
    save();
    requests.expectOne(endpoint).flush({
      status: false,
      statusMsg: 'Internal account password is managed by Active Directory.',
    });
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent,
    ).toContain('Active Directory');
  });

  it('clears the session and redirects when CommonAuthorize rejects the token', () => {
    fill();
    save();
    requests.expectOne(endpoint).flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(TestBed.inject(AuthService).isSignedIn()).toBe(false);
    expect(sessionStorage.getItem('library-session')).toBeNull();
    expect(TestBed.inject(Router).navigateByUrl).toHaveBeenCalledWith('/login');
  });

  it('prevents duplicate submissions', () => {
    fill();
    save();
    save();
    requests
      .expectOne(endpoint)
      .flush({ status: true, statusMsg: 'Password changed successfully.' });
  });
});

describe('forgot-password email form', () => {
  let fixture: ComponentFixture<ForgotPassword>;
  let requests: HttpTestingController;
  const endpoint = '/api/ExternalAuth/ForgotPassword';

  beforeEach(async () => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [ForgotPassword],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    fixture = TestBed.createComponent(ForgotPassword);
    await fixture.whenStable();
    requests = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    requests.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  function send(value: string): void {
    const element = fixture.nativeElement as HTMLElement;
    const input = element.querySelector<HTMLInputElement>('#reset-email')!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    element
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
  }

  it('rejects empty and invalid emails without calling the backend', () => {
    for (const value of ['', 'not-an-email']) {
      send(value);
      requests.expectNone(endpoint);
      expect((fixture.nativeElement as HTMLElement).querySelector('.field-error')).not.toBeNull();
    }
  });

  it('posts the trimmed email without bearer authentication and displays confirmation', () => {
    TestBed.inject(AuthService).completeLogin(loginUser);
    send('  member@example.test  ');
    const request = requests.expectOne(endpoint);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ email: 'member@example.test' });
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({ status: true, errorCode: 0, statusMsg: '', body: null });
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[role="status"]')?.textContent,
    ).toContain('receive a verification code');
  });

  it('shows a business error returned inside HTTP 200', () => {
    send('member@example.test');
    requests
      .expectOne(endpoint)
      .flush({ status: false, statusMsg: 'Reset is not available for this account.' });
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent,
    ).toContain('Reset is not available');
  });

  it('allows retry after HTTP errors and shows the backend message', () => {
    send('member@example.test');
    requests
      .expectOne(endpoint)
      .flush(
        { statusMsg: 'Please wait before trying again.' },
        { status: 429, statusText: 'Too Many Requests' },
      );
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Please wait');
    expect(element.querySelector<HTMLButtonElement>('button')!.disabled).toBe(false);
    send('member@example.test');
    requests.expectOne(endpoint).flush({ status: true });
  });

  it('prevents duplicate submissions while the request is pending', () => {
    send('member@example.test');
    (fixture.nativeElement as HTMLElement)
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    requests.expectOne(endpoint).flush({ status: true });
  });
});

describe('reset password using an emailed code', () => {
  let fixture: ComponentFixture<ResetPassword>;
  let requests: HttpTestingController;
  const endpoint = '/api/ExternalAuth/ResetPassword';

  beforeEach(async () => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      imports: [ResetPassword],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    fixture = TestBed.createComponent(ResetPassword);
    await fixture.whenStable();
    requests = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    requests.verify();
    sessionStorage.clear();
    localStorage.clear();
  });

  function fill(
    code = '012345',
    newPassword = 'new-password',
    confirmPassword = newPassword,
  ): void {
    const element = fixture.nativeElement as HTMLElement;
    for (const [id, value] of Object.entries({ code, newPassword, confirmPassword })) {
      const input = element.querySelector<HTMLInputElement>(`#${id}`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
  }
  function reset(): void {
    (fixture.nativeElement as HTMLElement)
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
  }

  it('requires a six-digit code and matching nonblank passwords', () => {
    for (const values of [
      ['', '', ''],
      ['123', 'new', 'new'],
      ['012345', 'new', 'other'],
      ['012345', '   ', '   '],
    ]) {
      fill(values[0], values[1], values[2]);
      reset();
      requests.expectNone(endpoint);
      expect((fixture.nativeElement as HTMLElement).querySelector('.field-error')).not.toBeNull();
    }
  });

  it('sends the code as text without losing leading zeros or attaching a bearer token', () => {
    TestBed.inject(AuthService).completeLogin(loginUser);
    fill(' 012345 ', ' new-password ', ' new-password ');
    reset();
    const request = requests.expectOne(endpoint);
    expect(request.request.method).toBe('POST');
    expect(request.request.headers.has('Authorization')).toBe(false);
    expect(request.request.body).toEqual({
      code: '012345',
      newPassword: ' new-password ',
      confirmPassword: ' new-password ',
    });
    request.flush({ status: true, statusMsg: 'Password has been reset successfully.', body: null });
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[role="status"]')?.textContent).toContain('reset successfully');
    expect(element.querySelector('input')).toBeNull();
    expect(element.querySelector<HTMLAnchorElement>('a')?.getAttribute('href')).toBe('/login');
    expect(TestBed.inject(AuthService).isSignedIn()).toBe(false);
    expect(sessionStorage.getItem('library-session')).toBeNull();
  });

  it('works without any login session', () => {
    fill();
    reset();
    requests.expectOne(endpoint).flush({ status: true, statusMsg: 'Password reset.' });
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('[role="status"]')?.textContent,
    ).toContain('Password reset.');
  });

  it('shows expired and already-used code failures returned with HTTP 200', () => {
    for (const statusMsg of [
      'Verification code has expired. Please request a new one.',
      'Invalid or expired verification code.',
    ]) {
      fill();
      reset();
      requests.expectOne(endpoint).flush({ status: false, statusMsg });
      fixture.detectChanges();
      expect(
        (fixture.nativeElement as HTMLElement).querySelector('[role="alert"]')?.textContent,
      ).toContain(statusMsg);
      expect((fixture.nativeElement as HTMLElement).querySelector('form')).not.toBeNull();
    }
  });

  it('shows HTTP error messages and enables retry without signing out', () => {
    TestBed.inject(AuthService).completeLogin(loginUser);
    fill();
    reset();
    requests
      .expectOne(endpoint)
      .flush({ statusMsg: 'Reset request failed.' }, { status: 400, statusText: 'Bad Request' });
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('Reset request failed.');
    expect(element.querySelector('fieldset')!.disabled).toBe(false);
    expect(TestBed.inject(AuthService).isSignedIn()).toBe(true);
  });

  it('sends only one request while a reset is pending', () => {
    fill();
    reset();
    reset();
    requests.expectOne(endpoint).flush({ status: true });
  });
});
