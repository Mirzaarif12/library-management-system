import { Component } from '@angular/core';
import { Members } from '../../members/members';

@Component({
  selector: 'app-staff-accounts',
  imports: [Members],
  template: '<app-members accountType="staff" />',
})
export class StaffAccounts {}
