import { Component, DestroyRef, afterNextRender, computed, inject, signal, ElementRef, Injector, viewChild } from '@angular/core';
import { CurrencyPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from '../auth/authservice';
import { BookService } from './bookservice';
import { form, FormField, required, maxLength, min, max, validate } from '@angular/forms/signals';
import type { ApiBook, ApiBookCopy, ApiMaterialType, ApiLocation, BookFormValue, CreateBookRequest, CreateBookCopyRequest } from '../../models/book';

@Component({
  selector: 'app-books',
  imports: [CurrencyPipe, FormField],
  templateUrl: './books.html',
  styleUrls: ['./books.css', './member-books.css'],
})

export class Books {
  private readonly bookService = inject(BookService);
  private readonly authService = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  // Used to move keyboard focus when opening and closing the form.
  private readonly injector = inject(Injector);
  private readonly addBookButton = viewChild<ElementRef<HTMLButtonElement>>('addBookButton');
  private readonly copyDetailsDialog = viewChild<ElementRef<HTMLDialogElement>>('copyDetailsDialog');
  protected readonly viewingCopiesBook = signal<ApiBook | null>(null);
  private copyDetailsTrigger: HTMLButtonElement | null = null;

  // Book records and request state.
  protected readonly apiBooks = signal<ApiBook[]>([]);
  protected readonly booksLoading = signal(true);
  protected readonly booksError = signal('');

  // Physical copies and their loading state.
  private readonly apiBookCopies = signal<ApiBookCopy[]>([]);
  protected readonly copiesLoading = signal(true);
  protected readonly copiesError = signal('');

  // Material types used by catalogue labels and book forms.
  protected readonly apiMaterialTypes = signal<ApiMaterialType[]>([]);
  protected readonly materialTypesLoading = signal(true);
  protected readonly materialTypesError = signal('');

  // Keep all locations for lookup, including historical inactive locations.
  private readonly apiLocations = signal<ApiLocation[]>([]);
  protected readonly locationsLoading = signal(false);
  protected readonly locationsError = signal('');

  // Catalogue display controls.
  protected readonly searchText = signal('');
  protected readonly selectedCategory = signal('All');
  protected readonly sortOrder = signal<'title-asc' | 'title-desc' | 'author-asc'>('title-asc');
  protected readonly viewMode = signal<'list' | 'grid'>('list');

  // Null means creating; a number identifies the book being edited.
  protected readonly editingBookId = signal<number | null>(null);

  // Add Book form state.
  protected readonly showBookForm = signal(false);
  protected readonly savingBook = signal(false);
  protected readonly saveBookError = signal('');
  protected readonly saveBookMessage = signal('');

  // Start with empty fields rather than automatically choosing values.
  private readonly emptyBookDraft: BookFormValue = {
    title: '',
    author: '',
    category: '',
    isbn: '',
    publisher: '',
    publicationYear: null,
    replacementCost: null,
    materialTypeId: '',
  };

  private readonly bookDraft = signal<BookFormValue>({ ...this.emptyBookDraft });

  // The selected book determines which title receives the new copy.
  protected readonly copyBook = signal<ApiBook | null>(null);
  protected readonly savingCopy = signal(false);
  protected readonly copyError = signal('');
  protected readonly copyMessage = signal('');

  // Remember the opening button so Cancel can restore keyboard focus.
  private copyFormTrigger: HTMLButtonElement | null = null;
  private bookFormTrigger: HTMLButtonElement | null = null;

  // Both fields are strings in the form; locationId is converted on submission.
  private readonly copyDraft = signal({
    barcode: '', locationId: '',
  });

  // These values control presentation. The backend enforces permissions.
  protected readonly isMember = computed(() => this.authService.currentUser()?.role === 'member');

  protected readonly canCreateBook = computed(() => this.authService.hasPermission('LibraryBooks', 'create'));

  protected readonly canEditBook = computed(() => this.authService.hasPermission('LibraryBooks', 'edit'));

  protected readonly canCreateCopy = computed(() => this.authService.hasPermission('LibraryBookCopies', 'create'));

  protected readonly canManageBooks = computed(() => this.canCreateBook() || this.canEditBook() || this.canCreateCopy());

  // Only active material types can be selected for a new book.
  protected readonly activeMaterialTypes = computed(() => this.apiMaterialTypes().filter((type) => type.isActive));

  // New copies can only be assigned to active locations.
  protected readonly activeLocations = computed(() => this.apiLocations().filter((location) => location.isActive));

  // Book and copy forms share the same permission and busy-state checks.
  private readonly canStartForm = computed(() =>
      this.canManageBooks() &&
      !this.showBookForm() &&
      !this.copyBook() &&
      !this.savingBook() &&
      !this.savingCopy(),
  );

  protected readonly canOpenBookForm = computed(() =>
      this.canStartForm() &&
      !this.materialTypesLoading() &&
      !this.materialTypesError() &&
      this.activeMaterialTypes().length > 0,
  );

  protected readonly canOpenCopyForm = computed(() =>
      this.canCreateCopy() &&
      this.canStartForm() &&
      !this.locationsLoading() &&
      !this.locationsError() &&
      this.activeLocations().length > 0,
  );

  // Look up a material type name using its ID.
  protected readonly materialTypeNames = computed(() => new Map<number, string>(this.apiMaterialTypes().map((type) => [type.id, type.name])),);

  // Group physical copies once for both the detail table and catalogue counts.
  protected readonly copiesByBook = computed(() => {
    const groups = new Map<number, ApiBookCopy[]>();

    for (const copy of this.apiBookCopies()) {
      const copies = groups.get(copy.bookId) ?? [];
      copies.push(copy);
      groups.set(copy.bookId, copies);
    }

    return groups;
  });

  // Management users need to inspect all copy statuses.
  protected readonly canViewAllCopyStatuses = computed(() => this.canManageBooks() ||
    this.authService.hasPermission('LibraryInventoryAdjustments', 'view') ||
    this.authService.hasPermission('LibraryBorrowings', 'view'),
  );

  // Filter only the selected book's dialog, keeping source data unchanged.
  protected readonly visiblePhysicalCopies = computed(() => {
    const book = this.viewingCopiesBook();
    if (!book) return [];

    const copies = this.copiesByBook().get(book.id) ?? [];

    return this.canViewAllCopyStatuses() ? copies : copies.filter((copy) => copy.status === 'available');
  });

  // Include inactive locations so existing copies retain their recorded location.
  protected readonly locationsById = computed(() => new Map(this.apiLocations().map((location) => [location.id, location])),);

  // Group copy counts by the book they belong to.
  protected readonly copyCounts = computed(() => {
    const counts = new Map<number, { total: number; available: number }>();

    for (const [bookId, copies] of this.copiesByBook()) {
      counts.set(bookId, {
        total: copies.length, available: copies.filter((copy) => copy.status === 'available').length,
      });
    }

    return counts;
  });

  // Derive category options from the loaded books.
  protected readonly categories = computed(() => [
    'All', ...new Set(this.apiBooks().map((book) => book.category)),
  ]);

  // Filter records without modifying the original API list.
  protected readonly filteredBooks = computed(() => {
    const query = this.searchText().trim().toLowerCase();
    const category = this.selectedCategory();

    return this.apiBooks().filter((book) => {
      const searchableText = `${book.title} ${book.author} ${book.category} ${book.isbn ?? ''}`.toLowerCase();

      const matchesSearch = !query || searchableText.includes(query);
      const matchesCategory = category === 'All' || book.category === category;

      return matchesSearch && matchesCategory;
    });
  });

  // Sort a copy so the original list retains its order.
  protected readonly visibleBooks = computed(() => {
    const books = [...this.filteredBooks()];
    const order = this.sortOrder();

    return books.sort((a, b) => {
      if (order === 'title-desc') {
        return b.title.localeCompare(a.title);
      }

      if (order === 'author-asc') {
        return a.author.localeCompare(b.author);
      }

      return a.title.localeCompare(b.title);
    });
  });

  // Labels, requirements and backend limits for the shared text inputs.
  protected readonly bookTextFields = [
    { name: 'title', label: 'Title', required: true, maxLength: 300 },
    { name: 'author', label: 'Author', required: true, maxLength: 200 },
    { name: 'category', label: 'Category', required: true, maxLength: 100 },
    { name: 'isbn', label: 'ISBN', required: false, maxLength: 20 },
    { name: 'publisher', label: 'Publisher', required: false, maxLength: 200 },
  ] as const;

  protected readonly bookNumberFields = [
    {
      name: 'publicationYear',
      label: 'Publication year',
      required: false,
      step: 1,
    },
    {
      name: 'replacementCost',
      label: 'Replacement cost (RM)',
      required: true,
      step: 0.01,
    },
  ] as const;

  protected readonly bookForm = form(this.bookDraft, (path) => {
    // Use the same field definitions for rendering and validation.
    for (const field of this.bookTextFields) {
      maxLength(path[field.name], field.maxLength, {
        message: `${field.label} must not exceed ${field.maxLength} characters.`,
      });

      if (field.required) {
        required(path[field.name], { message: `${field.label} is required.` });

        validate(path[field.name], ({ value }) =>
          value() && !value().trim()
            ? { kind: 'blank', message: `${field.label} cannot contain only spaces.` }
            : null,
        );
      }
    }

    // Publication year is optional, but must be a valid whole year.
    min(path.publicationYear, 1, { message: 'Publication year must be at least 1.' });

    max(path.publicationYear, 9999, { message: 'Publication year must not exceed 9999.' });

    validate(path.publicationYear, ({ value }) =>
      value() !== null && !Number.isInteger(value())
        ? { kind: 'integer', message: 'Enter a whole publication year.' }
        : null,
    );

    // Zero is allowed; an empty replacement cost is not.
    required(path.replacementCost, { message: 'Replacement cost is required.' });

    min(path.replacementCost, 0, { message: 'Replacement cost cannot be negative.' });

    max(path.replacementCost, 9999999999.99, {
      message: 'Replacement cost exceeds the allowed amount.',
    });

    // Ensure the replacement cost has at most two decimal places.
    validate(path.replacementCost, ({ value }) => {
      const amount = value();
      if (amount === null) return null;

      return Number.isFinite(amount) && Math.round(amount * 100) / 100 === amount
        ? null
        : { kind: 'precision', message: 'Enter a valid amount with at most two decimal places.' };
    });

    // The selected material type must currently be active.
    required(path.materialTypeId, { message: 'Select a material type.' });

    validate(path.materialTypeId, ({ value }) => {
      if (!value()) return null;

      return this.activeMaterialTypes().some((type) => type.id === Number(value()))
        ? null
        : { kind: 'materialType', message: 'Select an active material type.' };
    });
  });

  protected readonly copyForm = form(this.copyDraft, (path) => {
    required(path.barcode, { message: 'Enter a barcode.' });

    maxLength(path.barcode, 100, {
      message: 'Barcode must not exceed 100 characters.',
    });

    validate(path.barcode, ({ value }) =>
      value() && !value().trim()
        ? { kind: 'blank', message: 'Barcode cannot contain only spaces.' }
        : null,
    );

    required(path.locationId, { message: 'Select a location.' });

    validate(path.locationId, ({ value }) => {
      if (!value()) return null;

      return this.activeLocations().some((location) => location.id === Number(value()))
        ? null
        : { kind: 'location', message: 'Select an active location.' };
    });
  });

  constructor() {
    afterNextRender(() => {
      this.loadBookCopies();
      this.loadMaterialTypes();
      this.loadBooks();

      // Location names are also needed when viewing physical copies.
      this.loadLocations();
    });
  }

  // Load the catalogue initially and refresh it after a successful save.
  private loadBooks(): void {
    this.booksLoading.set(true);
    this.booksError.set('');

    this.bookService
      .getBooks()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.booksLoading.set(false);

          if (!response.status || response.body === null) {
            this.booksError.set(response.statusMsg || 'Unable to load books.');
            return;
          }
          this.apiBooks.set(response.body);
        },
        error: () => {
          this.booksLoading.set(false);
          this.booksError.set('Unable to load books. Please refresh the page.');
        },
      });
  }

  // Load physical copies separately so books remain visible if this fails.
  private loadBookCopies(): void {
    this.copiesLoading.set(true);
    this.copiesError.set('');
    this.bookService
      .getBookCopies()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.copiesLoading.set(false);

          if (!response.status || response.body === null) {
            this.copiesError.set(response.statusMsg || 'Unable to load copy counts.');
            return;
          }

          this.apiBookCopies.set(response.body);
        },
        error: () => {
          this.copiesLoading.set(false);
          this.copiesError.set('Unable to load copy counts. Please try again.');
        },
      });
  }

  // Load material types without blocking the book catalogue.
  private loadMaterialTypes(): void {
    this.bookService
      .getMaterialTypes()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.materialTypesLoading.set(false);

          if (!response.status || response.body === null) {
            this.materialTypesError.set(response.statusMsg || 'Unable to load material types.');
            return;
          }

          this.apiMaterialTypes.set(response.body);
        },
        error: () => {
          this.materialTypesLoading.set(false);
          this.materialTypesError.set('Unable to load material types. Please try again.');
        },
      });
  }

  // Retrieve locations used when registering physical copies.
  private loadLocations(): void {
    this.locationsLoading.set(true);
    this.locationsError.set('');

    this.bookService.getLocations().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: (response) => {
          this.locationsLoading.set(false);
          if (!response.status || response.body === null) {
            this.locationsError.set(response.statusMsg || 'Unable to load locations.');
            return;
          }

          this.apiLocations.set(response.body);
        },
        error: () => {
          this.locationsLoading.set(false);
          this.locationsError.set('Unable to load locations. Please try again.');
        },
      });
  }

  protected openAddForm(): void {
    if (!this.canOpenBookForm() || !this.canOpenBookForm()) return;

    this.bookFormTrigger = this.addBookButton()?.nativeElement ?? null;
    this.editingBookId.set(null);
    this.bookForm().reset({ ...this.emptyBookDraft });
    this.openBookForm();
  }

  protected openEditForm(book: ApiBook, trigger: HTMLButtonElement,): void {
    if (!this.canOpenBookForm() || !this.canOpenBookForm()) return;

    this.bookFormTrigger = trigger;
    this.editingBookId.set(book.id);

    // Populate the existing form with the selected book.
    this.bookForm().reset({
      title: book.title,
      author: book.author,
      category: book.category,
      isbn: book.isbn ?? '',
      publisher: book.publisher ?? '',
      publicationYear: book.publicationYear,
      replacementCost: book.replacementCost,
      materialTypeId: String(book.materialTypeId),
    });

    this.openBookForm();
  }

  // Shared opening behavior for both modes.
  private openBookForm(): void {
    this.saveBookError.set('');
    this.saveBookMessage.set('');
    this.showBookForm.set(true);

    afterNextRender(() => this.bookForm.title().focusBoundControl(), { injector: this.injector });
  }

  protected closeBookForm(): void {
    if (this.savingBook()) return;

    const trigger = this.bookFormTrigger;
    this.bookFormTrigger = null;

    this.showBookForm.set(false);
    this.editingBookId.set(null);

    afterNextRender(() => {
      if (trigger?.isConnected) {
        trigger.focus();
      } else {
        this.addBookButton()?.nativeElement.focus();
      }
    }, { injector: this.injector });
  }

  protected saveBook(event: Event): void {
    event.preventDefault();

    // Prevent repeated clicks while a request is running.
    const allowed = this.editingBookId() === null ? this.canCreateBook() : this.canEditBook();

    if (!allowed || this.savingBook()) return;

    this.saveBookError.set('');
    this.saveBookMessage.set('');

    // Reveal errors even when the user has not visited every input.
    this.bookForm().markAsTouched();

    const draft = this.bookDraft();

    if (this.bookForm().invalid() || draft.replacementCost === null) {
      const fields = [
        'title',
        'author',
        'category',
        'isbn',
        'publisher',
        'publicationYear',
        'replacementCost',
        'materialTypeId',
      ] as const;

      const invalidField = fields.find((key) => this.bookForm[key]().invalid());

      if (invalidField) {
        this.bookForm[invalidField]().focusBoundControl();
      }

      this.saveBookError.set('Please correct the highlighted fields.');
      return;
    }

    // Convert form values into the backend's expected request.
    const request: CreateBookRequest = {
      title: draft.title.trim(),
      author: draft.author.trim(),
      category: draft.category.trim(),
      isbn: draft.isbn.trim() || null,
      publisher: draft.publisher.trim() || null,
      publicationYear: draft.publicationYear,
      replacementCost: draft.replacementCost,
      materialTypeId: Number(draft.materialTypeId),
    };

    this.savingBook.set(true);

    const editingId = this.editingBookId();

    // Both endpoints return SaveBookResponse.
    const saveRequest =
      editingId === null
        ? this.bookService.createBook(request)
        : this.bookService.updateBook({ ...request, id: editingId });

    saveRequest.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (response) => {
        this.savingBook.set(false);

        if (!response.status) {
          this.saveBookError.set(response.statusMsg || 'Unable to save the book.');
          return;
        }

        this.saveBookMessage.set(response.statusMsg || 'Book details saved successfully.');

        this.bookForm().reset({ ...this.emptyBookDraft });
        this.closeBookForm();

        // Clear filters so they do not hide the newly created title.
        this.searchText.set('');
        this.selectedCategory.set('All');
        this.loadBooks();
      },
      error: () => {
        this.savingBook.set(false);
        this.saveBookError.set('Unable to save the book. Check your connection and permissions.');
      },
    });
  }

  // Open the floating copy list after its content renders.
  protected openCopyDetails(book: ApiBook, trigger: HTMLButtonElement): void {
    this.copyDetailsTrigger = trigger;
    this.viewingCopiesBook.set(book);

    afterNextRender(() => {
      this.copyDetailsDialog()?.nativeElement.showModal();
    }, { injector: this.injector });
  }

