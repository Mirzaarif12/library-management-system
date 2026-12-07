import { Component, DestroyRef, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { form, FormField, required, validate } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService } from './authservice';

@Component({
  selector: 'app-reset-password',
  imports: [FormField, RouterLink],
  styleUrl: './login/login.css',
  styles: `
    .auth-card {
      box-sizing: border-box;
    }
    fieldset {
      border: 0;
      margin: 0;
      padding: 0;
      min-width: 0;
    }
    .success-message {
      color: #315b4b;
    }
  `,
  template: `
    <main class="auth-page">
      <section class="auth-card" aria-labelledby="reset-title">
        <h1 id="reset-title">Reset password</h1>
        @if (message()) {
          <p class="success-message" role="status">{{ message() }}</p>
          <p class="auth-footer"><a routerLink="/login">Sign in with your new password</a></p>
        } @else {
          <p class="auth-description">
            Enter the six-digit code from your email and choose a new password. Use your latest code
            within 15 minutes of requesting it.
          </p>
          @if (errorMessage()) {
            <p class="auth-error" role="alert">{{ errorMessage() }}</p>
          }
          <form (submit)="reset($event)" novalidate [attr.aria-busy]="saving()">
            <fieldset class="auth-form" [disabled]="saving()">
              @for (field of fields; track field.name) {
                <label class="auth-field" [for]="field.name">{{ field.label }}</label>
                <input
                  class="auth-input"
                  [id]="field.name"
                  [type]="field.name === 'code' ? 'text' : 'password'"
                  [attr.inputmode]="field.name === 'code' ? 'numeric' : null"
                  [autocomplete]="field.name === 'code' ? 'one-time-code' : 'new-password'"
                  [formField]="resetForm[field.name]"
                  [attr.aria-invalid]="
                    resetForm[field.name]().touched() && resetForm[field.name]().invalid()
                  "
                  [attr.aria-describedby]="
                    resetForm[field.name]().touched() && resetForm[field.name]().invalid()
                      ? field.name + '-error'
                      : null
                  "
                />
                @if (resetForm[field.name]().touched() && resetForm[field.name]().invalid()) {
                  <p class="field-error" [id]="field.name + '-error'">
                    {{ resetForm[field.name]().errors()[0]?.message }}
                  </p>
                }
              }
              <button class="auth-submit" type="submit">
                {{ saving() ? 'Resetting...' : 'Reset password' }}
              </button>
            </fieldset>
          </form>
          <p class="auth-footer"><a routerLink="/forgot-password">Request a new code</a></p>
          <p class="auth-footer"><a routerLink="/login">Back to sign in</a></p>
        }
      </section>
    </main>
  `,
})
export class ResetPassword {
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly details = signal({ code: '', newPassword: '', confirmPassword: '' });
  protected readonly saving = signal(false);
  protected readonly message = signal('');
  protected readonly errorMessage = signal('');
  protected readonly fields = [
    { name: 'code', label: 'Verification code' },
    { name: 'newPassword', label: 'New password' },
    { name: 'confirmPassword', label: 'Confirm new password' },
  ] as const;
  protected readonly resetForm = form(this.details, (path) => {
    required(path.code, { message: 'Enter your verification code.' });
    required(path.newPassword, { message: 'Enter a new password.' });
    required(path.confirmPassword, { message: 'Confirm your new password.' });
    validate(path.code, ({ value }) =>
      value() && !/^\d{6}$/.test(value().trim())
        ? { kind: 'code', message: 'Enter the six-digit code from your email.' }
        : null,
    );
    validate(path.newPassword, ({ value }) =>
      value() && !value().trim()
        ? { kind: 'blank', message: 'Password cannot contain only spaces.' }
        : null,
    );
    validate(path.confirmPassword, ({ value, valueOf }) =>
      value() && value() !== valueOf(path.newPassword)
        ? { kind: 'mismatch', message: 'Passwords do not match.' }
        : null,
    );
  });

  protected reset(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;
    this.errorMessage.set('');
    for (const field of this.fields) this.resetForm[field.name]().markAsTouched();
    const invalid = this.fields.find((field) => this.resetForm[field.name]().invalid());
    if (invalid) {
      this.resetForm[invalid.name]().focusBoundControl();
      return;
    }
    this.saving.set(true);
    this.auth
      .resetPassword(this.details())
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: (response) => {
          if (!response.status) {
            this.errorMessage.set(
              response.statusMsg || 'Could not reset your password. Please try again.',
            );
            return;
          }
          this.resetForm().reset({ code: '', newPassword: '', confirmPassword: '' });
          this.auth.signOut();
          this.message.set(response.statusMsg || 'Password has been reset successfully.');
        },
        error: (error: unknown) => {
          const body: unknown = error instanceof HttpErrorResponse ? error.error : null;
          const message =
            typeof body === 'object' &&
            body !== null &&
            'statusMsg' in body &&
            typeof body.statusMsg === 'string'
              ? body.statusMsg
              : '';
          this.errorMessage.set(message || 'Could not reset your password. Please try again.');
        },
      });
  }
}
