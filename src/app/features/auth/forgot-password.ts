import { Component, DestroyRef, inject, signal } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { email, form, FormField, required } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService } from './authservice';

@Component({
  selector: 'app-forgot-password',
  imports: [FormField, RouterLink],
  styleUrl: './login/login.css',
  styles: `
    .auth-card {
      box-sizing: border-box;
    }
    .success-message {  
      color: #315b4b;
    }
    .auth-submit:disabled {
      opacity: 0.65;
      cursor: wait;
    }
  `,
  template: `
    <main class="auth-page">
      <section class="auth-card" aria-labelledby="forgot-title">
        <h1 id="forgot-title">Forgot password?</h1>
        <p class="auth-description">Enter your account email to request a verification code.</p>
        @if (message()) {
          <p class="success-message" role="status">{{ message() }}</p>
          <p class="auth-footer"><a routerLink="/reset-password">Enter verification code</a></p>
        }
        @if (errorMessage()) {
          <p class="auth-error" role="alert">{{ errorMessage() }}</p>
        }
        <form class="auth-form" (submit)="send($event)" novalidate [attr.aria-busy]="sending()">
          <label class="auth-field" for="reset-email">Email</label>
          <input
            class="auth-input"
            id="reset-email"
            type="email"
            autocomplete="email"
            [formField]="emailForm.email"
            [readOnly]="sending()"
            [attr.aria-invalid]="emailForm.email().touched() && emailForm.email().invalid()"
            [attr.aria-describedby]="
              emailForm.email().touched() && emailForm.email().invalid()
                ? 'reset-email-error'
                : null
            "
          />
          @if (emailForm.email().touched() && emailForm.email().invalid()) {
            <p class="field-error" id="reset-email-error">
              {{ emailForm.email().errors()[0]?.message }}
            </p>
          }
          <button class="auth-submit" type="submit" [disabled]="sending()">
            {{ sending() ? 'Sending...' : 'Send verification code' }}
          </button>
        </form>
        <p class="auth-footer"><a routerLink="/reset-password">Already have a code?</a></p>
        <p class="auth-footer"><a routerLink="/login">Back to sign in</a></p>
      </section>
    </main>
  `,
})
export class ForgotPassword {
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly details = signal({ email: '' });
  protected readonly sending = signal(false);
  protected readonly message = signal('');
  protected readonly errorMessage = signal('');
  protected readonly emailForm = form(this.details, (path) => {
    required(path.email, { message: 'Enter your email address.' });
    email(path.email, { message: 'Enter a valid email address.' });
  });

  // Handle the form submission
  protected send(event: Event): void {
    event.preventDefault();
    if (this.sending()) return;
    this.message.set('');
    this.errorMessage.set('');
    this.details.update((value) => ({ email: value.email.trim() }));
    this.emailForm.email().markAsTouched();
    if (this.emailForm().invalid()) {
      this.emailForm.email().focusBoundControl();
      return;
    }


    // Send the forgot password request
    this.sending.set(true);
    this.auth
      .forgotPassword(this.details().email)
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.sending.set(false)),
      )
      .subscribe({
        next: (response) => {
          if (!response.status) {
            this.errorMessage.set(
              response.statusMsg || 'Could not request a verification code. Please try again.',
            );
            return;
          }
          this.message.set(
            'If this email is eligible for password reset, you will receive a verification code. Check your inbox and spam folder. The code expires after 15 minutes.',
          );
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
          this.errorMessage.set(message || 'Could not request a verification code. Please try again.');
        },
      });
  }
}
