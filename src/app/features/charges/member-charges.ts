import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormField, form, required, validate } from '@angular/forms/signals';
import { catchError, finalize, forkJoin, of, type Observable } from 'rxjs';
import { AuthService } from '../auth/authservice';
import { LibraryAccountService, type LibraryAccount } from '../auth/library-accountservice';
import { BookService } from '../books/bookservice';
import { BorrowingService } from '../borrowings/borrowingservice';
import { ChargeService } from './chargeservice';
import type { ApiBook, ApiBookCopy, ApiResponse } from '../../models/book';
import type { ApiBorrowing } from '../../models/borrowing';
import type { ApiMemberCharge } from '../../models/member-charge';

@Component({
  selector: 'app-member-charges',
  imports: [DatePipe, DecimalPipe, FormField],
  templateUrl: './member-charges.html',
  styleUrl: './member-charges.css',
})
export class MemberCharges {
  private readonly api = inject(ChargeService);
  private readonly borrowingsApi = inject(BorrowingService);
  private readonly booksApi = inject(BookService);
  private readonly accountsApi = inject(LibraryAccountService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('paymentDialog');
  private readonly proofInput = viewChild<ElementRef<HTMLInputElement>>('proofInput');
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('pageHeading');
  private opener: HTMLElement | null = null;
  private readonly charges = signal<ApiMemberCharge[]>([]);
  private readonly loans = signal<ApiBorrowing[]>([]);
  private readonly books = signal<ApiBook[]>([]);
  private readonly copies = signal<ApiBookCopy[]>([]);
  private readonly accounts = signal<LibraryAccount[]>([]);
  private readonly loaded = signal(false);
  private readonly draft = signal({ method: 'cash', confirmed: false });
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly warning = signal('');
  protected readonly feedback = signal('');
  protected readonly dialogError = signal('');
  protected readonly fileError = signal('');
  protected readonly proof = signal<File | null>(null);
  protected readonly selectedId = signal<number | null>(null);
  protected readonly needsRefresh = signal(false);
  protected readonly downloading = signal<number | null>(null);
  protected readonly search = signal('');
  protected readonly status = signal('all');
  protected readonly page = signal(1);
  protected readonly pageSize = 10;
  protected readonly canEdit = computed(() => this.auth.hasPermission('LibraryMemberCharges', 'edit'));
  protected readonly canPay = computed(() => this.canEdit() && this.loaded() && !this.loading() && !this.saving() && !this.needsRefresh());
  protected readonly paymentForm = form(this.draft, path => {
    required(path.method, { message: 'Choose a payment method.' });
    required(path.confirmed, { message: 'Confirm payment has been received.' });
    validate(path.method, ({ value }) => ['cash', 'bank_transfer', 'qr'].includes(value()) ? null : { kind: 'method', message: 'Choose a supported method.' });
  });
  protected readonly rows = computed(() => {
    const loans = new Map(this.loans().map(item => [item.id, item]));
    const copies = new Map(this.copies().map(item => [item.id, item]));
    const books = new Map(this.books().map(item => [item.id, item]));
    const accounts = new Map(this.accounts().map(item => [item.id, item]));
    return this.charges().map(charge => {
      const loan = loans.get(charge.borrowingId);
      const copy = loan ? copies.get(loan.bookCopyId) : undefined;
      const member = loan ? accounts.get(loan.borrowerId) : undefined;
      const staff = charge.paymentRecordedByUserId ? accounts.get(charge.paymentRecordedByUserId) : undefined;
      return { ...charge, memberName: member?.userName || member?.email || (loan ? `Member #${loan.borrowerId}` : 'Member unavailable'),
        title: copy ? books.get(copy.bookId)?.title ?? `Book #${copy.bookId}` : 'Book details unavailable',
        barcode: copy?.barcode ?? (loan ? `Copy #${loan.bookCopyId}` : ''),
        recordedBy: staff?.userName || (charge.paymentRecordedByUserId ? `Staff #${charge.paymentRecordedByUserId}` : '') };
    }).sort((a, b) => b.id - a.id);
  });
  protected readonly selectedCharge = computed(() => this.rows().find(item => item.id === this.selectedId()) ?? null);
  protected readonly unpaidCount = computed(() => this.charges().filter(item => item.chargeStatus === 'unpaid').length);
  protected readonly unpaidAmount = computed(() => this.charges().filter(item => item.chargeStatus === 'unpaid').reduce((sum, item) => sum + item.amount, 0));
  protected readonly paidCount = computed(() => this.charges().filter(item => item.chargeStatus === 'paid').length);
  protected readonly paidAmount = computed(() => this.charges().filter(item => item.chargeStatus === 'paid').reduce((sum, item) => sum + Math.round(item.amount * 100), 0) / 100);
  protected readonly filtered = computed(() => {
    const query = this.search().trim().toLowerCase();
    return this.rows().filter(item => (this.status() === 'all' || item.chargeStatus === this.status())
      && [item.id, item.borrowingId, item.memberName, item.title, item.barcode, item.reason].join(' ').toLowerCase().includes(query));
  });
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize)));
  protected readonly currentPage = computed(() => Math.min(this.page(), this.pageCount()));
  protected readonly visible = computed(() => this.filtered().slice((this.currentPage() - 1) * this.pageSize, this.currentPage() * this.pageSize));

  constructor() { afterNextRender(() => this.load()); }

  protected load() {
    if (this.saving()) return;
    this.loading.set(true); this.loaded.set(false); this.error.set(''); this.warning.set('');
    forkJoin({ charges: this.api.getCharges(),
      loans: this.lookup(this.borrowingsApi.getBorrowings(), this.auth.hasPermission('LibraryBorrowings', 'view')),
      books: this.lookup(this.booksApi.getBooks(), this.auth.hasPermission('LibraryBooks', 'view')),
      copies: this.lookup(this.booksApi.getBookCopies(), this.auth.hasPermission('LibraryBookCopies', 'view')),
      accounts: this.lookup(this.accountsApi.getLibraryUsers(), this.auth.hasPermission('LibraryUserSuspensions', 'view')),
    }).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.loading.set(false))).subscribe({
      next: response => {
        if (!response.charges.status || response.charges.body === null) {
          this.charges.set([]); this.error.set(response.charges.statusMsg || 'Could not load charges.'); return;
        }
        this.charges.set(response.charges.body);
        this.loans.set(response.loans.status ? response.loans.body ?? [] : []);
        this.books.set(response.books.status ? response.books.body ?? [] : []);
        this.copies.set(response.copies.status ? response.copies.body ?? [] : []);
        this.accounts.set(response.accounts.status ? response.accounts.body ?? [] : []);
        if (![response.loans, response.books, response.copies, response.accounts].every(item => item.status && item.body !== null)) {
          this.warning.set('Some member or catalogue details are unavailable. Verify the charge and loan numbers before recording payment.');
        }
        this.loaded.set(true); this.needsRefresh.set(false);
      },
      error: (error: unknown) => { this.charges.set([]); void this.failure(error, 'Could not load charges. Please refresh.').then(message => this.error.set(message)); },
    });
  }
  private lookup<T>(request: Observable<ApiResponse<T[]>>, allowed: boolean): Observable<ApiResponse<T[]>> {
    const unavailable: ApiResponse<T[]> = { status: false, errorCode: 99, statusMsg: '', body: null };
    return allowed ? request.pipe(catchError(() => of(unavailable))) : of(unavailable);
  }

  protected openPayment(id: number, event: Event) {
    if (!this.canPay() || !this.charges().some(item => item.id === id && item.chargeStatus === 'unpaid')) return;
    this.selectedId.set(id); this.dialogError.set(''); this.fileError.set(''); this.proof.set(null);
    this.paymentForm().reset({ method: 'cash', confirmed: false });
    const input = this.proofInput()?.nativeElement;
    if (input) input.value = '';
    this.opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.dialog().nativeElement.showModal();
    afterNextRender(() => this.dialog().nativeElement.querySelector<HTMLElement>('#payment-title')?.focus(), { injector: this.injector });
  }
  protected selectProof(event: Event) {
    if (!(event.target instanceof HTMLInputElement)) return;
    const file = event.target.files?.[0] ?? null;
    this.proof.set(null); this.fileError.set('');
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') || file.size < 5 || file.size > 5 * 1024 * 1024) {
      this.fileError.set('Select a PDF up to 5 MB.'); return;
    }
    this.proof.set(file);
  }
  protected closeDialog() { if (!this.saving()) this.dialog().nativeElement.close(); }
  protected onCancel(event: Event) { if (this.saving()) event.preventDefault(); }
  protected onClose() {
    this.selectedId.set(null); this.proof.set(null);
    afterNextRender(() => {
      const target = this.opener?.isConnected && !this.opener.hasAttribute('disabled') ? this.opener : this.heading().nativeElement;
      target.focus(); this.opener = null;
    }, { injector: this.injector });
  }
  private formError(message: string) {
    this.dialogError.set(message);
    afterNextRender(() => this.dialog().nativeElement.querySelector<HTMLElement>('#payment-error')?.focus(), { injector: this.injector });
  }
  protected submitPayment() {
    const charge = this.selectedCharge();
    if (!this.canPay() || !charge || charge.chargeStatus !== 'unpaid') return;
    this.dialogError.set('');
    if (this.paymentForm().invalid() || this.fileError()) { this.paymentForm().markAsTouched(); this.formError(this.fileError() || 'Choose a payment method and confirm the payment was received.'); return; }
    const method = this.draft().method;
    if (method !== 'cash' && method !== 'bank_transfer' && method !== 'qr') return;
    this.saving.set(true); this.feedback.set('');
    this.api.recordChargePayment(charge.id, method, this.proof())
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false))).subscribe({
        next: response => {
          if (!response.status) {
            this.needsRefresh.set(true); this.formError(response.statusMsg || 'Payment could not be recorded. Close and refresh before retrying.'); return;
          }
          this.feedback.set(response.statusMsg || 'Payment recorded successfully.');
          this.saving.set(false); this.closeDialog(); this.load();
        },
        error: (error: unknown) => {
          this.needsRefresh.set(true);
          void this.failure(error, 'Payment status is uncertain. Close and refresh before retrying.').then(message => this.formError(message));
        },
      });
  }

  protected downloadProof(charge: ApiMemberCharge) {
    if (this.downloading() !== null || !charge.paymentProof || charge.chargeStatus !== 'paid') return;
    this.error.set(''); this.downloading.set(charge.id);
    this.api.getPaymentProof(charge.id).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.downloading.set(null))).subscribe({
      next: blob => {
        if (!blob.type.toLowerCase().includes('application/pdf')) { this.error.set('Payment proof is unavailable.'); return; }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url; link.download = `payment-proof-${charge.id}.pdf`;
        document.body.append(link); link.click(); link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      },
      error: (error: unknown) => { void this.failure(error, 'Payment proof is unavailable.').then(message => this.error.set(message)); },
    });
  }
  protected setSearch(event: Event) { if (event.target instanceof HTMLInputElement) { this.search.set(event.target.value); this.page.set(1); } }
  protected setStatus(event: Event) { this.status.set(event.target instanceof HTMLSelectElement && ['unpaid', 'paid'].includes(event.target.value) ? event.target.value : 'all'); this.page.set(1); }
  protected changePage(delta: number) { this.page.set(Math.min(this.pageCount(), Math.max(1, this.currentPage() + delta))); }
  protected methodLabel(method: string | null) { return method === 'bank_transfer' ? 'Bank transfer' : method === 'qr' ? 'QR' : method === 'cash' ? 'Cash' : method || 'Not recorded'; }
  private async failure(error: unknown, fallback: string): Promise<string> {
    if (error instanceof HttpErrorResponse) {
      let body: unknown = error.error;
      if (body instanceof Blob) { try { body = JSON.parse(await body.text()) as unknown; } catch { return fallback; } }
      if (typeof body === 'object' && body !== null && 'statusMsg' in body && typeof body.statusMsg === 'string') return body.statusMsg;
    }
    return fallback;
  }
}
