import { Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DecimalPipe, DatePipe } from '@angular/common';
import { forkJoin } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { Supplier, SupplierStatus } from '../../core/models/supplier.model';
import { Product } from '../../core/models/product.model';
import { PurchaseOrder } from '../../core/models/purchase-order.model';

@Component({
  selector: 'app-supplier-detail',
  standalone: true,
  imports: [RouterLink, DecimalPipe, DatePipe],
  templateUrl: './supplier-detail.component.html',
})
export class SupplierDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly api = inject(ApiService);
  readonly supplier = signal<Supplier | null>(null);
  readonly products = signal<Product[]>([]);
  readonly orders = signal<PurchaseOrder[]>([]);
  readonly loading = signal(true);
  readonly error = signal('');
  readonly SupplierStatus = SupplierStatus;
  readonly tab = signal<'overview' | 'contacts' | 'products' | 'orders'>('overview');

  ngOnInit(): void {
    this.route.paramMap.subscribe(params => {
      const id = Number(params.get('id'));
      if (!Number.isInteger(id) || id < 1) {
        this.error.set('Invalid supplier ID');
        this.loading.set(false);
        return;
      }
      this.tab.set('overview');
      this.loading.set(true);
      this.error.set('');
      forkJoin({
        supplier: this.api.getSupplier(id),
        products: this.api.getProducts(id),
        orders: this.api.getPurchaseOrders(),
      }).subscribe({
        next: ({ supplier, products, orders }) => {
          this.supplier.set(supplier);
          this.products.set(products);
          this.orders.set(orders.filter(po => po.supplierId === id));
          this.loading.set(false);
        },
        error: () => {
          this.error.set('Unable to load supplier details. Please try again.');
          this.loading.set(false);
        },
      });
    });
  }

  get sortedTiers() {
    return [...(this.supplier()?.leadTimeTiers || [])].sort((a, b) => a.minQuantity - b.minQuantity);
  }
}
