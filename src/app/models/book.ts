// Details submitted when creating a book.
export interface CreateBookRequest {
  isbn: string | null;
  title: string;
  author: string;
  category: string;
  publisher: string | null;
  publicationYear: number | null;
  replacementCost: number;
  materialTypeId: number;
}

// Updating uses the same book details, plus the existing book's ID.
export interface UpdateBookRequest extends CreateBookRequest {
  id: number;
}

// A saved book includes the submitted details plus its ID and audit fields.
export interface ApiBook extends CreateBookRequest {
  id: number;
  createdBy: number;
  createdTime: string;
  updatedBy: number | null;
  updatedTime: string | null;
}

// One physical copy of a book.
export interface ApiBookCopy {
  id: number;
  bookId: number;
  barcode: string;
  status:
    | 'available'
    | 'hold'
    | 'borrowed'
    | 'damaged'
    | 'lost'
    | 'discarded';
  locationId: number;
  createdBy: number;
  createdTime: string;
}

export interface ApiMaterialType {
  id: number;
  name: string;
  isActive: boolean;
  createdBy: number;
  createdTime: string;
  updatedBy: number | null;
  updatedTime: string | null;
}


// Reuse book details, adjusting fields that can be empty in the form.
export type BookFormValue = Omit<CreateBookRequest, 'isbn' | 'publisher' | 'replacementCost' | 'materialTypeId'> & 
{
  isbn: string;
  publisher: string;
  replacementCost: number | null;
  materialTypeId: string;
};

// Shared response structure used by library endpoints.
export interface ApiResponse<T> {
  status: boolean;
  errorCode: number;
  statusMsg: string;
  body: T | null;
}

export type GetBooksResponse = ApiResponse<ApiBook[]>;
export type GetBookCopiesResponse = ApiResponse<ApiBookCopy[]>;
export type GetMaterialTypesResponse = ApiResponse<ApiMaterialType[]>;
export type SaveBookResponse = ApiResponse<null>;

// TEMPORARY 
// Existing screen model, retained while we migrate the catalogue.
export interface Book {
  id: string;
  isbn: string;
  title: string;
  author: string;
  category: string;
  publisher: string;
  publicationYear: number;
  replacementCost: number;
  totalCopies: number;
  availableCopies: number;
  description?: string;
  coverUrl?: string;
}

// Location information returned by the backend.
export interface ApiLocation {
  id: number;
  floor: string;
  rack: string;
  shelf: string;
  isActive: boolean;
  createdBy: number;
  createdTime: string;
  updatedBy: number | null;
  updatedTime: string | null;
}

// Only these existing copy fields are submitted when creating a copy.
export type CreateBookCopyRequest = Pick<
  ApiBookCopy,
  'bookId' | 'barcode' | 'locationId'
>;

export type GetLocationsResponse = ApiResponse<ApiLocation[]>;
export type SaveBookCopyResponse = ApiResponse<null>;