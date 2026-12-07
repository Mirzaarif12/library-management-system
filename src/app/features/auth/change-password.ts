import { Component, DestroyRef, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { form, FormField, required, validate } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService } from './authservice';

@Component({
  selector: 'app-change-password',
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
    .auth-submit:disabled {
      opacity: 0.65;
      cursor: wait;
    }
    .success-message {
      color: #315b4b;
    }
  `,
  template: `
    <main class="auth-page">
      <section class="auth-card" aria-labelledby="password-title">
        <h1 id="password-title">Change password</h1>
        <p class="auth-description">Enter your current password and choose a new password.</p>
        @if (message()) {
          <p class="success-message" role="status">{{ message() }}</p>
        }
        @if (errorMessage()) {
          <p class="auth-error" role="alert">{{ errorMessage() }}</p>
        }
        <form (submit)="save($event)" novalidate [attr.aria-busy]="saving()">
          <fieldset class="auth-form" [disabled]="saving()">
            @for (field of fields; track field.name) {
              <label class="auth-field" [for]="field.name">{{ field.label }}</label>
              <input
                class="auth-input"
                type="password"
                [id]="field.name"
                [formField]="passwordForm[field.name]"
                [autocomplete]="field.autocomplete"
                [attr.aria-invalid]="
                  passwordForm[field.name]().touched() && passwordForm[field.name]().invalid()
                "
                [attr.aria-describedby]="
                  passwordForm[field.name]().touched() && passwordForm[field.name]().invalid()
                    ? field.name + '-error'
                    : null
                "
              />
              @if (passwordForm[field.name]().touched() && passwordForm[field.name]().invalid()) {
                <p class="field-error" [id]="field.name + '-error'">
                  {{ passwordForm[field.name]().errors()[0]?.message }}
                </p>
              }
            }
            <button class="auth-submit" type="submit">
              {{ saving() ? 'Changing password…' : 'Change password' }}
            </button>
          </fieldset>
        </form>
        <p class="auth-footer"><a routerLink="/dashboard">Back to dashboard</a></p>
      </section>
    </main>
  `,
})
export class ChangePassword {
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly passwords = signal({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  protected readonly saving = signal(false);
  protected readonly message = signal('');
  protected readonly errorMessage = signal('');
  protected readonly fields = [
    { name: 'currentPassword', label: 'Current password', autocomplete: 'current-password' },
    { name: 'newPassword', label: 'New password', autocomplete: 'new-password' },
    { name: 'confirmPassword', label: 'Confirm new password', autocomplete: 'new-password' },
  ] as const;

  protected readonly passwordForm = form(this.passwords, (path) => {
    required(path.currentPassword, { message: 'Enter your current password.' });
    required(path.newPassword, { message: 'Enter a new password.' });
    required(path.confirmPassword, { message: 'Confirm your new password.' });
    for (const key of ['currentPassword', 'newPassword'] as const) {
      validate(path[key], ({ value }) =>
        value() && !value().trim()
          ? { kind: 'blank', message: 'Password cannot contain only spaces.' }
          : null,
      );
    }
    validate(path.newPassword, ({ value, valueOf }) =>
      value() && value() === valueOf(path.currentPassword)
        ? { kind: 'unchanged', message: 'New password must be different from current password.' }
        : null,
    );
    validate(path.confirmPassword, ({ value, valueOf }) =>
      value() && value() !== valueOf(path.newPassword)
        ? { kind: 'mismatch', message: 'Passwords do not match.' }
        : null,
    );
  });

  protected save(event: Event): void {
    event.preventDefault();
    if (this.saving()) return;
    this.message.set('');
    this.errorMessage.set('');
    for (const field of this.fields) this.passwordForm[field.name]().markAsTouched();
    const invalidField = this.fields.find((field) => this.passwordForm[field.name]().invalid());
    if (invalidField) {
      this.passwordForm[invalidField.name]().focusBoundControl();
      return;
    }

    this.saving.set(true);
    this.auth
      .changePassword(this.passwords())
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.saving.set(false)),
      )
      .subscribe({
        next: (response) => {
          if (!response.status) {
            this.errorMessage.set(response.statusMsg || 'Could not change your password.');
            return;
          }
          this.passwordForm().reset({ currentPassword: '', newPassword: '', confirmPassword: '' });
          this.message.set(response.statusMsg || 'Password changed successfully.');
        },
        error: (error: unknown) => {
          if (error instanceof HttpErrorResponse && error.status === 401) return;
          const body: unknown = error instanceof HttpErrorResponse ? error.error : null;
          const message =
            typeof body === 'object' &&
            body !== null &&
            'statusMsg' in body &&
            typeof body.statusMsg === 'string'
              ? body.statusMsg
              : '';
          this.errorMessage.set(message || 'Could not change your password. Please try again.');
        },
      });
  }
}
