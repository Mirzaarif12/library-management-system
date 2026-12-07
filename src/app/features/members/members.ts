import { DatePipe } from '@angular/common';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { finalize, forkJoin } from 'rxjs';
import { AuthService } from '../auth/authservice';
import { LibraryAccountService, type LibraryAccount, type LibrarySuspension } from '../auth/library-accountservice';

@Component({
  imports: [DatePipe, ReactiveFormsModule],
  selector: 'app-members',
  styleUrl: './members.css',
  templateUrl: './members.html',
})
export class Members {
  readonly accountType = input<'members' | 'staff'>('members');
  protected readonly directory = computed(() => this.accountType() === 'staff'
    ? {
        title: 'Staff accounts', plural: 'staff accounts', countLabel: 'staff',
        roles: 'Admins and librarians',
        description: 'View staff accounts and manage library access.',
        impact: 'This account will be blocked from library management, new borrowing, reservations and reservation collection until access is restored.',
        exportName: 'library-staff.csv',
      }
    : {
        title: 'Members', plural: 'members', countLabel: 'members',
        roles: 'Teachers and students',
        description: 'View member details and manage library access.',
        impact: 'This account will be blocked from new borrowing, reservations and reservation collection until access is restored.',
        exportName: 'library-members.csv',
      });
  private readonly api = inject(LibraryAccountService);
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly accounts = signal<LibraryAccount[]>([]);
  private readonly suspensions = signal<LibrarySuspension[]>([]);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('accountDialog');
  private readonly refreshButton = viewChild.required<ElementRef<HTMLButtonElement>>('refreshButton');
  private opener: HTMLElement | null = null;

  protected readonly loading = signal(true);
  protected readonly hasLoaded = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly dialogError = signal('');
  protected readonly search = signal('');
  protected readonly statusFilter = signal<'all' | 'active' | 'suspended'>('all');
  protected readonly page = signal(1);
  protected readonly pageSize = 6;
  protected readonly selectedAccount = signal<LibraryAccount | null>(null);
  protected readonly action = signal<'suspend' | 'restore' | 'history'>('history');
  protected readonly suspensionStep = signal<'reason' | 'review'>('reason');
  protected readonly reviewedReason = signal('');
  protected readonly reason = new FormControl('', {nonNullable: true,validators: [Validators.required, Validators.maxLength(500)],});

