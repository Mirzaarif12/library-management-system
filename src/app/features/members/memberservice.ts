import { Service, afterNextRender, effect, signal } from '@angular/core';
import type { Member } from '../../models/member';

@Service()
export class MemberService {
// Signal to indicate whether the local storage is ready
    private readonly storageReady = signal(false);

// Signal to hold the list of members    
    constructor() {
    afterNextRender(() => {
        try {
        const saved = localStorage.getItem('library-members');

        if (saved) {
            const parsed: unknown = JSON.parse(saved);

            if (Array.isArray(parsed)) {
            this.members.set(parsed as Member[]);
            }
        }
        } catch {
        // Keep the sample members if saved data cannot be read.
        } finally {
        this.storageReady.set(true);
        }
    });
// Effect to save members to local storage whenever the members signal changes
    effect(() => {
        if (!this.storageReady()) return;

        try {
        localStorage.setItem('library-members', JSON.stringify(this.members()));
        } catch {
        // The browser may prevent local storage from being used.
        }
    });
    }

    readonly members = signal<Member[]>([
    {
        id: 'MB-001',
        icNo: 'SAMPLE-IC-001',
        name: 'Sara Lee',
        email: 'sara@example.com',
        phone: '012-3456789',
        registrationDate: '2026-09-29',
        status: 'active',
        borrowingLimit: 5,
    },
    {
        id: 'MB-002',
        icNo: 'SAMPLE-IC-002',
        name: 'John Doe',
        email: 'john@example.com',
        phone: '012-3456789',
        registrationDate: '2026-09-29',
        status: 'active',
        borrowingLimit: 5,
    },
    {
        id: 'MB-003',
        icNo: 'SAMPLE-IC-003',
        name: 'Jane Smith',
        email: 'jane@example.com',
        phone: '012-3456789',
        registrationDate: '2026-09-29',
        status: 'suspended',
        borrowingLimit: 5,
    },
]);

}
