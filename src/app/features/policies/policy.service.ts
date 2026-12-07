import { Service, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../environments/environment';
import type { ApiResponse } from '../../models/book';
import type { CreatePolicyRequest, LibraryPolicy } from '../../models/policy';

@Service()
export class PolicyService {
  private readonly http = inject(HttpClient);
  private readonly url = `${environment.libraryApiBaseUrl}/LibraryPolicy`;

  getPolicies() { return this.http.get<ApiResponse<LibraryPolicy[]>>(`${this.url}/GetPolicies`); }
  getCurrentPolicy() { return this.http.get<ApiResponse<LibraryPolicy | null>>(`${this.url}/GetCurrentPolicy`); }
  createPolicy(request: CreatePolicyRequest) {
    return this.http.post<ApiResponse<null>>(`${this.url}/CreatePolicy`, request);
  }
}
