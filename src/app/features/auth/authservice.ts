import { Service, afterNextRender, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import type { User } from '../../models/user';
import { environment } from '../../../environments/environment';
import { tap, firstValueFrom } from 'rxjs';

export interface LoginUser {
  userId: number;
  name: string;
  email: string;
  role: string;
  isActive: boolean;
  tokenAdmin: string;
}

export interface LoginResponse {
  status: boolean;
  errorCode: number;
  statusMsg: string;
  body: LoginUser | null;
}

export interface LibraryPermission {
  userRoleId: number;
  module: string;
  canView: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  isActive: boolean;
}

export interface LibraryPermissionsResponse {
  status: boolean;
  errorCode: number | null;
  statusMsg: string;
  body: LibraryPermission[] | null;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

export interface PasswordResponse {
  status: boolean;
  errorCode: number;
  statusMsg: string;
  body: null;
}

export interface ResetPasswordRequest {
  code: string;
  newPassword: string;
  confirmPassword: string;
}

export interface AuthSession {
  user: User;
  token: string;
}

const SESSION_KEY = 'library-session';

function isAuthSession(value: unknown): value is AuthSession {
  if (typeof value !== 'object' || value === null) return false;
  if (!('token' in value) || typeof value.token !== 'string' || !value.token.trim()) return false;
  if (!('user' in value) || typeof value.user !== 'object' || value.user === null) return false;

  const user = value.user;
  return (
    'id' in user &&
    typeof user.id === 'string' &&
    user.id.trim() !== '' &&
    'email' in user &&
    typeof user.email === 'string' &&
    user.email.trim() !== '' &&
    'role' in user &&
    (user.role === 'admin'|| user.role === 'member' || user.role === 'staff')
  );
}

@Service()
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly user = signal<User | null>(null);
  private readonly accessToken = signal<string | null>(null);

  // Keep permissions in the service; components can only read them.
  private readonly permissionRecords = signal<LibraryPermission[]>([]);
  readonly libraryPermissions = this.permissionRecords.asReadonly();

  readonly currentUser = this.user.asReadonly();
  readonly isSignedIn = computed(() => this.currentUser() !== null && !!this.accessToken());



  private resolveReady!: () => void;
  readonly ready = new Promise<void>((resolve) => {
    this.resolveReady = resolve;
  });

  constructor() {
    // Session storage is only available in the browser, after rendering.
    afterNextRender(() => {
      void this.restoreSession().finally(() => {
        this.resolveReady();
      });
    });
  }

  private readonly authApiBaseUrl = environment.authApiBaseUrl;
  private readonly sharedApiBaseUrl = environment.sharedApiBaseUrl;

  login(email: string, password: string) {
    return this.http.post<LoginResponse>(`${this.authApiBaseUrl}/LoginExternal`, {
      email: email.trim(),
      password,
    });
  }

  // Retrieve the logged-in user's active library permissions.
  getMyLibraryPermissions() {
    const token = this.getAccessToken();

    return this.http.get<LibraryPermissionsResponse>(`${this.sharedApiBaseUrl}/UserRoles/GetMyLibraryPermissions`).pipe(tap((response) => {
      // Ignore a response belonging to an older session.
      if (this.getAccessToken() !== token) return;

      this.permissionRecords.set(response.status && response.body !== null ? response.body.filter((permission) => permission.isActive): [],);}),
    );
  }

  // Check permissions already loaded for the current session.
  hasPermission( module: string, action: 'view' | 'create' | 'edit' | 'delete',): boolean {
    const fields = { view: 'canView', create: 'canCreate', edit: 'canEdit', delete: 'canDelete' } as const;

    return ( this.isSignedIn() && this.libraryPermissions().some(
      (permission) => permission.isActive && permission.module === module && permission[fields[action]])
    );
  }

  getAccessToken(): string | null {
    return this.accessToken();
  }

  changePassword(request: ChangePasswordRequest) {
    return this.http.post<PasswordResponse>(`${this.authApiBaseUrl}/ChangePassword`, request);
  }

  forgotPassword(email: string) {
    return this.http.post<PasswordResponse>(`${this.authApiBaseUrl}/ForgotPassword`, {
      email: email.trim(),
    });
  }

  resetPassword(request: ResetPasswordRequest) {
    return this.http.post<PasswordResponse>(`${this.authApiBaseUrl}/ResetPassword`, {
      ...request,
      code: request.code.trim(),
    });
  }

  completeLogin(backendUser: LoginUser): boolean {
    // Translate confirmed backend roles into the existing UI categories.
    let role: User['role'] | null = null;

  switch (backendUser.role) { 
    case 'SuperAdmin': case 'Admin': role = 'admin'; break;

    case 'Librarian': role = 'staff';
      break;

    case 'Teacher': case 'Student': role = 'member';
      break;
  }

    if (!backendUser.isActive || !backendUser.tokenAdmin.trim() || role === null || !Number.isInteger(backendUser.userId) || backendUser.userId <= 0 || !backendUser.email.trim()) {
      return false;
    }

  const user: User = {
   id: String(backendUser.userId), email: backendUser.email, role,
  };
    
    this.permissionRecords.set([]);
    this.user.set(user);
    this.accessToken.set(backendUser.tokenAdmin);

    try {
      const session: AuthSession = { user, token: backendUser.tokenAdmin };
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch {
      // Login remains usable in memory if browser storage is unavailable.
    }
    return true;
  }

  signOut(): void {
    this.permissionRecords.set([]);
    this.user.set(null);
    this.accessToken.set(null);
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // The in-memory session is still cleared when storage is unavailable.
    }
  }

  private async restoreSession(): Promise<void> {
    let restoringToken: string | null = null;

    try {
      const saved = sessionStorage.getItem(SESSION_KEY);
      if (!saved) return;

      const parsed: unknown = JSON.parse(saved);

      if (!isAuthSession(parsed)) {
        this.signOut();
        return;
      }

      restoringToken = parsed.token;

      this.user.set({id: parsed.user.id, email: parsed.user.email, role: parsed.user.role});
      this.accessToken.set(parsed.token);

      // Fetch current permissions rather than trusting saved permissions.
      const response = await firstValueFrom(
        this.getMyLibraryPermissions(),
      );

      // An older request must not affect a newer login.
      if (this.getAccessToken() !== restoringToken) return;

      if (!response.status || response.body === null) {
        this.signOut();
      }
    } catch {
      if (restoringToken === null || this.getAccessToken() === restoringToken ) {
        this.signOut(); 
      }
    }
  }

}
