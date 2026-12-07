import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormField, form, required, maxLength, validate } from '@angular/forms/signals';
import { finalize } from 'rxjs';
import { AuthService } from '../auth/authservice';
import { BookService } from '../books/bookservice';
import type { ApiMaterialType } from '../../models/book';

@Component({
  selector: 'app-material-types',
  imports: [DatePipe, FormField, RouterLink],
  templateUrl: './material-types.html',
  styleUrl: './master-data.css',
})
export class MaterialTypes {
  private readonly api = inject(BookService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('typeDialog');
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('pageHeading');
  private opener: HTMLElement | null = null;
  private readonly draft = signal({ name: '' });

  protected readonly types = signal<ApiMaterialType[]>([]);
  protected readonly loading = signal(true);
  protected readonly loaded = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly dialogError = signal('');
  protected readonly selected = signal<ApiMaterialType | null>(null);
  protected readonly action = signal<'name' | 'status'>('name');
  protected readonly search = signal('');
  protected readonly statusFilter = signal<'all' | 'active' | 'inactive'>('all');
  protected readonly canView = computed(() => (this.auth.currentUser()?.role === 'admin' || this.auth.currentUser()?.role === 'staff') && this.auth.hasPermission('LibraryMaterialTypes', 'view'));
  protected readonly canCreate = computed(() => this.auth.hasPermission('LibraryMaterialTypes', 'create'));
  protected readonly canEdit = computed(() => this.auth.hasPermission('LibraryMaterialTypes', 'edit'));
  protected readonly activeCount = computed(() => this.types().filter(item => item.isActive).length);

  protected readonly filteredTypes = computed(() => {
    const query = this.search().trim().toLowerCase();
    return this.types().filter(item => item.name.toLowerCase().includes(query) && (this.statusFilter() === 'all' || item.isActive === (this.statusFilter() === 'active')));
  });

  protected readonly nameForm = form(this.draft, path => {
    required(path.name, { message: 'Enter a material type name.' });
    maxLength(path.name, 50, { message: 'Use up to 50 characters.' });
    validate(path.name, ({ value }) => value() && !value().trim() ? { kind: 'blank', message: 'Enter a name containing more than spaces.' } : null);
  });

  constructor() {
    afterNextRender(() => this.loadTypes());
  }

  // Load material types from the backend API.
  protected loadTypes(): void {
    if (this.saving()) return;
    if (!this.canView()) { this.loading.set(false); return; }
    this.loading.set(true);
    this.error.set('');
    this.api.getMaterialTypes().pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.loading.set(false)),).subscribe({
      next: response => {
        if (!response.status || response.body === null) {
          this.error.set(response.statusMsg || 'Unable to load material types.');
          return;
        }
        this.types.set(response.body);
        this.loaded.set(true);
      },
      error: () => this.error.set('Unable to load material types. Check your access and try Refresh.'),
    });
  }
  // Update the search query for filtering material types.
  protected setSearch(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.search.set(event.target.value);
  }

  protected setStatus(event: Event): void {
    const value = event.target instanceof HTMLSelectElement ? event.target.value : 'all';
    this.statusFilter.set(value === 'active' || value === 'inactive' ? value : 'all');
  }

  // Open the dialog for creating or editing a material type.
  protected openForm(item: ApiMaterialType | null, event: Event): void {
    if (this.loading() || this.saving() || this.error() || !this.canView()) return;
    if (item ? !this.canEdit() : !this.canCreate()) return;
    this.selected.set(item);
    this.action.set('name');
    this.nameForm().reset({ name: item?.name ?? '' });
    this.openDialog(event, '#type-name');
  }
  // Open the dialog for changing the status of a material type.
  protected openStatus(item: ApiMaterialType, event: Event): void {
    if (this.loading() || this.saving() || this.error() || !this.canView() || !this.canEdit()) return;
    this.selected.set(item);
    this.action.set('status');
    this.openDialog(event, '#type-dialog-title');
  }

  private openDialog(event: Event, focusTarget: string): void {
    this.dialogError.set('');
    this.opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.dialog().nativeElement.showModal();
    afterNextRender(() => {
      if (this.dialog().nativeElement.open) this.dialog().nativeElement.querySelector<HTMLElement>(focusTarget)?.focus();
    }, { injector: this.injector });
  }

  protected closeDialog(): void {
    if (!this.saving()) this.dialog().nativeElement.close();
  }

  protected onCancel(event: Event): void {
    if (this.saving()) event.preventDefault();
  }

  protected onClose(): void {
    this.selected.set(null);
    const target = this.opener?.isConnected && !this.opener.hasAttribute('disabled')
      ? this.opener : this.heading().nativeElement;
    target.focus();
    this.opener = null;
  }

  protected save(): void {
    if (this.saving() || this.loading() || this.error() || !this.canView()) return;
    const item = this.selected();
    if (item ? !this.canEdit() : !this.canCreate()) return;
    this.dialogError.set('');
    if (this.action() === 'status' && !item) return;
    if (this.action() === 'name' && this.nameForm().invalid()) {
      this.nameForm().markAsTouched();
      return;
    }
    const request = this.action() === 'status' && item ? this.api.setMaterialTypeStatus(item.id, !item.isActive) : item ? this.api.updateMaterialType(item.id, this.draft().name) : this.api.createMaterialType(this.draft().name);
    this.saving.set(true);
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false))).subscribe({
        next: response => {
          if (!response.status) { this.dialogError.set(response.statusMsg || 'Unable to save material type.'); return; }
          this.message.set(response.statusMsg || 'Material type saved.');
          this.saving.set(false);
          this.closeDialog();
          this.loadTypes();
        },
        error: () => {
          const message = 'Unable to confirm the update. Close this dialog and refresh before retrying.';
          this.dialogError.set(message);
          this.error.set(message);
        },
      });
  }
}
