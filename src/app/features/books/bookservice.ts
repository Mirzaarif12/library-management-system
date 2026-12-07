import { Service, afterNextRender, effect, signal, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import type{ Book, GetBooksResponse, GetBookCopiesResponse, GetMaterialTypesResponse, SaveBookResponse, CreateBookRequest, UpdateBookRequest, CreateBookCopyRequest, GetLocationsResponse, SaveBookCopyResponse, ApiResponse, ApiLocation } from '../../models/book';
import { environment } from '../../../environments/environment';

@Service()
export class BookService {

  private readonly http = inject(HttpClient);
  private readonly apiBaseUrl = environment.libraryApiBaseUrl;

  // Retrieve book information from the library backend.
  getBooks() { return this.http.get<GetBooksResponse>(`${this.apiBaseUrl}/Book/GetBooks`);}

  // Retrieve physical copies for calculating catalogue availability.
  getBookCopies() {return this.http.get<GetBookCopiesResponse>(`${this.apiBaseUrl}/BookCopy/GetBookCopies`);}

  // Retrieve material types for catalogue labels and book forms.
  getMaterialTypes() {return this.http.get<GetMaterialTypesResponse>(`${this.apiBaseUrl}/MaterialType/GetMaterialType`,);}

  // Create a new material type in the backend.
  createMaterialType(name: string) {
    return this.http.post<ApiResponse<null>>(`${this.apiBaseUrl}/MaterialType/CreateMaterialType`,{ name: name.trim() });
  }

  // Update an existing material type in the backend.
  updateMaterialType(id: number, name: string) {
    return this.http.post<ApiResponse<null>>(`${this.apiBaseUrl}/MaterialType/UpdateMaterialType`,{ id, name: name.trim() });
  }
    
  // Set the status of a material type.
  setMaterialTypeStatus(id: number, isActive: boolean) {
    return this.http.post<ApiResponse<null>>(`${this.apiBaseUrl}/MaterialType/SetMaterialTypeStatus`,{ id, isActive },);
  }
  
  // Save a new book record in the backend.
  createBook(request: CreateBookRequest) {
    return this.http.post<SaveBookResponse>(`${this.apiBaseUrl}/Book/CreateBook`, request);
  }

  // Update an existing book through the backend.
  updateBook(request: UpdateBookRequest) {
    return this.http.post<SaveBookResponse>( `${this.apiBaseUrl}/Book/UpdateBook`, request );
  }

  // Retrieve locations for displaying names and selecting a destination.
  getLocations() {
    return this.http.get<GetLocationsResponse>( `${this.apiBaseUrl}/Location/GetLocations` );
  }
  
  createLocation(location: Pick<ApiLocation, 'floor' | 'rack' | 'shelf'>) {
    return this.http.post<ApiResponse<null>>(`${this.apiBaseUrl}/Location/CreateLocation`,
    {floor: location.floor.trim(), rack: location.rack.trim(), shelf: location.shelf.trim()});
  }
  
  // Set the status of a location.
  setLocationStatus(id: number, isActive: boolean) {
    return this.http.post<ApiResponse<null>>(`${this.apiBaseUrl}/Location/SetLocationStatus`, { id, isActive });
  }

  // Register one physical copy of an existing book.
  createBookCopy(request: CreateBookCopyRequest) {
    return this.http.post<SaveBookCopyResponse>( `${this.apiBaseUrl}/BookCopy/CreateBookCopy`, request );
  }

  // Signal to indicate whether the storage is ready 
  private readonly storageReady = signal(false);
 
    constructor() {
      afterNextRender(() => {
          try {
          const saved = localStorage.getItem('library-books');

          if (saved) {
              const parsed: unknown = JSON.parse(saved);

              if (Array.isArray(parsed)) {this.books.set(parsed as Book[]);}
          }
          } catch {
          // Keep the sample books if saved data can't be read.
          } finally {
          this.storageReady.set(true); 
          }
      });

      effect(() => {
          if (!this.storageReady()) return;

          localStorage.setItem('library-books', JSON.stringify(this.books()));
      });
    }
    
   readonly books = signal<Book[]>([
    {
      id: 'BK-001',
      isbn: '9780465050659',
      title: 'The Design of Everyday Things',
      author: 'Don Norman',
      category: 'Design',
      publisher: 'Basic Books',
      publicationYear: 2013,
      replacementCost: 30,
      totalCopies: 5,
      availableCopies: 3,
    },
    {
      id: 'BK-002',
      isbn: '9780735211292',
      title: 'Atomic Habits',
      author: 'James Clear',
      category: 'Self-Help',
      publisher: 'Avery',
      publicationYear: 2018,
      replacementCost: 25,
      totalCopies: 5,
      availableCopies: 5,
    },
    {
      id: 'BK-003',
      isbn: '9780525559474',
      title: 'The Midnight Library',
      author: 'Matt Haig',
      category: 'Fiction',
      publisher: 'Viking',
      publicationYear: 2020,
      replacementCost: 20,
      totalCopies: 5,
      availableCopies: 3,
    },
    {
      id: 'BK-004',
      isbn: '9780735211292',
      title: 'The 7 Habits of Highly Effective People',
      author: 'Stephen R. Covey',
      category: 'Self-Help',
      publisher: 'Simon & Schuster',
      publicationYear: 2004,
      replacementCost: 25,
      totalCopies: 5,
      availableCopies: 5,
    },
    {
      id: 'BK-005',
      isbn: '9780143127741',
      title: 'Sapiens: A Brief History of Humankind',
      author: 'Yuval Noah Harari',
      category: 'History',
      publisher: 'HarperCollins',
      publicationYear: 2011,
      replacementCost: 45,
      totalCopies: 5,
      availableCopies: 5,
    },
    {
      id: 'BK-006',
      isbn: '9780062316097',
      title: 'The Alchemist',
      author: 'Paulo Coelho',
      category: 'Fiction',
      publisher: 'HarperCollins',
      publicationYear: 1988,
      replacementCost: 49.90,
      totalCopies: 5,
      availableCopies: 5,
    },
  ]); 
}