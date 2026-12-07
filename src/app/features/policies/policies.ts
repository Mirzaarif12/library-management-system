import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize, forkJoin } from 'rxjs';
import { AuthService } from '../auth/authservice';
import { PolicyService } from './policy.service';
import type { LibraryPolicy, RuleCalculation, RuleSeverity } from '../../models/policy';

function malaysiaDate() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

const integer = [Validators.required, Validators.min(1), Validators.max(2147483647), Validators.pattern(/^\d+$/)];
const money = [Validators.required, Validators.min(0), Validators.max(9999999999.99), Validators.pattern(/^\d+(\.\d{1,2})?$/)];

@Component({
  selector: 'app-policies',
  imports: [DatePipe, DecimalPipe, ReactiveFormsModule],
  templateUrl: './policies.html',
  styleUrl: './policies.css',
})
export class Policies {
  private readonly api = inject(PolicyService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('policyDialog');
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('pageHeading');
  private opener: HTMLElement | null = null;
  private readonly fb = inject(FormBuilder).nonNullable;

  protected readonly policies = signal<LibraryPolicy[]>([]);
  protected readonly current = signal<LibraryPolicy | null>(null);
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly dialogError = signal('');
  protected readonly currentMessage = signal('');
  protected readonly showForm = signal(false);
  protected readonly submitted = signal(false);
  protected readonly today = malaysiaDate();
  protected readonly canView = computed(() => {
    const role = this.auth.currentUser()?.role;
    return (role === 'admin' || role === 'staff') && this.auth.hasPermission('LibraryPolicies', 'view');
  });
  protected readonly canCreate = computed(() => this.auth.currentUser()?.role === 'admin' && this.auth.hasPermission('LibraryPolicies', 'create'));
  protected readonly form = this.fb.group({
    borrowingDurationDays: [0, integer], maxBooksPerUser: [0, integer],
    maxReservePerUser: [0, integer], reservationPickupHours: [0, integer],
    overdueChargePerDay: [0, money], effectiveFrom: ['', Validators.required],
    damageRules: this.fb.array((['minor', 'moderate', 'severe', 'lost'] as const).map(severity => this.fb.group({
      severity: this.fb.control<RuleSeverity>(severity),
      calculationType: this.fb.control<RuleCalculation>('fixed', [Validators.required, Validators.pattern(/^(fixed|percentage)$/)]),
      calculationValue: [0, money],
    }))),
  });

  constructor() { afterNextRender(() => this.load()); }

  protected load() {
    if (!this.canView() || this.loading() || this.saving()) return;
    this.loading.set(true);
    this.error.set('');
    forkJoin({ policies: this.api.getPolicies(), current: this.api.getCurrentPolicy() })
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.loading.set(false)))
      .subscribe({
        next: response => {
          if (!response.policies.status) {
            this.policies.set([]); this.current.set(null);
            this.error.set(response.policies.statusMsg || 'Could not load policies.'); return;
          }
          this.policies.set(response.policies.body ?? []);
          this.current.set(response.current.status ? response.current.body : null);
          this.currentMessage.set(response.current.status ? '' : response.current.statusMsg || 'Current policy is unavailable.');
        },
        error: (error: unknown) => { this.policies.set([]); this.current.set(null); this.error.set(this.failure(error)); },
      });
  }

  protected openForm(event: Event) {
    if (!this.canCreate() || this.loading() || this.saving()) return;
    const current = this.current();
    this.form.patchValue({
      borrowingDurationDays: current?.borrowingDurationDays ?? 0,
      maxBooksPerUser: current?.maxBooksPerUser ?? 0,
      maxReservePerUser: current?.maxReservePerUser ?? 0,
      reservationPickupHours: current?.reservationPickupHours ?? 0,
      overdueChargePerDay: current?.overdueChargePerDay ?? 0,
      effectiveFrom: '',
    });
    for (const group of this.form.controls.damageRules.controls) {
      const rule = current?.damageRules.find(item => item.severity === group.controls.severity.value);
      group.patchValue({ calculationType: rule?.calculationType ?? 'fixed', calculationValue: rule?.calculationValue ?? 0 });
    }
    this.submitted.set(false); this.dialogError.set(''); this.message.set('');
    this.opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.showForm.set(true);
    this.dialog()?.nativeElement.showModal();
    afterNextRender(() => this.dialog()?.nativeElement.querySelector<HTMLElement>('#new-policy-heading')?.focus(), { injector: this.injector });
  }

  protected closeForm() { if (!this.saving()) this.dialog()?.nativeElement.close(); }

  protected onCancel(event: Event) { if (this.saving()) event.preventDefault(); }

  protected onClose() {
    this.showForm.set(false);
    afterNextRender(() => {
      const target = this.opener?.isConnected && !this.opener.hasAttribute('disabled') ? this.opener : this.heading().nativeElement;
      target.focus(); this.opener = null;
    }, { injector: this.injector });
  }

  private formError(message: string) {
    this.dialogError.set(message);
    afterNextRender(() => this.dialog()?.nativeElement.querySelector<HTMLElement>('#policy-form-error')?.focus(), { injector: this.injector });
  }

  protected save() {
    if (!this.canCreate() || this.saving()) return;
    this.submitted.set(true); this.form.markAllAsTouched(); this.dialogError.set('');
    if (this.form.invalid) { this.formError('Complete every field using the allowed values.'); return; }
    const request = this.form.getRawValue();
    if (request.effectiveFrom < malaysiaDate()) { this.formError('Effective date must be today or a future date.'); return; }
    if (request.damageRules.some(rule => rule.calculationType === 'percentage' && rule.calculationValue > 100)) {
      this.formError('Percentages must be between 0 and 100.'); return;
    }
    this.saving.set(true);
    this.api.createPolicy(request).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false)))
      .subscribe({
        next: response => {
          if (!response.status) { this.formError(response.statusMsg || 'Could not create policy.'); return; }
          this.message.set(response.statusMsg || 'Policy version created.');
          this.saving.set(false); this.closeForm(); this.load();
        },
        error: (error: unknown) => this.formError(this.failure(error)),
      });
  }

  private failure(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      const body: unknown = error.error;
      if (typeof body === 'object' && body !== null && 'statusMsg' in body && typeof body.statusMsg === 'string') return body.statusMsg;
    }
    return 'Could not complete the policy request. Please try again.';
  }
}
