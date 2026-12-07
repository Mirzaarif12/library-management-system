import { inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { type CanActivateFn, Router } from '@angular/router';
import { AuthService } from './authservice';
import type { UserRole } from '../../models/user';

export const authGuard: CanActivateFn = async () => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const platformId = inject(PLATFORM_ID);

  // The server cannot read the browser's sessionStorage.
  if (!isPlatformBrowser(platformId)) return true;

  await authService.ready;

  return authService.isSignedIn()
    ? true
    : router.createUrlTree(['/login']);
};

// The roleGuard is used to restrict access to routes based on the user's role.
export const roleGuard: CanActivateFn = async (route) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const platformId = inject(PLATFORM_ID);

  if (!isPlatformBrowser(platformId)) return true;

  await authService.ready;

  const user = authService.currentUser();
  const allowedRoles = route.data['roles'] as UserRole[] | undefined;

  if (!user || !authService.isSignedIn()) {
    return router.createUrlTree(['/login']);
  }

  if (!allowedRoles?.includes(user.role)) {
    return router.createUrlTree(['/dashboard']);
  }

  return true;
};

// Check page access using the loaded library permissions.
export const permissionGuard: CanActivateFn = async (route) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const platformId = inject(PLATFORM_ID);

  if (!isPlatformBrowser(platformId)) return true;

  // Session restoration also loads the current permissions.
  await authService.ready;

  if (!authService.isSignedIn()) {
    return router.createUrlTree(['/login']);
  }

  const module: unknown = route.data['permissionModule'];
  const action: unknown = route.data['permissionAction'] ?? 'view';

  if (
    typeof module !== 'string' ||
    (
      action !== 'view' &&
      action !== 'create' &&
      action !== 'edit' &&
      action !== 'delete'
    )
  ) {
    return router.createUrlTree(['/books']);
  }

  const allowed =
    authService.hasPermission(module, 'view') &&
    authService.hasPermission(module, action);

  return allowed ? true : router.createUrlTree(['/books']);
};