import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AuthService } from '../auth/authservice';

@Component({
  selector: 'app-master-data',
  imports: [RouterLink],
  templateUrl: './master-data.html',
  styleUrl: './master-data.css',
})
export class MasterData {
  private readonly auth = inject(AuthService);
  protected readonly canViewMaterialTypes = computed(() => this.auth.hasPermission('LibraryMaterialTypes', 'view'));
  protected readonly canViewLocations = computed(() => this.auth.hasPermission('LibraryLocations', 'view'));
}