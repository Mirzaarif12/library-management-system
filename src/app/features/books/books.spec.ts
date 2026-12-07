import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of, Subject, throwError } from 'rxjs';
import type {
  ApiBook,
  ApiBookCopy,
  ApiResponse,
  GetBookCopiesResponse,
  SaveBookCopyResponse,
} from '../../models/book';
import { AuthService } from '../auth/authservice';
import { Books } from './books';
import { BookService } from './bookservice';

const success = <T>(body: T): ApiResponse<T> => ({
  status: true,
  errorCode: 0,
  statusMsg: '',
  body,
});

const book: ApiBook = {
  id: 1,
  title: 'Railway Operations',
  author: 'Example Author',
  category: 'Railways',
  isbn: null,
  publisher: null,
  publicationYear: null,
  replacementCost: 50,
  materialTypeId: 1,
  createdBy: 34,
  createdTime: '2026-11-30T09:00:00',
  updatedBy: null,
  updatedTime: null,
};

const copy: ApiBookCopy = {
  id: 1,
  bookId: book.id,
  barcode: 'MYRA-001',
  status: 'available',
  locationId: 1,
  createdBy: book.createdBy,
  createdTime: book.createdTime,
};

describe('Books', () => {
  let fixture: ComponentFixture<Books>;
  let host: HTMLElement;
  let service: {
    getBooks: ReturnType<typeof vi.fn<BookService['getBooks']>>;
    getBookCopies: ReturnType<typeof vi.fn<BookService['getBookCopies']>>;
    getMaterialTypes: ReturnType<typeof vi.fn<BookService['getMaterialTypes']>>;
    getLocations: ReturnType<typeof vi.fn<BookService['getLocations']>>;
    createBook: ReturnType<typeof vi.fn<BookService['createBook']>>;
    updateBook: ReturnType<typeof vi.fn<BookService['updateBook']>>;
    createBookCopy: ReturnType<typeof vi.fn<BookService['createBookCopy']>>;
  };

  async function render(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function mount(): Promise<void> {
    fixture = TestBed.createComponent(Books);
    host = fixture.nativeElement;

    // jsdom has no native dialog methods; simulate opening and the close event.
    const dialog = element<HTMLDialogElement>('.copy-dialog');
    dialog.showModal = vi.fn(() => {
      dialog.open = true;
    });
    dialog.close = vi.fn(() => {
      dialog.open = false;
      dialog.dispatchEvent(new Event('close'));
    });

    await render();
  }

  async function viewCopies(
    trigger = element<HTMLButtonElement>('.view-copies-button'),
  ): Promise<void> {
    trigger.click();
    await render();
  }

  function element<T extends HTMLElement>(selector: string): T {
    const found = host.querySelector<T>(selector);
    if (!found) throw new Error(`Missing element: ${selector}`);
    return found;
  }

  function button(text: string): HTMLButtonElement {
    const found = [...host.querySelectorAll('button')].find(
      (candidate) => candidate.textContent?.trim() === text,
    );
    if (!found) throw new Error(`Missing button: ${text}`);
    return found;
  }

  async function fill(selector: string, value: string): Promise<void> {
    const control = element<HTMLInputElement | HTMLSelectElement>(selector);
    control.value = value;
    control.dispatchEvent(new Event('input', { bubbles: true }));
    await render();
  }

  beforeEach(async () => {
    const audit = {
      createdBy: 34,
      createdTime: book.createdTime,
      updatedBy: null,
      updatedTime: null,
    };
    service = {
      getBooks: vi.fn<BookService['getBooks']>(() => of(success([book]))),
      getBookCopies: vi.fn<BookService['getBookCopies']>(() => of(success([]))),
      getMaterialTypes: vi.fn<BookService['getMaterialTypes']>(() =>
        of(success([{ id: 1, name: 'Book', isActive: true, ...audit }])),
      ),
      getLocations: vi.fn<BookService['getLocations']>(() =>
        of(success([{ id: 1, floor: 'G', rack: '1', shelf: '1', isActive: true, ...audit }])),
      ),
      createBook: vi.fn<BookService['createBook']>(() => of(success(null))),
      updateBook: vi.fn<BookService['updateBook']>(() => of(success(null))),
      createBookCopy: vi.fn<BookService['createBookCopy']>(() => of(success(null))),
    };

    await TestBed.configureTestingModule({
      imports: [Books],
      providers: [
        { provide: BookService, useValue: service },
        {
          provide: AuthService,
          useValue: {
            currentUser: signal({ id: '34', email: 'admin@example.test', role: 'admin' }),
          },
        },
      ],
    }).compileComponents();

    await mount();
  });

  it('shows copies only under their title, counts available copies and resolves recorded locations', async () => {
    fixture.destroy();
    const statuses = ['available', 'hold', 'borrowed', 'damaged', 'lost', 'discarded'] as const;
    service.getBooks.mockReturnValue(of(success([book, { ...book, id: 2, title: 'Empty title' }])));
    service.getBookCopies.mockReturnValue(
      of(
        success([
          ...statuses.map((status, index) => ({
            ...copy,
            id: index + 1,
            barcode: `MYRA-${index + 1}`,
            status,
            locationId: index === 1 ? 2 : index === 2 ? 99 : 1,
          })),
          { ...copy, id: 20, bookId: 99, barcode: 'OTHER-TITLE' },
        ]),
      ),
    );
    service.getLocations.mockReturnValue(
      of(
        success([
          {
            id: 1,
            floor: 'G',
            rack: '1',
            shelf: '1',
            isActive: true,
            createdBy: 34,
            createdTime: book.createdTime,
            updatedBy: null,
            updatedTime: null,
          },
          {
            id: 2,
            floor: 'G',
            rack: 'DMG-01',
            shelf: '1',
            isActive: false,
            createdBy: 34,
            createdTime: book.createdTime,
            updatedBy: null,
            updatedTime: null,
          },
        ]),
      ),
    );
    await mount();

    const cards = [...host.querySelectorAll('.book-card')];
    const railwayCard = cards.find((card) => card.querySelector('h3')?.textContent === book.title);
    expect(railwayCard).toBeDefined();
    expect(railwayCard?.textContent).toContain('Total registered copies: 6');
    expect(railwayCard?.textContent).toContain('Available copies: 1');
    expect(railwayCard?.textContent).not.toContain('OTHER-TITLE');
    await viewCopies(railwayCard!.querySelector<HTMLButtonElement>('.view-copies-button')!);
    const rows = [...element('.copy-dialog').querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(6);
    expect(rows.map((row) => row.querySelector('.copy-status')?.textContent)).toEqual(statuses);
    expect(rows[0].textContent).toMatch(/Floor G\s*· Rack 1\s*· Shelf 1/);
    expect(rows[1].textContent).toContain('DMG-01');
    expect(rows[1].textContent).toContain('Inactive location');
    expect(rows[2].textContent).toContain('Location not found (ID 99)');
    const emptyCard = cards.find((card) => card.querySelector('h3')?.textContent === 'Empty title');
    button('Close').click();
    await render();
    await viewCopies(emptyCard!.querySelector<HTMLButtonElement>('.view-copies-button')!);
    expect(element('.copy-dialog').textContent).toContain(
      'No physical copies have been registered',
    );
    expect(element('.copy-dialog').querySelector('table')).toBeNull();
  });

  it('shows pending or failed copy requests without reporting an empty inventory', async () => {
    fixture.destroy();
    const pending = new Subject<GetBookCopiesResponse>();
    service.getBookCopies.mockReturnValue(pending);
    await mount();
    await viewCopies();
    expect(element('.copy-dialog').textContent).toContain('Loading physical copies');
    expect(host.textContent).not.toContain('Total registered copies: 0');

    pending.next({
      status: false,
      errorCode: 99,
      statusMsg: 'Copy data is unavailable.',
      body: null,
    });
    pending.complete();
    await render();
    expect(element('.copy-dialog').textContent).toContain('Copy data is unavailable.');
    expect(host.textContent).not.toContain('No physical copies have been registered');
    expect(element('.book-card h3').textContent).toBe(book.title);
  });

  it('preserves barcode and status details when the location request fails', async () => {
    fixture.destroy();
    service.getBookCopies.mockReturnValue(of(success([copy])));
    service.getLocations.mockReturnValue(
      throwError(() => new Error('Location service unavailable')),
    );
    await mount();
    await viewCopies();
    const details = element('.copy-dialog');
    expect(details.textContent).toContain('Unable to load locations. Please try again.');
    expect(details.textContent).toContain(copy.barcode);
    expect(details.textContent).toContain(copy.status);
    expect(details.textContent).toContain('Location unavailable');
    expect(details.textContent).not.toContain('Location not found');
  });

  it('opens copy details outside the cards and restores focus on close without fetching again', async () => {
    const trigger = element<HTMLButtonElement>('.view-copies-button');
    trigger.focus();
    await viewCopies(trigger);
    const dialog = element<HTMLDialogElement>('.copy-dialog');
    expect(dialog.open).toBe(true);
    expect(element('.copy-dialog-header').textContent).toContain(book.title);
    expect(host.querySelector('.book-card dialog')).toBeNull();
    expect(host.querySelector('.book-card .copy-table')).toBeNull();
    expect(service.getBookCopies).toHaveBeenCalledTimes(1);
    expect(service.getLocations).toHaveBeenCalledTimes(1);

    button('Close').click();
    await render();
    expect(dialog.open).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it.each(['create', 'update'] as const)(
    'validates and submits the shared book form for %s',
    async (mode) => {
      button(mode === 'create' ? '+ Add book' : 'Edit').click();
      await render();
      expect(button('Add copy').disabled).toBe(true);

      // A blank required field must stop either save mode before it reaches the API.
      await fill('#book-title', '   ');
      element<HTMLFormElement>('form[aria-labelledby="add-book-title"]').requestSubmit();
      await render();
      expect(service.createBook).not.toHaveBeenCalled();
      expect(service.updateBook).not.toHaveBeenCalled();
      expect(element('#book-title-error').textContent).toContain('cannot contain only spaces');

      await fill('#book-title', '  Updated railway book  ');
      await fill('#book-author', book.author);
      await fill('#book-category', book.category);
      await fill('#book-replacementCost', '50');
      await fill('#book-material-type', '1');
      element<HTMLFormElement>('form[aria-labelledby="add-book-title"]').requestSubmit();
      await render();

      const { id, createdBy, createdTime, updatedBy, updatedTime, ...details } = book;
      const request = { ...details, title: 'Updated railway book' };
      if (mode === 'create') {
        expect(service.createBook).toHaveBeenCalledExactlyOnceWith(request);
        expect(service.updateBook).not.toHaveBeenCalled();
      } else {
        expect(service.updateBook).toHaveBeenCalledExactlyOnceWith({ ...request, id });
        expect(service.createBook).not.toHaveBeenCalled();
      }
      expect(host.querySelector('#add-book-title')).toBeNull();
      expect(service.getBooks).toHaveBeenCalledTimes(2);
      expect(button('Add copy').disabled).toBe(false);
    },
  );

  it('keeps a rejected copy editable and prevents repeated submissions while saving', async () => {
    const pending = new Subject<SaveBookCopyResponse>();
    service.createBookCopy.mockReturnValue(pending);
    button('Add copy').click();
    await render();
    expect(button('+ Add book').disabled).toBe(true);
    expect(button('Edit').disabled).toBe(true);

    await fill('#copy-barcode', '  MYRA-001  ');
    await fill('#copy-location', '1');
    const copyForm = element<HTMLFormElement>('form[aria-labelledby="add-copy-title"]');
    copyForm.requestSubmit();
    await render();
    copyForm.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(service.createBookCopy).toHaveBeenCalledExactlyOnceWith({
      bookId: 1,
      barcode: 'MYRA-001',
      locationId: 1,
    });

    pending.next({
      status: false,
      errorCode: 99,
      statusMsg: 'This barcode is already registered.',
      body: null,
    });
    await render();
    expect(element('[role="alert"]').textContent).toContain('already registered');
    expect(element<HTMLInputElement>('#copy-barcode').value).toBe('  MYRA-001  ');
    expect(service.getBookCopies).toHaveBeenCalledTimes(1);

    pending.complete();
    service.createBookCopy.mockReturnValue(of(success(null)));
    service.getBookCopies.mockReturnValue(of(success([{ ...copy, barcode: 'MYRA-002' }])));
    await fill('#copy-barcode', 'MYRA-002');
    copyForm.requestSubmit();
    await render();
    expect(host.querySelector('#add-copy-title')).toBeNull();
    expect(service.getBookCopies).toHaveBeenCalledTimes(2);
    expect(button('+ Add book').disabled).toBe(false);
    await viewCopies();
    expect(element('.copy-table').textContent).toContain('MYRA-002');
    expect(host.textContent).toContain('Available copies: 1');
  });
});
