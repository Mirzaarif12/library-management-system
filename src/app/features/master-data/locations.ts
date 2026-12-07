import { DatePipe } from '@angular/common';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormField, form, maxLength, required, validate } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { AuthService } from '../auth/authservice';
import { BookService } from '../books/bookservice';
import type { ApiLocation } from '../../models/book';

@Component({
  selector: 'app-locations',
  imports: [DatePipe, FormField, RouterLink],
  templateUrl: './locations.html',
  styleUrl: './master-data.css',
})
export class Locations {
  private readonly api = inject(BookService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('locationDialog');
  private readonly heading = viewChild.required<ElementRef<HTMLHeadingElement>>('pageHeading');
  private readonly draft = signal({ floor: '', rack: '', shelf: '' });
  private opener: HTMLElement | null = null;

  protected readonly locations = signal<ApiLocation[]>([]);
  protected readonly loading = signal(true);
  protected readonly loaded = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly dialogError = signal('');
  protected readonly selected = signal<ApiLocation | null>(null);
  protected readonly search = signal('');
  protected readonly statusFilter = signal<'all' | 'active' | 'inactive'>('all');
  protected readonly canView = computed(() =>
    (this.auth.currentUser()?.role === 'admin' || this.auth.currentUser()?.role === 'staff') &&
    this.auth.hasPermission('LibraryLocations', 'view'));
  protected readonly canCreate = computed(() => this.auth.hasPermission('LibraryLocations', 'create'));
  protected readonly canEdit = computed(() => this.auth.hasPermission('LibraryLocations', 'edit'));
  protected readonly canViewMaterialTypes = computed(() => this.auth.hasPermission('LibraryMaterialTypes', 'view'));
  protected readonly activeCount = computed(() => this.locations().filter(item => item.isActive).length);
  protected readonly filteredLocations = computed(() => {
    const query = this.search().trim().toLowerCase();
    return this.locations().filter(item =>
      [item.floor, item.rack, item.shelf].join(' ').toLowerCase().includes(query) &&
      (this.statusFilter() === 'all' || item.isActive === (this.statusFilter() === 'active')));
  });
  protected readonly fields = [
    { name: 'floor', label: 'Floor' },
    { name: 'rack', label: 'Rack' },
    { name: 'shelf', label: 'Shelf' },
  ] as const;
  protected readonly locationForm = form(this.draft, path => {
    for (const field of this.fields) {
      required(path[field.name], { message: `${field.label} is required.` });
      maxLength(path[field.name], 50, { message: `${field.label} must be up to 50 characters.` });
      validate(path[field.name], ({ value }) => value() && !value().trim()
        ? { kind: 'blank', message: `${field.label} cannot contain only spaces.` } : null);
    }
  });

  constructor() {
    afterNextRender(() => this.loadLocations());
  }

  protected loadLocations(): void {
    if (this.saving()) return;
    if (!this.canView()) { this.loading.set(false); return; }
    this.loading.set(true);
    this.error.set('');
    this.api.getLocations().pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.loading.set(false)))
      .subscribe({
        next: response => {
          if (!response.status || response.body === null) {
            this.error.set(response.statusMsg || 'Unable to load locations.');
            return;
          }
          this.locations.set(response.body);
          this.loaded.set(true);
        },
        error: () => this.error.set('Unable to load locations. Check your access and try Refresh.'),
      });
  }

  protected setSearch(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.search.set(event.target.value);
  }

  protected setStatus(event: Event): void {
    const value = event.target instanceof HTMLSelectElement ? event.target.value : 'all';
    this.statusFilter.set(value === 'active' || value === 'inactive' ? value : 'all');
  }

  protected openDialog(item: ApiLocation | null, event: Event): void {
    if (this.loading() || this.saving() || this.error() || !this.canView()) return;
    if (item ? !this.canEdit() : !this.canCreate()) return;
    this.selected.set(item);
    this.dialogError.set('');
    this.locationForm().reset({ floor: '', rack: '', shelf: '' });
    this.opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.dialog().nativeElement.showModal();
    afterNextRender(() => {
      if (this.dialog().nativeElement.open) {
        this.dialog().nativeElement.querySelector<HTMLElement>(item ? '#location-dialog-title' : '#location-floor')?.focus();
      }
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
    if (!item && this.locationForm().invalid()) {
      this.locationForm().markAsTouched();
      return;
    }
    const request = item
      ? this.api.setLocationStatus(item.id, !item.isActive)
      : this.api.createLocation(this.draft());
    this.saving.set(true);
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false)))
      .subscribe({
        next: response => {
          if (!response.status) { this.dialogError.set(response.statusMsg || 'Unable to save location.'); return; }
          this.message.set(response.statusMsg || 'Location saved.');
          this.saving.set(false);
          this.closeDialog();
          this.loadLocations();
        },
        error: () => {
          const message = 'Unable to confirm the update. Close this dialog and refresh before retrying.';
          this.dialogError.set(message);
          this.error.set(message);
        },
      });
  }
}
