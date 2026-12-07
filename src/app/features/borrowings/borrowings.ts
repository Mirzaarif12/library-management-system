import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, afterNextRender, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormField, form, required } from '@angular/forms/signals';
import { catchError, finalize, forkJoin, of, type Observable } from 'rxjs';
import { AuthService } from '../auth/authservice';
import { LibraryAccountService, type LibraryAccount, type LibrarySuspension } from '../auth/library-accountservice';
import { BookService } from '../books/bookservice';
import { BorrowingService } from './borrowingservice';
import type { ApiBook, ApiBookCopy, ApiResponse } from '../../models/book';
import type { ApiBorrowing } from '../../models/borrowing';

type LoanFilter = 'all' | 'on-loan' | 'due-soon' | 'overdue';

function malaysiaToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

@Component({
  selector: 'app-borrowings',
  imports: [DatePipe, FormField],
  templateUrl: './borrowings.html',
  styleUrl: './borrowings.css',
})
export class Borrowings {
  private readonly api = inject(BorrowingService);
  private readonly booksApi = inject(BookService);
  private readonly accountsApi = inject(LibraryAccountService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly loans = signal<ApiBorrowing[]>([]);
  private readonly books = signal<ApiBook[]>([]);
  private readonly copies = signal<ApiBookCopy[]>([]);
  private readonly accounts = signal<LibraryAccount[]>([]);
  private readonly suspensions = signal<LibrarySuspension[]>([]);
  private readonly draft = signal({ borrowerId: '', bookCopyId: '' });
  private readonly ready = signal(false);
  private readonly today = signal(malaysiaToday());

  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly lookupError = signal('');
  protected readonly checkoutError = signal('');
  protected readonly feedback = signal('');
  protected readonly loanSearch = signal('');
  protected readonly loanStatusFilter = signal<LoanFilter>('all');
  protected readonly canCreate = computed(() => this.auth.hasPermission('LibraryBorrowings', 'create'));
  protected readonly canLoadChoices = computed(() => this.auth.hasPermission('LibraryBooks', 'view')
    && this.auth.hasPermission('LibraryBookCopies', 'view') && this.auth.hasPermission('LibraryUserSuspensions', 'view'));
  protected readonly canIssue = computed(() => this.canCreate() && this.canLoadChoices() && this.ready()
    && !this.loading() && !this.saving());
  protected readonly loanForm = form(this.draft, path => {
    required(path.borrowerId, { message: 'Choose a member.' });
    required(path.bookCopyId, { message: 'Choose a physical copy.' });
  });

  private readonly bookMap = computed(() => new Map(this.books().map(book => [book.id, book])));
  private readonly copyMap = computed(() => new Map(this.copies().map(copy => [copy.id, copy])));
  private readonly accountMap = computed(() => new Map(this.accounts().map(account => [account.id, account])));
  protected readonly members = computed(() => {
    const suspended = new Set(this.suspensions().filter(item => item.restoredTime === null).map(item => item.userId));
    return this.accounts().filter(member => [3, 4].includes(member.userRoleId)
      && member.isActive && !member.isDeleted && !suspended.has(member.id))
      .map(member => ({ id: member.id, name: member.userName || member.email || `Member #${member.id}` }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
  protected readonly availableCopies = computed(() => this.copies().filter(copy => copy.status === 'available')
    .map(copy => ({ id: copy.id, barcode: copy.barcode, title: this.bookMap().get(copy.bookId)?.title ?? `Book #${copy.bookId}` }))
    .sort((a, b) => a.title.localeCompare(b.title) || a.barcode.localeCompare(b.barcode)));
  protected readonly activeLoans = computed(() => this.loans().filter(loan => loan.borrowingStatus === 'active').map(loan => {
    const member = this.accountMap().get(loan.borrowerId);
    const copy = this.copyMap().get(loan.bookCopyId);
    const book = copy ? this.bookMap().get(copy.bookId) : undefined;
    const due = Date.parse(`${loan.dueDate.slice(0, 10)}T00:00:00Z`);
    const today = Date.parse(`${this.today()}T00:00:00Z`);
    return { ...loan, memberName: member?.userName || member?.email || `Member #${loan.borrowerId}`,
      title: book?.title ?? (copy ? `Book #${copy.bookId}` : 'Book details unavailable'),
      barcode: copy?.barcode || `Copy #${loan.bookCopyId}`,
      daysRemaining: Number.isFinite(due) ? Math.round((due - today) / 86400000) : null };
  }));
  protected readonly overdueCount = computed(() => this.activeLoans().filter(loan => loan.daysRemaining !== null && loan.daysRemaining < 0).length);
  protected readonly dueSoonCount = computed(() => this.activeLoans().filter(loan => loan.daysRemaining !== null && loan.daysRemaining >= 0 && loan.daysRemaining <= 3).length);
  protected readonly filteredLoans = computed(() => {
    const query = this.loanSearch().trim().toLowerCase();
    const status = this.loanStatusFilter();
    return this.activeLoans().filter(loan => {
      const days = loan.daysRemaining;
      const matches = status === 'all' || (days !== null && (
        (status === 'on-loan' && days >= 0) || (status === 'due-soon' && days >= 0 && days <= 3) || (status === 'overdue' && days < 0)));
      return matches && [loan.id, loan.memberName, loan.borrowerId, loan.title, loan.barcode].join(' ').toLowerCase().includes(query);
    });
  });

  constructor() { afterNextRender(() => this.load()); }

  protected load() {
    if (this.saving()) return;
    this.loading.set(true); this.ready.set(false); this.error.set(''); this.lookupError.set('');
    this.today.set(malaysiaToday());
    const books = this.lookup(this.booksApi.getBooks(), this.auth.hasPermission('LibraryBooks', 'view'));
    const copies = this.lookup(this.booksApi.getBookCopies(), this.auth.hasPermission('LibraryBookCopies', 'view'));
    const accounts = this.lookup(this.accountsApi.getLibraryUsers(), this.auth.hasPermission('LibraryUserSuspensions', 'view'));
    const suspensions = this.lookup(this.accountsApi.getSuspensions(), this.canCreate() && this.auth.hasPermission('LibraryUserSuspensions', 'view'));
    forkJoin({ loans: this.api.getBorrowings(), books, copies, accounts, suspensions })
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.loading.set(false)))
      .subscribe({
        next: response => {
          if (!response.loans.status || response.loans.body === null) {
            this.loans.set([]); this.error.set(response.loans.statusMsg || 'Could not load borrowings.'); return;
          }
          this.loans.set(response.loans.body);
          this.books.set(response.books.status ? response.books.body ?? [] : []);
          this.copies.set(response.copies.status ? response.copies.body ?? [] : []);
          this.accounts.set(response.accounts.status ? response.accounts.body ?? [] : []);
          this.suspensions.set(response.suspensions.status ? response.suspensions.body ?? [] : []);
          const complete = [response.books, response.copies, response.accounts, response.suspensions]
            .every(result => result.status && result.body !== null);
          this.ready.set(complete);
          if (!response.books.status || !response.copies.status || !response.accounts.status || (this.canCreate() && !complete)) {
            this.lookupError.set('Some member or catalogue details could not be loaded. Check your access and refresh. Checkout is available when all required details have loaded.');
          }
        },
        error: (error: unknown) => { this.loans.set([]); this.error.set(this.failure(error, 'Could not load borrowings. Please refresh.')); },
      });
  }

  private lookup<T>(request: Observable<ApiResponse<T[]>>, allowed: boolean): Observable<ApiResponse<T[]>> {
    const failed: ApiResponse<T[]> = { status: false, errorCode: 99, statusMsg: 'Details unavailable.', body: null };
    return allowed ? request.pipe(catchError(() => of(failed))) : of(failed);
  }

  protected submitBorrowing() {
    if (!this.canIssue()) return;
    this.checkoutError.set(''); this.feedback.set('');
    if (this.loanForm().invalid()) { this.loanForm().markAsTouched(); return; }
    const borrowerId = Number(this.draft().borrowerId);
    const bookCopyId = Number(this.draft().bookCopyId);
    if (!Number.isSafeInteger(borrowerId) || !Number.isSafeInteger(bookCopyId)
      || !this.members().some(member => member.id === borrowerId) || !this.availableCopies().some(copy => copy.id === bookCopyId)) {
      this.checkoutError.set('Choose a current member and an available copy.'); return;
    }
    this.saving.set(true);
    this.api.createBorrowing({ borrowerId, bookCopyId })
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false)))
      .subscribe({
        next: response => {
          if (!response.status) { this.checkoutError.set(response.statusMsg || 'Could not check out this copy.'); return; }
          this.feedback.set(response.statusMsg || 'Book borrowed successfully.');
          this.loanForm().reset({ borrowerId: '', bookCopyId: '' });
          this.saving.set(false); this.load();
        },
        error: (error: unknown) => {
          this.ready.set(false);
          this.checkoutError.set(this.failure(error, 'The checkout result could not be confirmed. Refresh and check the loan list before retrying.'));
        },
      });
  }

  protected setLoanSearch(event: Event) {
    if (event.target instanceof HTMLInputElement) this.loanSearch.set(event.target.value);
  }
  protected setLoanStatusFilter(event: Event) {
    const value = event.target instanceof HTMLSelectElement ? event.target.value : 'all';
    this.loanStatusFilter.set(value === 'on-loan' || value === 'due-soon' || value === 'overdue' ? value : 'all');
  }
  protected dueDateSummary(days: number | null) {
    if (days === null) return 'Date unavailable';
    if (days === 0) return 'Due today';
    return days < 0 ? `${Math.abs(days)} day${days === -1 ? '' : 's'} overdue` : `${days} day${days === 1 ? '' : 's'} left`;
  }
  private failure(error: unknown, fallback: string) {
    if (error instanceof HttpErrorResponse) {
      const body: unknown = error.error;
      if (typeof body === 'object' && body !== null && 'statusMsg' in body && typeof body.statusMsg === 'string') return body.statusMsg;
    }
    return fallback;
  }
}
