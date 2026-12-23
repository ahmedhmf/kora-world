import type { Permission } from './permissions';

export function permissionForRequest(controller: string, handler: string, method: string): Permission | undefined {
  const write = !['GET', 'HEAD', 'OPTIONS'].includes(method);
  switch (controller) {
    case 'InvoicesController': return write ? 'invoices' : undefined;
    case 'PaymentsController': return handler === 'reverseSupplierEgpPilot' ? 'reverseJournals' : 'payments';
    case 'AccountingController':
      if (handler === 'createAccount' || handler === 'updateAccount' || handler === 'createExchangeRate') return 'chartOfAccounts';
      return handler.startsWith('find') && handler.includes('Journal') ? 'financialReports' : undefined;
    case 'ManualJournalsController':
      if (handler === 'approve') return undefined; // service checks ownership
      if (handler === 'reverse') return 'reverseJournals';
      if (handler === 'remove') return 'deleteJournals';
      return write ? 'approveOwnJournals' : 'financialReports';
    case 'JournalController': return write ? 'payments' : 'financialReports';
    case 'SimpleAccountingController': return 'approveOwnJournals';
    case 'ReportsController': case 'Phase2JReportController': case 'InvoicePaymentReconciliationController': case 'Phase2MReadinessController': return 'financialReports';
    case 'Phase2LBankController': return 'bankReconciliation';
    case 'FounderAccountsController': return write ? 'approveOtherJournals' : 'financialReports';
    case 'AccountsController': return write ? 'customerAccounts' : undefined;
    case 'CustomerFinancialsController':
      if (/Pricing/i.test(handler)) return 'pricingAgreements';
      if (/Payment|allocate/i.test(handler)) return 'customerPayments';
      if (/Statement/i.test(handler)) return 'customerStatements';
      return 'financialReports';
    case 'DeliveryNotesController':
      if (/Sales/i.test(handler)) return write ? 'weeklySales' : undefined;
      if (/adjust|returnStock|listReturns/i.test(handler)) return write ? 'warehouseModify' : 'warehouseView';
      return write ? 'deliveryNotes' : undefined;
    case 'ProductsController': return write ? 'products' : undefined;
    case 'SuppliersController': return write ? 'suppliers' : undefined;
    case 'PurchaseOrdersController': return write ? 'purchaseOrders' : undefined;
    case 'CommerceReservationsController': case 'WarehouseController': case 'EquipmentController': case 'GoodsReceiptsController': return write ? 'warehouseModify' : 'warehouseView';
    case 'EventsController': case 'EventOffersController': case 'EventOperationsController': case 'ExperiencesController': case 'EventExperiencesController': return write ? 'events' : undefined;
    case 'EventReservationsController': return write ? 'warehouseModify' : 'warehouseView';
    case 'AcademyController': case 'AcademyLearningController': return 'academy';
    case 'AcademyAdminController': return 'systemSettings';
    case 'CommandCenterController': case 'AffiliateController': case 'CampaignController': case 'QualificationController': case 'InfluencersController': return 'marketing';
    case 'UsersController': return 'users';
    case 'DropdownOptionsController': return write ? 'systemSettings' : undefined;
    default: return undefined;
  }
}
