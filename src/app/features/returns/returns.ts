import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormField, form, maxLength, required, validate } from '@angular/forms/signals';
import { catchError, finalize, forkJoin, of, type Observable } from 'rxjs';
import { AuthService } from '../auth/authservice';
import { LibraryAccountService, type LibraryAccount } from '../auth/library-accountservice';
import { BookService } from '../books/bookservice';
import { BorrowingService } from '../borrowings/borrowingservice';
import type { ApiBook, ApiBookCopy, ApiLocation, ApiResponse } from '../../models/book';
import type { ApiBorrowing, ReturnBorrowingRequest, ReturnBorrowingResult, ReturnCondition } from '../../models/borrowing';

function malaysiaToday() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

@Component({
  selector: 'app-returns',
  imports: [DatePipe, DecimalPipe, FormField],
  templateUrl: './returns.html',
  styleUrl: './returns.css',
})
export class Returns {
  private readonly api = inject(BorrowingService);
  private readonly booksApi = inject(BookService);
  private readonly accountsApi = inject(LibraryAccountService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('returnDialog');
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('pageHeading');
  private opener: HTMLElement | null = null;
  private readonly loans = signal<ApiBorrowing[]>([]);
  private readonly books = signal<ApiBook[]>([]);
  private readonly copies = signal<ApiBookCopy[]>([]);
  private readonly accounts = signal<LibraryAccount[]>([]);
  private readonly locations = signal<ApiLocation[]>([]);
  private readonly today = signal(malaysiaToday());
  private readonly loaded = signal(false);
  private readonly draft = signal({ severity: '', responsibility: '', locationId: '', notes: '' });

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly lookupWarning = signal('');
  protected readonly feedback = signal('');
  protected readonly dialogError = signal('');
  protected readonly needsRefresh = signal(false);
  protected readonly selected = signal<number | null>(null);
  protected readonly condition = signal<ReturnCondition>('good');
  protected readonly assessment = signal<ReturnBorrowingResult | null>(null);
  protected readonly lastCondition = signal<ReturnCondition>('good');
  protected readonly search = signal('');
  protected readonly filter = signal('all');
  protected readonly page = signal(1);
  protected readonly pageSize = 10;
  protected readonly canEdit = computed(() => this.auth.hasPermission('LibraryBorrowings', 'edit'));
  protected readonly activeLocations = computed(() => this.locations().filter(location => location.isActive));
  protected readonly canProcess = computed(() => this.canEdit() && this.loaded() && !this.loading() && !this.saving() && !this.needsRefresh());
  private readonly bookMap = computed(() => new Map(this.books().map(book => [book.id, book])));
  private readonly copyMap = computed(() => new Map(this.copies().map(copy => [copy.id, copy])));
  private readonly accountMap = computed(() => new Map(this.accounts().map(account => [account.id, account])));
  protected readonly activeLoans = computed(() => this.loans().filter(loan => loan.borrowingStatus === 'active').map(loan => {
    const copy = this.copyMap().get(loan.bookCopyId);
    const account = this.accountMap().get(loan.borrowerId);
    const due = Date.parse(`${loan.dueDate.slice(0, 10)}T00:00:00Z`);
    const today = Date.parse(`${this.today()}T00:00:00Z`);
    return { ...loan, memberName: account?.userName || account?.email || `Member #${loan.borrowerId}`,
      title: copy ? this.bookMap().get(copy.bookId)?.title ?? `Book #${copy.bookId}` : 'Book details unavailable',
      barcode: copy?.barcode || `Copy #${loan.bookCopyId}`,
      overdueDays: Number.isFinite(due) ? Math.max(0, Math.round((today - due) / 86400000)) : null };
  }));
  protected readonly selectedLoan = computed(() => this.activeLoans().find(loan => loan.id === this.selected()) ?? null);
  protected readonly overdueCount = computed(() => this.activeLoans().filter(loan => (loan.overdueDays ?? 0) > 0).length);
  protected readonly filteredLoans = computed(() => {
    const query = this.search().trim().toLowerCase();
    return this.activeLoans().filter(loan => (this.filter() !== 'overdue' || (loan.overdueDays ?? 0) > 0)
      && [loan.id, loan.memberName, loan.title, loan.barcode].join(' ').toLowerCase().includes(query));
  });
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.filteredLoans().length / this.pageSize)));
  protected readonly currentPage = computed(() => Math.min(this.page(), this.pageCount()));
  protected readonly visibleLoans = computed(() => this.filteredLoans().slice((this.currentPage() - 1) * this.pageSize, this.currentPage() * this.pageSize));
  protected readonly returnForm = form(this.draft, path => {
    required(path.notes, { when: () => this.condition() !== 'good', message: 'Enter assessment notes.' });
    required(path.severity, { when: () => this.condition() === 'damaged', message: 'Select the damage severity.' });
    required(path.responsibility, { when: () => this.condition() === 'damaged', message: 'Confirm borrower responsibility.' });
    required(path.locationId, { when: () => this.condition() === 'damaged', message: 'Choose a destination location.' });
    maxLength(path.notes, 500, { message: 'Use up to 500 characters.' });
    validate(path.notes, ({ value }) => this.condition() !== 'good' && !value().trim() ? { kind: 'required', message: 'Enter assessment notes.' } : null);
    validate(path.severity, ({ value }) => this.condition() === 'damaged' && !['minor', 'moderate', 'severe'].includes(value()) ? { kind: 'required', message: 'Select the damage severity.' } : null);
    validate(path.responsibility, ({ value }) => this.condition() === 'damaged' && !['yes', 'no'].includes(value()) ? { kind: 'required', message: 'Confirm borrower responsibility.' } : null);
    validate(path.locationId, ({ value }) => this.condition() === 'damaged' && !this.activeLocations().some(location => location.id === Number(value())) ? { kind: 'required', message: 'Select an active destination location.' } : null);
  });

  constructor() { afterNextRender(() => this.load()); }

  protected load() {
    if (this.saving()) return;
    this.loading.set(true); this.loaded.set(false); this.error.set(''); this.lookupWarning.set('');
    this.today.set(malaysiaToday());
    forkJoin({
      loans: this.api.getBorrowings(),
      books: this.lookup(this.booksApi.getBooks(), this.auth.hasPermission('LibraryBooks', 'view')),
      copies: this.lookup(this.booksApi.getBookCopies(), this.auth.hasPermission('LibraryBookCopies', 'view')),
      accounts: this.lookup(this.accountsApi.getLibraryUsers(), this.auth.hasPermission('LibraryUserSuspensions', 'view')),
      locations: this.lookup(this.booksApi.getLocations(), this.auth.hasPermission('LibraryLocations', 'view')),
    }).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.loading.set(false))).subscribe({
      next: response => {
        if (!response.loans.status || response.loans.body === null) {
          this.loans.set([]); this.error.set(response.loans.statusMsg || 'Could not load active loans.'); return;
        }
        this.loans.set(response.loans.body);
        this.books.set(response.books.status ? response.books.body ?? [] : []);
        this.copies.set(response.copies.status ? response.copies.body ?? [] : []);
        this.accounts.set(response.accounts.status ? response.accounts.body ?? [] : []);
        this.locations.set(response.locations.status ? response.locations.body ?? [] : []);
        if (![response.books, response.copies, response.accounts].every(item => item.status && item.body !== null)) {
          this.lookupWarning.set('Some member or catalogue details are unavailable. Verify the displayed loan and copy identifiers before processing.');
        }
        this.loaded.set(true); this.needsRefresh.set(false);
      },
      error: (error: unknown) => { this.loans.set([]); this.error.set(this.failure(error, 'Could not load loans. Please refresh.')); },
    });
  }

  private lookup<T>(request: Observable<ApiResponse<T[]>>, allowed: boolean): Observable<ApiResponse<T[]>> {
    const unavailable: ApiResponse<T[]> = { status: false, errorCode: 99, statusMsg: '', body: null };
    return allowed ? request.pipe(catchError(() => of(unavailable))) : of(unavailable);
  }

  protected openReturn(id: number, condition: ReturnCondition, event: Event) {
    if (!this.canProcess() || !this.activeLoans().some(loan => loan.id === id)) return;
    if (condition === 'damaged' && !this.activeLocations().length) return;
    this.selected.set(id); this.condition.set(condition); this.dialogError.set('');
    this.returnForm().reset({ severity: '', responsibility: '', locationId: '', notes: '' });
    this.opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.dialog()?.nativeElement.showModal();
    afterNextRender(() => this.dialog()?.nativeElement.querySelector<HTMLElement>('#return-dialog-title')?.focus(), { injector: this.injector });
  }
  protected closeDialog() { if (!this.saving()) this.dialog()?.nativeElement.close(); }
  protected onCancel(event: Event) { if (this.saving()) event.preventDefault(); }
  protected onClose() {
    this.selected.set(null);
    afterNextRender(() => {
      const target = this.opener?.isConnected && !this.opener.hasAttribute('disabled') ? this.opener : this.heading().nativeElement;
      target.focus(); this.opener = null;
    }, { injector: this.injector });
  }
  private formError(message: string) {
    this.dialogError.set(message);
    afterNextRender(() => this.dialog()?.nativeElement.querySelector<HTMLElement>('#return-error')?.focus(), { injector: this.injector });
  }

  protected submitReturn() {
    const selectedLoan = this.selectedLoan();
    if (!this.canProcess() || !selectedLoan) return;
    this.dialogError.set('');
    if (this.returnForm().invalid()) { this.returnForm().markAsTouched(); this.formError('Complete the assessment fields before confirming.'); return; }
    const borrowingId = selectedLoan.id;
    const condition = this.condition();
    const draft = this.draft();
    let request: ReturnBorrowingRequest;
    if (condition === 'damaged') {
      const severity = draft.severity;
      if (severity !== 'minor' && severity !== 'moderate' && severity !== 'severe') return;
      if (draft.responsibility !== 'yes' && draft.responsibility !== 'no') return;
      request = { borrowingId, returnCondition: 'damaged', damageSeverity: severity,
        borrowerResponsible: draft.responsibility === 'yes', returnLocationId: Number(draft.locationId), notes: draft.notes.trim() };
    } else if (condition === 'lost') {
      request = { borrowingId, returnCondition: 'lost', notes: draft.notes.trim() };
    } else { request = { borrowingId, returnCondition: 'good' }; }
    this.saving.set(true); this.feedback.set(''); this.assessment.set(null);
    this.api.returnBorrowing(request).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false))).subscribe({
      next: response => {
        if (!response.status) { this.formError(response.statusMsg || 'Could not record this outcome.'); return; }
        this.assessment.set(response.body); this.lastCondition.set(condition);
        this.feedback.set(response.statusMsg || 'Borrowing outcome recorded.');
        this.saving.set(false); this.closeDialog(); this.load();
      },
      error: (error: unknown) => {
        this.needsRefresh.set(true);
        this.formError(this.failure(error, 'The result could not be confirmed. Close this form and refresh the loan list before retrying.'));
      },
    });
  }

  protected setSearch(event: Event) {
    if (event.target instanceof HTMLInputElement) { this.search.set(event.target.value); this.page.set(1); }
  }
  protected setFilter(event: Event) {
    this.filter.set(event.target instanceof HTMLSelectElement && event.target.value === 'overdue' ? 'overdue' : 'all'); this.page.set(1);
  }
  protected changePage(delta: number) { this.page.set(Math.min(this.pageCount(), Math.max(1, this.currentPage() + delta))); }
  private failure(error: unknown, fallback: string) {
    if (error instanceof HttpErrorResponse) {
      const body: unknown = error.error;
      if (typeof body === 'object' && body !== null && 'statusMsg' in body && typeof body.statusMsg === 'string') return body.statusMsg;
    }
    return fallback;
  }
}
