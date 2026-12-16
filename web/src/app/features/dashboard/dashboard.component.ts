import { Component, inject, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CommonModule } from '@angular/common';
import { SuppliersStore } from '../../store/suppliers.store';
import { ProductsStore } from '../../store/products.store';
import { PurchaseOrdersStore } from '../../store/purchase-orders.store';
import { SamplesStore } from '../../store/samples.store';
import { AuthService } from '../../core/services/auth.service';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './dashboard.component.html',
})
export class DashboardComponent implements OnInit {
  readonly suppliersStore = inject(SuppliersStore);
  readonly productsStore = inject(ProductsStore);
  readonly samplesStore = inject(SamplesStore);
  readonly purchaseOrdersStore = inject(PurchaseOrdersStore);
  readonly authService = inject(AuthService);

  ngOnInit(): void {
    this.suppliersStore.loadSuppliers();
    this.productsStore.loadProducts({});
    this.samplesStore.loadSamples();
    this.purchaseOrdersStore.loadPurchaseOrders();
  }
}
