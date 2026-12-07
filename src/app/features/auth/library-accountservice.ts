import { Service, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import type { ApiResponse } from '../../models/book';

export interface LibraryAccount {
  id: number;
  userName: string | null;
  email: string | null;
  icNo: string | null;
  phoneNum: string | null;
  staffId: string | null;
  userRoleId: number;
  userRoleName: string | null;
  isActive: boolean;
  isDeleted: boolean;
  createdTime: string | null;
}

export interface LibrarySuspension {
  id: number;
  userId: number;
  reason: string;
  suspendedBy: number;
  suspendedByName?: string | null;
  suspendedTime: string;
  restoredBy: number | null;
  restoredByName?: string | null;
  restoredTime: string | null;
}

@Service()
export class LibraryAccountService {
  private readonly http = inject(HttpClient);

  getLibraryUsers() {
    return this.http.get<ApiResponse<LibraryAccount[]>>(`${environment.sharedApiBaseUrl}/Users/GetLibraryUsers`);
  }

  getSuspensions() {
    return this.http.get<ApiResponse<LibrarySuspension[]>>(`${environment.libraryApiBaseUrl}/LibraryUserSuspension/GetSuspensions`);
  }

  suspendUser(userId: number, reason: string) {
  return this.http.post<ApiResponse<null>>(`${environment.libraryApiBaseUrl}/LibraryUserSuspension/SuspendLibraryUser`,
    {
      userId,
      reason: reason.trim(),
    },
  );
}

restoreUser(suspensionId: number) {return this.http.post<ApiResponse<null>>(`${environment.libraryApiBaseUrl}/LibraryUserSuspension/RestoreLibraryUser`, { suspensionId },);
}
}
