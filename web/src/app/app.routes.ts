import { Routes } from '@angular/router';
import { LayoutComponent } from './layout/layout.component';
import { authGuard } from './core/guards/auth.guard';
import { roleGuard } from './core/guards/role.guard';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './core/services/auth.service';

const marketingGuard = () => {
  const auth = inject(AuthService);
  return auth.currentUser()?.role === 'employee' || auth.hasPermission('marketing') ||
    inject(Router).createUrlTree(['/dashboard']);
};

const commerceGuard = () => {
  const role = inject(AuthService).currentUser()?.role;
  return role === 'admin' || role === 'employee' || inject(Router).createUrlTree(['/dashboard']);
};

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () =>
      import('./features/login/login.component').then((m) => m.LoginComponent),
  },
  {
    path: '',
    component: LayoutComponent,
    canActivate: [authGuard],
    children: [
      { path: 'marketing', redirectTo: 'marketing/command-center', pathMatch: 'full' },
      { path: 'marketing/command-center', canActivate: [marketingGuard],
        loadComponent: () => import('./features/marketing/command-center.component').then(m => m.CommandCenterComponent) },
      { path: 'marketing/scout', canActivate: [roleGuard],
        loadComponent: () => import('./features/marketing/scout.component').then(m => m.ScoutComponent) },
      { path: 'marketing/qualification', canActivate: [marketingGuard],
        loadComponent: () => import('./features/marketing/qualification.component').then(m => m.QualificationComponent) },
      { path: 'marketing/affiliates', canActivate: [marketingGuard],
        loadComponent: () => import('./features/marketing/affiliate.component').then(m => m.AffiliateComponent) },
      { path: 'marketing/campaigns', canActivate: [marketingGuard],
        loadComponent: () => import('./features/marketing/campaign.component').then(m => m.CampaignComponent) },
      { path: 'marketing/influencers', canActivate: [marketingGuard],
        loadComponent: () => import('./features/marketing/influencers.component').then(m => m.InfluencersComponent) },
      { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
      { path: 'academy/admin/training', canActivate: [roleGuard], loadComponent: () => import('./features/academy/academy-training-admin.component').then(m=>m.AcademyTrainingAdminComponent) },
      { path: 'academy/my-learning', canActivate: [() => { const role=inject(AuthService).currentUser()?.role; return role==='admin'||role==='employee'||inject(AuthService).hasPermission('academy')||inject(Router).createUrlTree(['/dashboard']); }], loadComponent: () => import('./features/academy/academy-learning.component').then(m=>m.AcademyLearningComponent) },
      { path: 'academy/checklists', canActivate: [() => { const role=inject(AuthService).currentUser()?.role; return role==='admin'||role==='employee'||inject(AuthService).hasPermission('academy')||inject(Router).createUrlTree(['/dashboard']); }], loadComponent: () => import('./features/academy/academy-runs.component').then(m=>m.AcademyRunsComponent) },
      { path: 'academy/admin', canActivate: [roleGuard], loadComponent: () => import('./features/academy/academy-admin.component').then(m=>m.AcademyAdminComponent) },
      { path: 'academy/processes/:slug', canActivate: [() => { const role=inject(AuthService).currentUser()?.role; return role==='admin'||role==='employee'||inject(AuthService).hasPermission('academy')||inject(Router).createUrlTree(['/dashboard']); }], loadComponent: () => import('./features/academy/academy-process.component').then(m=>m.AcademyProcessComponent) },
      { path: 'academy', canActivate: [() => { const role=inject(AuthService).currentUser()?.role; return role==='admin'||role==='employee'||inject(AuthService).hasPermission('academy')||inject(Router).createUrlTree(['/dashboard']); }], loadComponent: () => import('./features/academy/academy-home.component').then(m=>m.AcademyHomeComponent) },
      {
        path: 'warehouse/equipment',
        canActivate: [() => {
          const role = inject(AuthService).currentUser()?.role;
          return role === 'admin' || role === 'employee' || inject(AuthService).hasPermission('warehouseView') || inject(Router).createUrlTree(['/dashboard']);
        }],
        loadComponent: () => import('./features/warehouse/equipment.component').then(m => m.EquipmentComponent),
      },
      {
        path: 'warehouse',
        canActivate: [() => {
          const role = inject(AuthService).currentUser()?.role;
          return role === 'admin' || role === 'employee' || inject(AuthService).hasPermission('warehouseView') || inject(Router).createUrlTree(['/dashboard']);
        }],
        loadComponent: () =>
          import('./features/warehouse/warehouse.component').then(m => m.WarehouseComponent),
      },
      {
        path: 'users',
        canActivate: [roleGuard],
        loadComponent: () =>
          import('./features/users/users-list.component').then((m) => m.UsersListComponent),
      },
      {
        path: 'users/new',
        canActivate: [roleGuard],
        loadComponent: () =>
          import('./features/users/user-form.component').then((m) => m.UserFormComponent),
      },
      {
        path: 'users/:id/edit',
        canActivate: [roleGuard],
        loadComponent: () =>
          import('./features/users/user-form.component').then((m) => m.UserFormComponent),
      },
      {
        path: 'settings/dropdowns',
        canActivate: [roleGuard],
        loadComponent: () =>
          import('./features/settings/dropdown-settings.component').then((m) => m.DropdownSettingsComponent),
      },
      {
        path: 'dashboard',
        loadComponent: () =>
          import('./features/dashboard/dashboard.component').then((m) => m.DashboardComponent),
      },
      {
        path: 'suppliers',
        loadComponent: () =>
          import('./features/suppliers/suppliers-list.component').then((m) => m.SuppliersListComponent),
      },
      {
        path: 'suppliers/new',
        loadComponent: () =>
          import('./features/suppliers/supplier-form.component').then((m) => m.SupplierFormComponent),
      },
      {
        path: 'suppliers/:id',
        loadComponent: () => import('./features/suppliers/supplier-detail.component').then(m => m.SupplierDetailComponent),
      },
      {
        path: 'suppliers/:id/edit',
        loadComponent: () =>
          import('./features/suppliers/supplier-form.component').then((m) => m.SupplierFormComponent),
      },
      {
        path: 'products',
        loadComponent: () =>
          import('./features/products/products-list.component').then((m) => m.ProductsListComponent),
      },
      {
        path: 'products/new',
        loadComponent: () =>
          import('./features/products/product-form.component').then((m) => m.ProductFormComponent),
      },
      {
        path: 'products/groups',
        canActivate: [() => {
          const role = inject(AuthService).currentUser()?.role;
          return role === 'admin' || role === 'employee' || inject(Router).createUrlTree(['/products']);
        }],
        loadComponent: () => import('./features/products/product-groups.component').then(m => m.ProductGroupsComponent),
      },
      {
        path: 'products/store-listing/:kind/:id',
        canActivate: [() => {
          const role = inject(AuthService).currentUser()?.role;
          return role === 'admin' || role === 'employee' || inject(Router).createUrlTree(['/products']);
        }],
        loadComponent: () => import('./features/products/store-listing.component').then(m => m.StoreListingComponent),
      },
      {
        path: 'products/:id',
        loadComponent: () =>
          import('./features/products/product-detail.component').then((m) => m.ProductDetailComponent),
      },
      {
        path: 'products/:id/edit',
        loadComponent: () =>
          import('./features/products/product-form.component').then((m) => m.ProductFormComponent),
      },
      {
        path: 'samples',
        loadComponent: () =>
          import('./features/samples/samples-list.component').then((m) => m.SamplesListComponent),
      },
      {
        path: 'samples/new',
        loadComponent: () =>
          import('./features/samples/sample-form.component').then((m) => m.SampleFormComponent),
      },
      {
        path: 'samples/:id',
        loadComponent: () =>
          import('./features/samples/sample-detail.component').then((m) => m.SampleDetailComponent),
      },
      {
        path: 'samples/:id/edit',
        loadComponent: () =>
          import('./features/samples/sample-form.component').then((m) => m.SampleFormComponent),
      },
      {
        path: 'samples/:id/receipt-protocol',
        loadComponent: () =>
          import('./features/samples/sample-receipt-protocol.component').then((m) => m.SampleReceiptProtocolComponent),
      },
      {
        path: 'purchase-orders',
        loadComponent: () =>
          import('./features/purchase-orders/purchase-orders-list.component').then((m) => m.PurchaseOrdersListComponent),
      },
      {
        path: 'purchase-orders/new',
        loadComponent: () =>
          import('./features/purchase-orders/purchase-order-form.component').then((m) => m.PurchaseOrderFormComponent),
      },
      {
        path: 'purchase-orders/:id',
        loadComponent: () =>
          import('./features/purchase-orders/purchase-order-detail.component').then((m) => m.PurchaseOrderDetailComponent),
      },
      {
        path: 'purchase-orders/:id/edit',
        loadComponent: () =>
          import('./features/purchase-orders/purchase-order-form.component').then((m) => m.PurchaseOrderFormComponent),
      },
      {
        path: 'forecasts',
        loadComponent: () =>
          import('./features/forecasts/forecasts-list.component').then((m) => m.ForecastsListComponent),
      },
      {
        path: 'experiences',
        loadComponent: () => import('./features/experiences/experiences.component').then(m => m.ExperiencesComponent),
      },
      {
        path: 'calendar/:id/manage',
        loadComponent: () => import('./features/events/event-operations.component').then(m => m.EventOperationsComponent),
      },
      {
        path: 'calendar/:id/offers',
        loadComponent: () => import('./features/events/event-offers.component').then(m => m.EventOffersComponent),
      },
      {
        path: 'calendar/:id/experiences',
        loadComponent: () => import('./features/experiences/experiences.component').then(m => m.ExperiencesComponent),
      },
      {
        path: 'calendar',
        loadComponent: () =>
          import('./features/events/calendar.component').then((m) => m.CalendarComponent),
      },
      {
        path: 'accounts',
        loadComponent: () =>
          import('./features/accounts/accounts-list.component').then((m) => m.AccountsListComponent),
      },
      {
        path: 'accounts/new',
        loadComponent: () =>
          import('./features/accounts/account-form.component').then((m) => m.AccountFormComponent),
      },
      {
        path: 'accounts/:id',
        loadComponent: () =>
          import('./features/accounts/account-detail.component').then((m) => m.AccountDetailComponent),
      },
      {
        path: 'accounts/:id/delivery-notes',
        loadComponent: () =>
          import('./features/accounts/account-delivery-notes.component').then((m) => m.AccountDeliveryNotesComponent),
      },
      {
        path: 'accounts/:id/edit',
        loadComponent: () =>
          import('./features/accounts/account-form.component').then((m) => m.AccountFormComponent),
      },

      {
        path: 'contacts',
        loadComponent: () =>
          import('./features/contacts/contacts-list.component').then((m) => m.ContactsListComponent),
      },
      {
        path: 'contacts/new',
        loadComponent: () =>
          import('./features/contacts/contact-form.component').then((m) => m.ContactFormComponent),
      },
      {
        path: 'contacts/:id',
        loadComponent: () =>
          import('./features/contacts/contact-detail.component').then((m) => m.ContactDetailComponent),
      },
      {
        path: 'contacts/:id/edit',
        loadComponent: () =>
          import('./features/contacts/contact-form.component').then((m) => m.ContactFormComponent),
      },
      ...(['listings','inventory','settings','overview'] as const).map(page => ({
        path: page === 'overview' ? 'ecommerce' : 'ecommerce/'+page,
        canActivate: [commerceGuard],
        data: { page },
        loadComponent: () => import('./features/ecommerce/commerce-workspace.component').then(m=>m.CommerceWorkspaceComponent),
      })),
      {path:'ecommerce/support',canActivate:[commerceGuard],loadComponent:()=>import('./features/ecommerce/support.component').then(m=>m.SupportComponent)},
      {path:'ecommerce/customers',canActivate:[commerceGuard],loadComponent:()=>import('./features/ecommerce/customers.component').then(m=>m.CustomersComponent)},
      {path:'ecommerce/analytics',canActivate:[commerceGuard],loadComponent:()=>import('./features/ecommerce/analytics.component').then(m=>m.AnalyticsComponent)},
      {path:'ecommerce/returns',canActivate:[commerceGuard],loadComponent:()=>import('./features/ecommerce/returns.component').then(m=>m.ReturnsComponent)},
      {path:'ecommerce/shipping-providers',canActivate:[commerceGuard],loadComponent:()=>import('./features/ecommerce/shipping-providers.component').then(m=>m.ShippingProvidersComponent)},
      {path:'ecommerce/promotions',canActivate:[commerceGuard],loadComponent:()=>import('./features/ecommerce/promotions.component').then(m=>m.PromotionsComponent)},
      {path:'ecommerce/bundles',canActivate:[commerceGuard],loadComponent:()=>import('./features/ecommerce/bundles.component').then(m=>m.BundlesComponent)},
      ...(['shipping','payments'] as const).map(queue => ({
        path: 'ecommerce/'+queue,
        canActivate: [commerceGuard],
        data: { queue },
        loadComponent: () => import('./features/online-orders/online-orders.component').then(m=>m.OnlineOrdersComponent),
      })),
      {
        path: 'online-orders',
        canActivate: [() => {
          const role=inject(AuthService).currentUser()?.role;
          return role==='admin'||role==='employee'||inject(Router).createUrlTree(['/dashboard']);
        }],
        loadComponent:()=>import('./features/online-orders/online-orders.component').then(m=>m.OnlineOrdersComponent),
      },
      {
        path: 'b2c-requests',
        loadComponent: () =>
          import('./features/b2c-requests/b2c-requests-list.component').then((m) => m.B2cRequestsListComponent),
      },
      {
        path: 'b2c-requests/new',
        loadComponent: () =>
          import('./features/b2c-requests/b2c-request-form.component').then((m) => m.B2cRequestFormComponent),
      },
      {
        path: 'b2c-requests/:id/edit',
        loadComponent: () =>
          import('./features/b2c-requests/b2c-request-form.component').then((m) => m.B2cRequestFormComponent),
      },
      // Accounting Routes
      { path: 'accounting/founders', canActivate: [() => { const role=inject(AuthService).currentUser()?.role; return role==='admin'||role==='accountant'||inject(Router).createUrlTree(['/dashboard']); }], loadComponent: () => import('./features/accounting/founder-accounts.component').then(m=>m.FounderAccountsComponent) },
      {
        path: 'accounting',
        pathMatch: 'full',
        redirectTo: 'accounting/simple',
      },
      {
        path: 'accounting/simple',
        loadComponent: () =>
          import('./features/accounting/simple-accounting.component').then(m => m.SimpleAccountingComponent),
      },
      {
        path: 'accounting/chart-of-accounts',
        loadComponent: () =>
          import('./features/accounting/chart-of-accounts.component').then((m) => m.ChartOfAccountsComponent),
      },
      {
        path: 'accounting/journal',
        loadComponent: () =>
          import('./features/accounting/journal.component').then((m) => m.JournalComponent),
      },
      {
        path: 'accounting/invoices',
        loadComponent: () =>
          import('./features/accounting/invoices.component').then((m) => m.InvoicesComponent),
      },
      {
        path: 'accounting/reports',
        loadComponent: () =>
          import('./features/accounting/reports.component').then((m) => m.ReportsComponent),
      },
      {
        path: 'accounting/reconciliation',
        loadComponent: () =>
          import('./features/accounting/reconciliation-dashboard.component').then((m) => m.ReconciliationDashboardComponent),
      },
      {
        path: 'accounting/bank-reconciliation',
        loadComponent: () =>
          import('./features/accounting/phase2l-bank.component').then(m => m.Phase2LBankComponent),
      },
      {
        path: 'accounting/production-readiness',
        loadComponent: () =>
          import('./features/accounting/phase2m-readiness.component').then(m => m.Phase2MReadinessComponent),
      },
    ],
  },
];

