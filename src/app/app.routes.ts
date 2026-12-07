import { Routes } from '@angular/router';
import { authGuard, roleGuard, permissionGuard } from './features/auth/authguard';

export const routes: Routes = [
    { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
    { path: 'forgot-password', loadComponent: () => import('./features/auth/forgot-password').then((m) => m.ForgotPassword) },
    { path: 'reset-password', loadComponent: () => import('./features/auth/reset-password').then((m) => m.ResetPassword) },
    { path: 'change-password', loadComponent: () => import('./features/auth/change-password').then((m) => m.ChangePassword), canActivate: [authGuard] },
    { path: 'dashboard', loadComponent: () => import('./features/dashboard/dashboard').then((m) => m.Dashboard), canActivate: [authGuard] },
    { path: 'books', loadComponent: () => import('./features/books/books').then((m) => m.Books), canActivate: [authGuard] },
    { path: 'my-loans', loadComponent: () => import('./features/member-portal/my-loans/my-loans').then((m) => m.MyLoans), canActivate: [authGuard]},
    { path: 'my-reservations', loadComponent: () => import('./features/member-portal/my-reservations/my-reservations').then((m) => m.MyReservations), canActivate: [authGuard]},
    { path: 'members', loadComponent: () => import('./features/members/members').then((m) => m.Members), canActivate: [authGuard, roleGuard], data: { roles: ['admin', 'staff'] } },
    { path: 'borrowings', loadComponent: () => import('./features/borrowings/borrowings').then((m) => m.Borrowings), canActivate: [authGuard, permissionGuard], data: { permissionModule: 'LibraryBorrowings', permissionAction: 'view' } },
    { path: 'returns', loadComponent: () => import('./features/returns/returns').then((m) => m.Returns), canActivate: [authGuard, permissionGuard], data: { permissionModule: 'LibraryBorrowings', permissionAction: 'edit' } },
    { path: 'reports', loadComponent: () => import('./features/reports/reports').then((m) => m.Reports), canActivate: [authGuard, roleGuard], data: { roles: ['admin'] } },
    { path: 'reservations', loadComponent: () => import('./features/reservations/reservation-queue/reservation-queue').then((m) => m.ReservationQueue), canActivate: [authGuard, permissionGuard], data: { permissionModule: 'LibraryReservations', permissionAction: 'view' } },
    { path: 'staff-accounts', loadComponent: () => import('./features/auth/staff-accounts/staff-accounts').then((m) => m.StaffAccounts), canActivate: [authGuard, roleGuard, permissionGuard], data: { roles: ['admin'], permissionModule: 'LibraryUserSuspensions', permissionAction: 'view' } },
    { path: 'login', loadComponent: () => import('./features/auth/login/login').then((m) => m.Login) },
    { path: 'signup', redirectTo: 'login', pathMatch: 'full' },

    { path: 'master-data/material-types', loadComponent: () => import('./features/master-data/material-types').then(m => m.MaterialTypes), canActivate: [authGuard, roleGuard, permissionGuard], data: { roles: ['admin', 'staff'], permissionModule: 'LibraryMaterialTypes', permissionAction: 'view' } },
    { path: 'master-data/locations', loadComponent: () => import('./features/master-data/locations').then(m => m.Locations), canActivate: [authGuard, roleGuard, permissionGuard], data: { roles: ['admin', 'staff'], permissionModule: 'LibraryLocations', permissionAction: 'view' } },
    { path: 'master-data', pathMatch: 'full', loadComponent: () => import('./features/master-data/master-data').then(m => m.MasterData), canActivate: [authGuard, roleGuard], data: { roles: ['admin', 'staff'] } },
    { path: 'policies', loadComponent: () => import('./features/policies/policies').then(m => m.Policies), canActivate: [authGuard, roleGuard, permissionGuard], data: { roles: ['admin', 'staff'], permissionModule: 'LibraryPolicies', permissionAction: 'view' } },
    
    { path: 'member-charges', loadComponent: () => import('./features/charges/member-charges').then(m => m.MemberCharges), canActivate: [authGuard, roleGuard, permissionGuard], data: { roles: ['admin', 'staff'], permissionModule: 'LibraryMemberCharges', permissionAction: 'view' } },
     { path: 'inventory', loadComponent: () => import('./features/books/inventory/inventory').then(m => m.Inventory), canActivate: [authGuard, roleGuard, permissionGuard], data: { roles: ['admin', 'staff'], permissionModule: 'LibraryInventoryAdjustments', permissionAction: 'view' } },
    //{ path: '**', redirectTo: 'dashboard'},
];
