export const permissionDefinitions = [
  {
    "key": "invoices",
    "label": "Create and edit invoices"
  },
  {
    "key": "invoiceAutoApproval",
    "label": "Automatically approve invoices"
  },
  {
    "key": "payments",
    "label": "Manage payments"
  },
  {
    "key": "chartOfAccounts",
    "label": "Manage chart of accounts"
  },
  {
    "key": "approveOtherJournals",
    "label": "Approve other users' journals"
  },
  {
    "key": "approveOwnJournals",
    "label": "Approve own manual journals"
  },
  {
    "key": "reverseJournals",
    "label": "Reverse journal entries"
  },
  {
    "key": "deleteJournals",
    "label": "Delete drafts and archive reversed journals"
  },
  {
    "key": "financialReports",
    "label": "View financial reports"
  },
  {
    "key": "bankReconciliation",
    "label": "Bank reconciliation"
  },
  {
    "key": "customerAccounts",
    "label": "Manage customer accounts"
  },
  {
    "key": "pricingAgreements",
    "label": "Manage pricing agreements"
  },
  {
    "key": "weeklySales",
    "label": "Approve weekly sales reports"
  },
  {
    "key": "customerPayments",
    "label": "Record and allocate customer payments"
  },
  {
    "key": "customerStatements",
    "label": "Generate customer statements"
  },
  {
    "key": "deliveryNotes",
    "label": "Manage delivery notes"
  },
  {
    "key": "products",
    "label": "Manage products"
  },
  {
    "key": "suppliers",
    "label": "Manage suppliers"
  },
  {
    "key": "purchaseOrders",
    "label": "Manage purchase orders"
  },
  {
    "key": "warehouseView",
    "label": "View warehouse inventory"
  },
  {
    "key": "warehouseModify",
    "label": "Modify warehouse inventory"
  },
  {
    "key": "events",
    "label": "Manage events"
  },
  {
    "key": "academy",
    "label": "Access KORA Academy"
  },
  {
    "key": "marketing",
    "label": "Manage marketing influencers"
  },
  {
    "key": "users",
    "label": "Manage users"
  },
  {
    "key": "permissions",
    "label": "Manage permissions"
  },
  {
    "key": "systemSettings",
    "label": "Manage system settings"
  }
] as const;
export type Permission = typeof permissionDefinitions[number]['key'];
export type PermissionOverrides = Partial<Record<Permission, boolean>>;
export const restrictedPermissions: readonly Permission[] = ['users', 'permissions', 'systemSettings'];
export const accountantDefaults = Object.fromEntries(permissionDefinitions.map(({key}) => [key, key !== 'marketing' && !restrictedPermissions.includes(key)])) as Record<Permission, boolean>;

export function hasPermission(user: { role: string; permissions?: PermissionOverrides | null }, key: Permission): boolean {
  if (user.role === 'admin') return true;
  if (user.role !== 'accountant' || restrictedPermissions.includes(key)) return false;
  return user.permissions?.[key] ?? accountantDefaults[key];
}
