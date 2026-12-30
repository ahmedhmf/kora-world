import { ChangeDetectorRef, Component, inject, signal, OnInit } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from '../core/services/auth.service';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import {
  LucideAngularModule,
} from 'lucide-angular';

interface NavItem {
  label: string;
  route: string;
  icon: string;
  roles?: string[];
  subItems?: { label: string; route: string; icon: string; roles?: string[] }[];
}

@Component({
  selector: 'app-layout',
  standalone: true,
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    FormsModule,
    LucideAngularModule,
  ],
  templateUrl: './layout.component.html',
})
export class LayoutComponent implements OnInit {
  readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  academyHelpCategory(): string | null {
    const role = this.authService.currentUser()?.role;
    if (role !== 'admin' && role !== 'employee' && !this.authService.hasPermission('academy')) return null;
    const path = this.router.url.split(/[?#]/)[0];
    if (/^\/purchase-orders(?:\/|$)/.test(path)) return 'purchasing';
    if (/^\/accounts(?:\/|$)/.test(path)) return 'sales';
    if (/^\/warehouse(?:\/|$)/.test(path)) return 'warehouse';
    if (/^\/(calendar|experiences)(?:\/|$)/.test(path)) return 'events';
    if (/^\/accounting(?:\/|$)/.test(path)) return 'finance';
    return null;
  }
  private readonly cdr = inject(ChangeDetectorRef);
  readonly isMobileOpen = signal(false);
  readonly isSidebarCollapsed = signal(false);

  ngOnInit(): void {
    try {
      this.isSidebarCollapsed.set(localStorage.getItem('kora.sidebar.collapsed') === 'true');
    } catch { /* Storage may be disabled in private browsing. */ }
    const active = this.navItems.find(item => item.subItems?.some(sub => this.router.url === sub.route || this.router.url.startsWith(sub.route + '/')));
    if (active) this.openSubmenus.update(value => ({ ...value, [active.label]: true }));
  }

  toggleSidebar(): void {
    const next = !this.isSidebarCollapsed();
    this.isSidebarCollapsed.set(next);
    try { localStorage.setItem('kora.sidebar.collapsed', String(next)); } catch { /* Storage optional. */ }
  }

  isNavigationActive(item: NavItem): boolean {
    const path = this.router.url.split(/[?#]/)[0];
    return path === item.route || path.startsWith(item.route + '/') ||
      !!item.subItems?.some(sub => path === sub.route || path.startsWith(sub.route + '/'));
  }

  navGroup(label: string): string {
    if (label === 'Dashboard') return 'WORKSPACE';
    if (label === 'E-Commerce') return 'ONLINE STORE';
    if (['Accounts', 'Commercial Operations', 'Contacts'].includes(label)) return 'SALES & RELATIONSHIPS';
    if (['Product Development', 'Warehouse', 'Equipment'].includes(label)) return 'PRODUCTS & OPERATIONS';
    if (['Calendar', 'Kora Experiences'].includes(label)) return 'EVENTS';
    if (label === 'Marketing') return 'MARKETING';
    if (label === 'Accounting') return 'FINANCE';
    if (label === 'Academy') return 'LEARNING';
    if (['Employees', 'Dropdown Settings'].includes(label)) return 'ADMINISTRATION';
    return 'WORKSPACE';
  }

  isNewNavGroup(index: number, items: NavItem[]): boolean {
    return index === 0 || this.navGroup(items[index - 1].label) !== this.navGroup(items[index].label);
  }


  readonly navItems: NavItem[] = [
    { label: 'Dashboard', route: '/dashboard', icon: 'layout-dashboard' },
    { label: 'Academy', route: '/academy', icon: 'book-open', roles: ['admin', 'employee'] },
    {
      label: 'Product Development',
      route: '/products',
      icon: 'package',
      subItems: [
        { label: 'Suppliers', route: '/suppliers', icon: 'factory' },
        { label: 'Products', route: '/products', icon: 'dribbble' },
        { label: 'Samples', route: '/samples', icon: 'flask-conical' },
      ],
    },
    {
      label: 'Accounts',
      route: '/accounts',
      icon: 'building-2',
    },
    {
      label: 'Commercial Operations',
      route: '/commercial',
      icon: 'briefcase',
      subItems: [
        { label: 'Forecasts', route: '/forecasts', icon: 'trending-up' },
        { label: 'Purchase Orders', route: '/purchase-orders', icon: 'clipboard-list' },
        { label: 'B2C Requests', route: '/b2c-requests', icon: 'smartphone' },
      ],
    },
    {
      label: 'E-Commerce',
      route: '/ecommerce',
      icon: 'shopping-cart',
      roles: ['admin','employee'],
      subItems: [
        { label: 'Overview', route: '/ecommerce', icon: 'layout-dashboard' },
        { label: 'Analytics & Reports', route: '/ecommerce/analytics', icon: 'bar-chart-3' },
        { label: 'Store Listings', route: '/ecommerce/listings', icon: 'package' },
        { label: 'Online Orders', route: '/online-orders', icon: 'shopping-cart' },
        { label: 'Online Inventory', route: '/ecommerce/inventory', icon: 'package' },
        { label: 'Shipping & Fulfillment', route: '/ecommerce/shipping', icon: 'truck' },
        { label: 'Returns & Exchanges', route: '/ecommerce/returns', icon: 'package' },
        { label: 'Shipping Providers', route: '/ecommerce/shipping-providers', icon: 'truck' },
        { label: 'Payments', route: '/ecommerce/payments', icon: 'wallet' },
        { label: 'Promotions', route: '/ecommerce/promotions', icon: 'tag' },
        { label: 'Bundles & cross-selling', route: '/ecommerce/bundles', icon: 'package' },
        { label: 'Customers', route: '/ecommerce/customers', icon: 'users' },
        { label: 'Customer support', route: '/ecommerce/support', icon: 'headphones' },
        { label: 'Store Settings', route: '/ecommerce/settings', icon: 'settings' },
      ],
    },
    {
      label: 'Accounting',
      route: '/accounting',
      icon: 'landmark',
      subItems: [
        { label: 'Simple Accounting', route: '/accounting/simple', icon: 'wallet' },
        { label: 'Founder Accounts', route: '/accounting/founders', icon: 'wallet', roles: ['admin','accountant'] },
        { label: 'Chart of Accounts', route: '/accounting/chart-of-accounts', icon: 'bar-chart-3' },
        { label: 'Journal Entries', route: '/accounting/journal', icon: 'book-open' },
        { label: 'Invoices', route: '/accounting/invoices', icon: 'receipt' },
        { label: 'Financial Reports', route: '/accounting/reports', icon: 'trending-up' },
        { label: 'Reconciliation Dashboard', route: '/accounting/reconciliation', icon: 'clipboard-check', roles: ['admin'] },
        { label: 'Bank Reconciliation', route: '/accounting/bank-reconciliation', icon: 'landmark', roles: ['admin'] },
        { label: 'Production Readiness', route: '/accounting/production-readiness', icon: 'shield-check', roles: ['admin'] },
      ],
    },
    { label: 'Warehouse', route: '/warehouse', icon: 'package', roles: ['admin', 'employee'] },
    { label: 'Equipment', route: '/warehouse/equipment', icon: 'package', roles: ['admin', 'employee'] },
    { label: 'Calendar', route: '/calendar', icon: 'calendar' },
    { label: 'Kora Experiences', route: '/experiences', icon: 'clipboard-list' },
    { label: 'Contacts', route: '/contacts', icon: 'contact' },
    { label: 'Marketing', route: '/marketing/command-center', icon: 'users', roles: ['admin', 'employee'],
      subItems: [{ label: 'Command Center', route: '/marketing/command-center', icon: 'layout-dashboard' },
        { label: 'Influencer Database', route: '/marketing/influencers', icon: 'contact' },
        { label: 'Influencer Scout', route: '/marketing/scout', icon: 'search', roles: ['admin'] },
        { label: 'Qualification & Outreach', route: '/marketing/qualification', icon: 'clipboard-list' },
        { label: 'Campaigns & Gifting', route: '/marketing/campaigns', icon: 'package' },
        { label: 'Affiliate Performance', route: '/marketing/affiliates', icon: 'package' }] },
    { label: 'Employees', route: '/users', icon: 'users', roles: ['admin'] },
    { label: 'Dropdown Settings', route: '/settings/dropdowns', icon: 'settings', roles: ['admin'] },
  ];

  // All submenus start closed; user controls whether they are expanded.
  // Keep submenu links mounted to prevent delayed label rendering when reopened.
  openSubmenus = signal<Record<string, boolean>>({});

  toggleSubmenu(label: string) {
    this.openSubmenus.update((m) => ({
      ...m,
      [label]: !m[label],
    }));
    // Ensure the sidebar renders the new state immediately, even after
    // a previous navigation, rather than waiting for another click.
    this.cdr.detectChanges();
  }

  openNavigationGroup(label: string): void {
    if (this.isSidebarCollapsed()) {
      this.isSidebarCollapsed.set(false);
      try { localStorage.setItem('kora.sidebar.collapsed', 'false'); } catch { /* Optional storage. */ }
    }
    this.toggleSubmenu(label);
  }

  isSubmenuOpen(label: string): boolean {
    return !!this.openSubmenus()[label];
  }

  // User Options Menu and Change Password state
  isUserMenuOpen = signal(false);
  isChangePasswordOpen = signal(false);
  currentPassword = '';
  newPassword = '';
  confirmPassword = '';
  errorMessage = '';
  successMessage = '';
  isSubmitting = false;

  openChangePasswordModal() {
    this.currentPassword = '';
    this.newPassword = '';
    this.confirmPassword = '';
    this.errorMessage = '';
    this.successMessage = '';
    this.isChangePasswordOpen.set(true);
  }

  submitChangePassword() {
    this.errorMessage = '';
    this.successMessage = '';

    if (!this.currentPassword || !this.newPassword || !this.confirmPassword) {
      this.errorMessage = 'All fields are required.';
      return;
    }

    if (this.newPassword !== this.confirmPassword) {
      this.errorMessage = 'New password and confirmation do not match.';
      return;
    }

    // Complexity validation
    const regex = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[\W_]).{8,}$/;
    if (!regex.test(this.newPassword)) {
      this.errorMessage =
        'Password must be at least 8 characters long, and contain at least one uppercase letter, one lowercase letter, one number, and one special character.';
      return;
    }

    this.isSubmitting = true;
    this.authService.changePassword(this.currentPassword, this.newPassword).subscribe({
      next: () => {
        this.successMessage = 'Password changed successfully!';
        this.isSubmitting = false;
        setTimeout(() => {
          this.isChangePasswordOpen.set(false);
        }, 1500);
      },
      error: (err) => {
        this.errorMessage =
          err.error?.message || 'Failed to change password. Please verify current password.';
        this.isSubmitting = false;
      },
    });
  }

  get filteredNavItems(): NavItem[] {
    const role = this.authService.currentUser()?.role;
    if (role === 'supplier') {
      return [
        { label: 'Dashboard', route: '/dashboard', icon: 'layout-dashboard' },
        { label: 'Forecasts', route: '/forecasts', icon: 'trending-up' },
        { label: 'Products', route: '/products', icon: 'dribbble' },
        { label: 'Samples', route: '/samples', icon: 'flask-conical' },
        { label: 'Purchase Orders', route: '/purchase-orders', icon: 'clipboard-list' },
      ];
    }
    const allowed = (item: {route: string; roles?: string[]}) => {
      if (item.route === '/marketing/scout') return role === 'admin';
      if (item.route.startsWith('/marketing')) return role === 'employee' || this.authService.hasPermission('marketing');
      if (role === 'accountant') {
        if (item.route === '/academy') return this.authService.hasPermission('academy');
        if (item.route.startsWith('/warehouse')) return this.authService.hasPermission('warehouseView');
        if (item.route === '/accounting/bank-reconciliation') return this.authService.hasPermission('bankReconciliation');
        if (item.route === '/accounting/reports') return this.authService.hasPermission('financialReports');
      }
      return !item.roles || (!!role && item.roles.includes(role));
    };
    return this.navItems
      .filter(allowed)
      .map(item => !item.subItems ? item : ({
        ...item,
        subItems: item.subItems.filter(allowed),
      }));
  }
}
