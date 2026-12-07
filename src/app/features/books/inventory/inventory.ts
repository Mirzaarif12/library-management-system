import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormField, form, maxLength, required, validate } from '@angular/forms/signals';
import { catchError, finalize, forkJoin, of, type Observable } from 'rxjs';
import { AuthService } from '../../auth/authservice';
import { LibraryAccountService, type LibraryAccount } from '../../auth/library-accountservice';
import { BorrowingService } from '../../borrowings/borrowingservice';
import { BookService } from '../bookservice';
import { InventoryService } from '../inventoryservice';
import type { ApiBook, ApiBookCopy, ApiLocation, ApiResponse } from '../../../models/book';
import type { ApiBorrowing } from '../../../models/borrowing';
import type { ApiInventoryAdjustment } from '../../../models/inventory-adjustment';

type Mode = 'history' | 'move' | 'status' | 'repair';
@Component({
  selector: 'app-inventory',
  imports: [DatePipe, FormField],
  templateUrl: './inventory.html',
  styleUrl: './inventory.css',
})
export class Inventory {
  private readonly api = inject(InventoryService);
  private readonly booksApi = inject(BookService);
  private readonly accountsApi = inject(LibraryAccountService);
  private readonly loansApi = inject(BorrowingService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('inventoryDialog');
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('pageHeading');
  private opener: HTMLElement | null = null;
  private historyEpoch = 0;
  private readonly copies = signal<ApiBookCopy[]>([]);
  private readonly books = signal<ApiBook[]>([]);
  private readonly locations = signal<ApiLocation[]>([]);
  private readonly accounts = signal<LibraryAccount[]>([]);
  private readonly loans = signal<ApiBorrowing[]>([]);
  private readonly loaded = signal(false);
  private readonly draft = signal({ targetStatus: '', locationId: '', borrowingId: '', notes: '' });
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly warning = signal('');
  protected readonly feedback = signal('');
  protected readonly dialogError = signal('');
  protected readonly historyLoading = signal(false);
  protected readonly history = signal<ApiInventoryAdjustment[]>([]);
  protected readonly selected = signal<ApiBookCopy | null>(null);
  protected readonly mode = signal<Mode>('history');
  protected readonly needsRefresh = signal(false);
  protected readonly search = signal('');
  protected readonly filter = signal('all');
  protected readonly page = signal(1);
  protected readonly pageSize = 10;
  protected readonly canEdit = computed(() => this.auth.hasPermission('LibraryInventoryAdjustments', 'edit'));
  protected readonly canChange = computed(() => this.canEdit() && this.loaded() && !this.loading() && !this.saving() && !this.needsRefresh());
  protected readonly activeLocations = computed(() => this.locations().filter(location => location.isActive));
  private readonly bookMap = computed(() => new Map(this.books().map(book => [book.id, book])));
  private readonly locationMap = computed(() => new Map(this.locations().map(location => [location.id, `${location.floor} / ${location.rack} / ${location.shelf}`])));
  private readonly accountMap = computed(() => new Map(this.accounts().map(account => [account.id, account.userName || account.email || `Staff #${account.id}`])));
  protected readonly rows = computed(() => this.copies().map(copy => ({ ...copy, title: this.bookMap().get(copy.bookId)?.title ?? `Book #${copy.bookId}` })));
  protected readonly filtered = computed(() => {
    const query = this.search().trim().toLowerCase();
    return this.rows().filter(copy => (this.filter() === 'all' || copy.status === this.filter())
      && [copy.id, copy.barcode, copy.title, this.locationName(copy.locationId)].join(' ').toLowerCase().includes(query));
  });
  protected readonly damagedCount = computed(() => this.copies().filter(copy => copy.status === 'damaged').length);
  protected readonly availableCount = computed(() => this.copies().filter(copy => copy.status === 'available').length);
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.pageSize)));
  protected readonly currentPage = computed(() => Math.min(this.page(), this.pageCount()));
  protected readonly visible = computed(() => this.filtered().slice((this.currentPage() - 1) * this.pageSize, this.currentPage() * this.pageSize));
  protected readonly statusChoices = computed(() => (['available', 'damaged', 'lost', 'discarded'] as const).filter(status => status !== this.selected()?.status));
  protected readonly destinations = computed(() => this.activeLocations().filter(location => location.id !== this.selected()?.locationId));
  protected readonly relatedLoans = computed(() => this.loans().filter(loan => loan.bookCopyId === this.selected()?.id && loan.borrowingStatus !== 'active'));
  protected readonly adjustmentForm = form(this.draft, path => {
    required(path.notes, { message: 'Enter adjustment notes.' });
    maxLength(path.notes, 500, { message: 'Use up to 500 characters.' });
    validate(path.notes, ({ value }) => value().trim() ? null : { kind: 'blank', message: 'Explain the adjustment.' });
    required(path.targetStatus, { when: () => this.mode() === 'status', message: 'Select the new status.' });
    validate(path.targetStatus, ({ value }) => this.mode() === 'status' && !this.statusChoices().some(status => status === value()) ? { kind: 'status', message: 'Select a different valid status.' } : null);
    required(path.locationId, { when: () => this.mode() === 'move', message: 'Select a destination.' });
    validate(path.locationId, ({ value }) => this.mode() === 'move' && !this.destinations().some(location => location.id === Number(value())) ? { kind: 'location', message: 'Select another active location.' } : null);
    validate(path.borrowingId, ({ value }) => this.mode() !== 'move' && value() && !this.relatedLoans().some(loan => loan.id === Number(value())) ? { kind: 'loan', message: 'Choose a matching closed loan.' } : null);
  });

  constructor() { afterNextRender(() => this.load()); }
  protected load() {
    if (this.saving()) return;
    this.loading.set(true); this.loaded.set(false); this.error.set(''); this.warning.set('');
    forkJoin({ copies: this.booksApi.getBookCopies(),
      books: this.lookup(this.booksApi.getBooks(), this.auth.hasPermission('LibraryBooks', 'view')),
      locations: this.lookup(this.booksApi.getLocations(), this.auth.hasPermission('LibraryLocations', 'view')),
      accounts: this.lookup(this.accountsApi.getLibraryUsers(), this.auth.hasPermission('LibraryUserSuspensions', 'view')),
      loans: this.lookup(this.loansApi.getBorrowings(), this.auth.hasPermission('LibraryBorrowings', 'view')),
    }).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.loading.set(false))).subscribe({
      next: response => {
        if (!response.copies.status || response.copies.body === null) { this.copies.set([]); this.error.set(response.copies.statusMsg || 'Could not load physical copies.'); return; }
        this.copies.set(response.copies.body);
        this.books.set(response.books.status ? response.books.body ?? [] : []);
        this.locations.set(response.locations.status ? response.locations.body ?? [] : []);
        this.accounts.set(response.accounts.status ? response.accounts.body ?? [] : []);
        this.loans.set(response.loans.status ? response.loans.body ?? [] : []);
        if (![response.books, response.locations, response.accounts, response.loans].every(item => item.status && item.body !== null)) this.warning.set('Some supporting details are unavailable. Identifiers are shown where names cannot be loaded.');
        this.loaded.set(true); this.needsRefresh.set(false);
      },
      error: (error: unknown) => { this.copies.set([]); this.error.set(this.failure(error, 'Could not load inventory. Please refresh.')); },
    });
  }
  private lookup<T>(request: Observable<ApiResponse<T[]>>, allowed: boolean): Observable<ApiResponse<T[]>> {
    const failed: ApiResponse<T[]> = { status: false, errorCode: 99, statusMsg: '', body: null };
    return allowed ? request.pipe(catchError(() => of(failed))) : of(failed);
  }
  protected hasDestination(copy: ApiBookCopy) { return this.activeLocations().some(location => location.id !== copy.locationId); }
  protected editable(copy: ApiBookCopy) { return !['borrowed', 'hold', 'discarded'].includes(copy.status); }
  protected title(copy: ApiBookCopy) { return this.bookMap().get(copy.bookId)?.title ?? `Book #${copy.bookId}`; }
  protected locationName(id: number) { return this.locationMap().get(id) ?? `Location #${id}`; }
  protected actorName(id: number) { const actor = this.auth.currentUser(); return this.accountMap().get(id) ?? (actor && Number(actor.id) === id ? actor.email : `Staff #${id}`); }
  protected open(copy: ApiBookCopy, mode: Mode, event: Event) {
    if (this.loading() || this.saving()) return;
    if (mode !== 'history' && (!this.canChange() || !this.editable(copy))) return;
    if (mode === 'move' && (copy.status !== 'available' || !this.activeLocations().some(location => location.id !== copy.locationId))) return;
    if (mode === 'repair' && copy.status !== 'damaged') return;
    this.selected.set(copy); this.mode.set(mode); this.dialogError.set(''); this.history.set([]);
    this.adjustmentForm().reset({ targetStatus: '', locationId: '', borrowingId: '', notes: '' });
    this.opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.dialog().nativeElement.showModal();
    afterNextRender(() => this.dialog().nativeElement.querySelector<HTMLElement>('#inventory-dialog-title')?.focus(), { injector: this.injector });
    const epoch = ++this.historyEpoch;
    this.historyLoading.set(mode === 'history');
    if (mode === 'history') this.api.getInventoryAdjustments(copy.id).pipe(takeUntilDestroyed(this.destroyRef), finalize(() => { if (epoch === this.historyEpoch) this.historyLoading.set(false); })).subscribe({
      next: response => {
        if (epoch !== this.historyEpoch) return;
        if (!response.status || response.body === null) { this.formError(response.statusMsg || 'Could not load copy history.'); return; }
        this.history.set(response.body);
      },
      error: (error: unknown) => { if (epoch === this.historyEpoch) this.formError(this.failure(error, 'Could not load copy history.')); },
    });
  }
  protected closeDialog() { if (!this.saving()) this.dialog().nativeElement.close(); }
  protected onCancel(event: Event) { if (this.saving()) event.preventDefault(); }
  protected onClose() {
    this.historyEpoch++; this.selected.set(null); this.history.set([]); this.historyLoading.set(false);
    afterNextRender(() => { const target = this.opener?.isConnected && !this.opener.hasAttribute('disabled') ? this.opener : this.heading().nativeElement; target.focus(); this.opener = null; }, { injector: this.injector });
  }
  private formError(message: string) {
    this.dialogError.set(message);
    afterNextRender(() => this.dialog().nativeElement.querySelector<HTMLElement>('#inventory-error')?.focus(), { injector: this.injector });
  }
  protected save() {
    const copy = this.selected(); const mode = this.mode();
    if (!copy || mode === 'history' || !this.canChange() || !this.editable(copy)) return;
    if (mode === 'repair' && copy.status !== 'damaged') return;
    this.dialogError.set('');
    if (this.adjustmentForm().invalid()) { this.adjustmentForm().markAsTouched(); this.formError('Complete the adjustment fields, including meaningful notes.'); return; }
    const draft = this.draft();
    let request: Observable<ApiResponse<null>>;
    if (mode === 'move') {
      if (copy.status !== 'available') return;
      request = this.api.relocateBookCopy({ bookCopyId: copy.id, previousLocationId: copy.locationId, newLocationId: Number(draft.locationId), notes: draft.notes.trim() });
    } else {
      const status = mode === 'repair' ? 'available' : draft.targetStatus;
      if (status !== 'available' && status !== 'damaged' && status !== 'lost' && status !== 'discarded') return;
      request = this.api.changeBookCopyStatus({ bookCopyId: copy.id, previousStatus: copy.status, newStatus: status,
        notes: draft.notes.trim(), borrowingId: draft.borrowingId ? Number(draft.borrowingId) : null });
    }
    this.saving.set(true); this.feedback.set('');
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false))).subscribe({
      next: response => {
        if (!response.status) { this.needsRefresh.set(true); this.formError(response.statusMsg || 'Adjustment failed. Close and refresh before retrying.'); return; }
        this.feedback.set(mode === 'repair' ? 'Repair recorded. The copy is available again.' : response.statusMsg || 'Inventory updated.');
        this.saving.set(false); this.closeDialog(); this.load();
      },
      error: (error: unknown) => { this.needsRefresh.set(true); this.formError(this.failure(error, 'Adjustment status is uncertain. Close and refresh before retrying.')); },
    });
  }
  protected setSearch(event: Event) { if (event.target instanceof HTMLInputElement) { this.search.set(event.target.value); this.page.set(1); } }
  protected setFilter(event: Event) { const value = event.target instanceof HTMLSelectElement ? event.target.value : 'all'; this.filter.set(['available','borrowed','hold','damaged','lost','discarded'].includes(value) ? value : 'all'); this.page.set(1); }
  protected changePage(delta: number) { this.page.set(Math.min(this.pageCount(), Math.max(1, this.currentPage() + delta))); }
  private failure(error: unknown, fallback: string) {
    if (error instanceof HttpErrorResponse) { const body: unknown = error.error; if (typeof body === 'object' && body !== null && 'statusMsg' in body && typeof body.statusMsg === 'string') return body.statusMsg; }
    return fallback;
  }
}
