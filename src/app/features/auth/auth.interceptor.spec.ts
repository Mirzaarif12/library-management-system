import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './authservice';

describe('authInterceptor', () => {
  let http: HttpClient;
  let requests: HttpTestingController;
  let token: string | null;
  const signOut = vi.fn();
  const navigateByUrl = vi.fn().mockResolvedValue(true);

  beforeEach(() => {
    token = 'test-token';
    signOut.mockReset().mockImplementation(() => { token = null; });
    navigateByUrl.mockClear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { getAccessToken: () => token, signOut } },
        { provide: Router, useValue: { navigateByUrl } },
      ],
    });
    http = TestBed.inject(HttpClient);
    requests = TestBed.inject(HttpTestingController);
  });

  afterEach(() => requests.verify());

  it('attaches the saved bearer token to an API request', () => {
    http.get('/api/books').subscribe();
    const request = requests.expectOne('/api/books');
    expect(request.request.headers.get('Authorization')).toBe('Bearer test-token');
    request.flush([]);
  });

  it('leaves anonymous requests without an authorization header', () => {
    token = null;
    http.get('/api/books').subscribe();
    const request = requests.expectOne('/api/books');
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush([]);
  });

  it('does not send tokens to external URLs or public account endpoints', () => {
    for (const url of [
      'https://example.com/api/books',
      '//example.com/api/books',
      '/api/ExternalAuth/LoginExternal',
      '/api/ExternalAuth/ForgotPassword',
      '/api/ExternalAuth/ResetPassword?source=email',
    ]) {
      http.post(url, {}).subscribe({ error: () => undefined });
      const request = requests.expectOne(url);
      expect(request.request.headers.has('Authorization')).toBe(false);
      request.flush({}, { status: 401, statusText: 'Unauthorized' });
    }
    expect(signOut).not.toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('clears a rejected session, redirects, and forwards the 401 error', () => {
    let receivedError: unknown;
    http.get('/api/books').subscribe({ error: (error: unknown) => { receivedError = error; } });
    requests.expectOne('/api/books').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(signOut).toHaveBeenCalledOnce();
    expect(token).toBeNull();
    expect(navigateByUrl).toHaveBeenCalledWith('/login');
    expect(receivedError).toBeInstanceOf(HttpErrorResponse);
  });

  it('does not clear a session for permission, server, or network errors', () => {
    for (const status of [403, 500, 0]) {
      http.get('/api/books').subscribe({ error: () => undefined });
      const request = requests.expectOne('/api/books');
      if (status === 0) {
        request.error(new ProgressEvent('error'));
      } else {
        request.flush({}, { status, statusText: 'Error' });
      }
    }
    expect(signOut).not.toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('preserves an explicit authorization header', () => {
    http.get('/api/books', { headers: { Authorization: 'Bearer other-token' } }).subscribe();
    const request = requests.expectOne('/api/books');
    expect(request.request.headers.get('Authorization')).toBe('Bearer other-token');
    request.flush([]);
  });

  it('does not invalidate a newer login when an old request fails', () => {
    http.get('/api/books').subscribe({ error: () => undefined });
    token = 'new-token';
    requests.expectOne('/api/books').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(signOut).not.toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });
});