  protected readonly canView = computed(() =>
    this.auth.hasPermission('LibraryUserSuspensions', 'view') &&
    (this.accountType() === 'members' || this.auth.currentUser()?.role === 'admin'));
  protected readonly canSuspend = computed(() => this.auth.hasPermission('LibraryUserSuspensions', 'create'));
  protected readonly canRestore = computed(() => this.auth.hasPermission('LibraryUserSuspensions', 'edit'));
  protected readonly members = computed(() => this.accounts().filter(
    (account) => !account.isDeleted && (this.accountType() === 'staff'
      ? account.userRoleId === 2 || account.userRoleId === 8
      : account.userRoleId === 3 || account.userRoleId === 4),
  ));
  protected readonly activeSuspensions = computed(() => new Map(this.suspensions().filter((item) => item.restoredTime === null).map((item) => [item.userId, item]),));
  protected readonly suspendedCount = computed(() => this.members().filter((member) => this.activeSuspensions().has(member.id),).length);
  protected readonly totalMembers = computed(() => this.members().length);
  protected readonly activeMembers = computed(() => this.members().filter((member) => member.isActive && !this.activeSuspensions().has(member.id),).length);
  protected readonly filteredMembers = computed(() => {
    const query = this.search().trim().toLowerCase();
    return this.members().filter((member) => {
      const suspended = this.activeSuspensions().has(member.id);
      const matchesStatus = this.statusFilter() === 'all' ||(this.statusFilter() === 'suspended' ? suspended : !suspended);
      const searchable = [member.id, member.userName, member.email, member.icNo, member.phoneNum, member.userRoleName].join(' ').toLowerCase();
      return matchesStatus && searchable.includes(query);
    });
  });
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.filteredMembers().length / this.pageSize)));
  protected readonly currentPage = computed(() => Math.min(this.page(), this.pageCount()));
  protected readonly rowStart = computed(() => this.filteredMembers().length === 0 ? 0 : (this.currentPage() - 1) * this.pageSize + 1);
  protected readonly rowEnd = computed(() => Math.min(this.currentPage() * this.pageSize, this.filteredMembers().length));
  protected readonly visibleMembers = computed(() => {
    const start = (this.currentPage() - 1) * this.pageSize;
    return this.filteredMembers().slice(start, start + this.pageSize);
  });
  protected readonly history = computed(() => this.suspensions().filter((item) => item.userId === this.selectedAccount()?.id).sort((left, right) => right.id - left.id));

  constructor() {
    afterNextRender(() => this.loadMembers());
  }

  protected loadMembers(): void {
    if (this.saving()) return;
    if (!this.canView()) {
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.error.set('');
    forkJoin({ accounts: this.api.getLibraryUsers(), suspensions: this.api.getSuspensions() })
      .pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.loading.set(false)))
      .subscribe({
        next: ({ accounts, suspensions }) => {
          if (!accounts.status || accounts.body === null) {
            this.error.set(accounts.statusMsg || 'Unable to load library accounts.');
            return;
          }
          if (!suspensions.status || suspensions.body === null) {
            this.error.set(suspensions.statusMsg || 'Unable to load suspension history.');
            return;
          }
          this.accounts.set(accounts.body);
          this.suspensions.set(suspensions.body);
          this.hasLoaded.set(true);
        },
        error: () => this.error.set('Unable to load members and suspension history. Check your access and try again.'),
      });
  }

  protected setSearch(event: Event): void {
    if (event.target instanceof HTMLInputElement) this.search.set(event.target.value);
    this.page.set(1);
  }

  protected setStatusFilter(value: 'all' | 'active' | 'suspended'): void {
    this.statusFilter.set(value);
    this.page.set(1);
  }

  protected changePage(delta: number): void {
    this.page.set(Math.min(this.pageCount(), Math.max(1, this.currentPage() + delta)));
  }

  protected memberInitial(member: LibraryAccount): string {
    return (member.userName || member.email || '?').trim().charAt(0).toUpperCase() || '?';
  }

  protected openDialog(member: LibraryAccount, action: 'suspend' | 'restore' | 'history', event: Event): void {
    if (this.loading() || this.saving() || this.error()) return;
    if (action === 'suspend' && (!this.canSuspend() || !member.isActive)) return;
    if (action === 'restore' && !this.canRestore()) return;
    this.opener = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
    this.selectedAccount.set(member);
    this.action.set(action);
    this.dialogError.set('');
    this.reason.reset('');
    this.suspensionStep.set('reason');
    this.reviewedReason.set('');
    this.dialog().nativeElement.showModal();
    this.focusDialogElement(action === 'suspend' ? '#suspension-reason' : '#access-dialog-title');
  }

  private focusDialogElement(selector: string): void {
    afterNextRender(() => {
      if (this.dialog().nativeElement.open) {
        this.dialog().nativeElement.querySelector<HTMLElement>(selector)?.focus();
      }
    }, { injector: this.injector });
  }

  protected reviewSuspension(): void {
    const member = this.selectedAccount();
    if (!member || this.action() !== 'suspend' || this.saving() || this.error() || !this.canSuspend() || !member.isActive) return;
    const reason = this.reason.value.trim();
    if (this.reason.invalid || !reason) {
      this.reason.markAsTouched();
      this.dialogError.set('Enter a suspension reason of up to 500 characters.');
      this.focusDialogElement('#suspension-reason');
      return;
    }
    this.dialogError.set('');
    this.reviewedReason.set(reason);
    this.suspensionStep.set('review');
    this.focusDialogElement('#suspension-review-title');
  }

  protected editSuspensionReason(): void {
    if (this.saving()) return;
    this.dialogError.set('');
    this.reviewedReason.set('');
    this.suspensionStep.set('reason');
    this.focusDialogElement('#suspension-reason');
  }

  protected closeDialog(): void {
    if (!this.saving()) this.dialog().nativeElement.close();
  }

  protected onDialogCancel(event: Event): void {
    if (this.saving()) event.preventDefault();
  }

  protected onDialogClose(): void {
    this.selectedAccount.set(null);
    const target = this.opener?.isConnected ? this.opener : this.refreshButton().nativeElement;
    target.focus();
    this.opener = null;
  }

  protected saveAccess(): void {
    const member = this.selectedAccount();
    if (!member || this.saving() || this.error() || this.action() === 'history') return;
    this.dialogError.set('');
    const reason = this.reason.value.trim();
    if (this.action() === 'suspend' &&
        (this.suspensionStep() !== 'review' || reason !== this.reviewedReason())) {
      this.editSuspensionReason();
      return;
    }
    if (this.action() === 'suspend' && (!this.canSuspend() || !member.isActive || this.reason.invalid || !reason)) {
      this.reason.markAsTouched();
      this.dialogError.set('Enter a suspension reason of up to 500 characters.');
      return;
    }
    const suspension = this.activeSuspensions().get(member.id);
    if (this.action() === 'restore' && (!this.canRestore() || !suspension)) {
      this.dialogError.set('Refresh the list to check the current suspension.');
      return;
    }
    const request = this.action() === 'suspend' ? this.api.suspendUser(member.id, reason) : this.api.restoreUser(suspension!.id);
    this.saving.set(true);
    request.pipe(takeUntilDestroyed(this.destroyRef), finalize(() => this.saving.set(false)))
      .subscribe({
        next: (response) => {
          if (!response.status) {
            this.dialogError.set(response.statusMsg || 'Unable to update library access.');
            return;
          }
          this.message.set(response.statusMsg || 'Library access updated.');
          this.saving.set(false);
          this.closeDialog();
          this.loadMembers();
        },
        error: () => {
          const message = 'Unable to confirm this update. Close this dialog and refresh the list before retrying.';
          this.dialogError.set(message);
          this.error.set(message);
        },
      });
  }

  protected exportMembers(): void {
    if (this.loading() || this.error() || !this.canView()) return;
    const rows = this.filteredMembers().map((member) => [
      String(member.id), member.userName ?? '', member.userRoleName ?? '', member.email ?? '',
      member.phoneNum ?? '', member.isActive ? 'Active' : 'Inactive',
      this.activeSuspensions().has(member.id) ? 'Suspended' : 'Not suspended', member.createdTime ?? '',
    ]);
    const columns = ['User ID', 'Name', 'Role', 'Email', 'Phone', 'Shared account', 'Library suspension', 'Created'];
    const csv = [columns, ...rows].map((row) => row.map((value) => {
      const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
      return `"${safe.replaceAll('"', '""')}"`;
    }).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = this.directory().exportName;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
