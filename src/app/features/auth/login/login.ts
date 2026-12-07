import { Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AuthService } from '../authservice';
import { Router, RouterLink } from '@angular/router';
import { finalize, EMPTY, switchMap } from 'rxjs';

@Component({
  imports: [ReactiveFormsModule, RouterLink],
  selector: 'app-login',
  styleUrl: './login.css',
  templateUrl: './login.html',
})
export class Login {
  protected readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly errorMessage = signal('');
  protected readonly submitting = signal(false);

  protected readonly loginForm = new FormGroup({
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
  });

  protected submit(): void {
    if (this.submitting()) return;
    this.errorMessage.set('');

    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }

    const { email, password } = this.loginForm.getRawValue();

    this.submitting.set(true);

    this.authService.login(email, password).pipe(
      switchMap((response) => {
        if (!response.status || !response.body) {
          this.errorMessage.set(response.statusMsg || 'Email or password is incorrect.',);
          return EMPTY;
        }

        if (!this.authService.completeLogin(response.body)) {
        this.errorMessage.set('Your account is inactive or your role is not supported.');
        return EMPTY;
        }

        // The token is now available for the interceptor.
        return this.authService.getMyLibraryPermissions();
      }),
      finalize(() => this.submitting.set(false)),
    )
    .subscribe({
      next: (response) => {
        if (!response.status || response.body === null) {
          this.authService.signOut();
          this.errorMessage.set(response.statusMsg || 'Unable to load library permissions.',);
          return;
        }

        const destination = this.authService.currentUser()?.role === 'member' ? '/books' : '/dashboard';

        void this.router.navigateByUrl(destination);
      },
      error: () => {
        this.authService.signOut();
        this.errorMessage.set('Unable to sign in or load your permissions. Please try again.',);
      },
    });
  }
}
