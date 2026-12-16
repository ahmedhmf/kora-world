import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SuppliersStore } from '../../store/suppliers.store';
import { DialogService } from '../../core/services/dialog.service';
import { LucideAngularModule } from 'lucide-angular';
import { SUPPLIER_STATUS_LABELS, SupplierStatus } from '../../core/models/supplier.model';

@Component({
  selector: 'app-suppliers-list',
  standalone: true,
  imports: [RouterLink, LucideAngularModule],
  templateUrl: './suppliers-list.component.html',
})
export class SuppliersListComponent implements OnInit {
  readonly store = inject(SuppliersStore);
  readonly SupplierStatus = SupplierStatus;
  readonly statusLabels = SUPPLIER_STATUS_LABELS;
  readonly selectedStatus = signal<SupplierStatus | 'ALL'>('ALL');
  private readonly dialogService = inject(DialogService);

  readonly filteredSuppliers = computed(() => {
    const status = this.selectedStatus();
    const suppliers = this.store.suppliers();

    if (status === 'ALL') {
      return suppliers;
    }

    return suppliers.filter((supplier) => supplier.relationshipStatus === status);
  });

  ngOnInit(): void {
    this.store.loadSuppliers();
  }

  async delete(id: number): Promise<void> {
    const ok = await this.dialogService.confirm(
      'Delete Supplier',
      'Are you sure you want to delete this supplier?',
    );
    if (ok) {
      this.store.deleteSupplier(id);
    }
  }

  getPrimaryContact(supplier: any): string {
    if (!supplier.contacts || supplier.contacts.length === 0) return '—';
    const contact =
      supplier.contacts.find((c: any) => c.sendInfo) ||
      supplier.contacts.find((c: any) => c.sendPo) ||
      supplier.contacts[0];
    return contact ? `${contact.name} (${contact.email})` : '—';
  }

  statusClass(status: SupplierStatus): string {
    switch (status) {
      case SupplierStatus.TRIAL:
        return 'bg-blue-500/10 text-blue-400 border-blue-500/20';

      case SupplierStatus.ACTIVE:
        return 'bg-green-500/10 text-green-400 border-green-500/20';

      case SupplierStatus.REJECTED:
        return 'bg-red-500/10 text-red-400 border-red-500/20';
    }
  }
}