// Restore keyboard focus after Close or Escape.
protected closeCopyDetails(): void {
  this.viewingCopiesBook.set(null);

  const trigger = this.copyDetailsTrigger;
  this.copyDetailsTrigger = null;

  if (trigger?.isConnected) {
    trigger.focus();
  } else {
    this.addBookButton()?.nativeElement.focus();
  }
}

  protected openCopyForm(book: ApiBook, trigger: HTMLButtonElement): void {
    if (!this.canOpenCopyForm()) return;

    this.copyFormTrigger = trigger;
    this.copyForm().reset({ barcode: '', locationId: '' });
    this.copyError.set('');
    this.copyMessage.set('');
    this.copyBook.set(book);

    afterNextRender(() => this.copyForm.barcode().focusBoundControl(), { injector: this.injector });
  }

  protected closeCopyForm(): void {
    if (this.savingCopy()) return;

    const trigger = this.copyFormTrigger;
    this.copyBook.set(null);
    this.copyFormTrigger = null;

    afterNextRender(
      () => {
        if (trigger?.isConnected) {
          trigger.focus();
        } else {
          this.addBookButton()?.nativeElement.focus();
        }
      },
      { injector: this.injector },
    );
  }

  protected saveCopy(event: Event): void {
    event.preventDefault();

    const book = this.copyBook();
    if (!book || !this.canCreateCopy() || this.savingCopy()) return;

    this.copyError.set('');
    this.copyForm().markAsTouched();

    if (this.copyForm().invalid()) {
      if (this.copyForm.barcode().invalid()) {
        this.copyForm.barcode().focusBoundControl();
      } else {
        this.copyForm.locationId().focusBoundControl();
      }

      this.copyError.set('Please correct the highlighted fields.');
      return;
    }

    const draft = this.copyDraft();

    const request: CreateBookCopyRequest = {
      bookId: book.id,
      barcode: draft.barcode.trim(),
      locationId: Number(draft.locationId),
    };

    this.savingCopy.set(true);

    this.bookService
      .createBookCopy(request)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.savingCopy.set(false);

          if (!response.status) {
            this.copyError.set(response.statusMsg || 'Unable to create the copy.');
            return;
          }

          this.copyMessage.set(
            `${book.title}: ${response.statusMsg || 'Book copy created successfully.'}`,
          );

          this.closeCopyForm();
          this.loadBookCopies();
        },

        error: () => {
          this.savingCopy.set(false);
          this.copyError.set('Unable to save the copy. Check your connection and permissions.');
        },
      });
  }

  protected setSearchText(event: Event): void {
    const target = event.target;

    if (target instanceof HTMLInputElement) {
      this.searchText.set(target.value);
    }
  }

  protected setSelectedCategory(event: Event): void {
    const target = event.target;

    if (target instanceof HTMLSelectElement) {
      this.selectedCategory.set(target.value);
    }
  }

  protected setSortOrder(event: Event): void {
    const target = event.target;
    if (!(target instanceof HTMLSelectElement)) return;

    const value = target.value;

    this.sortOrder.set(value === 'title-desc' || value === 'author-asc' ? value : 'title-asc');
  }
}
