import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './authservice';

const publicAuthPaths = new Set([
  '/api/externalauth/loginexternal',
  '/api/externalauth/forgotpassword',
  '/api/externalauth/resetpassword',
]);

export const authInterceptor: HttpInterceptorFn = (request, next) => {
  // Only send credentials to the API reached through our configured proxy.
  const path = request.url.split(/[?#]/, 1)[0].replace(/\/+$/, '').toLowerCase();
  if (!path.startsWith('/api/') || publicAuthPaths.has(path)) {
    return next(request);
  }

  const auth = inject(AuthService);
  const router = inject(Router);
  const token = auth.getAccessToken();

  if (!token || request.headers.has('Authorization')) {
    return next(request);
  }

  const authenticatedRequest = request.clone({
    setHeaders: { Authorization: `Bearer ${token}` },
  });

  return next(authenticatedRequest).pipe(
    catchError((error: unknown) => {
      // A delayed failure from an old session must not clear a newer login.
      if (
        error instanceof HttpErrorResponse &&
        error.status === 401 &&
        auth.getAccessToken() === token
      ) {
        auth.signOut();
        void router.navigateByUrl('/login');
      }

      return throwError(() => error);
    }),
  );
};
