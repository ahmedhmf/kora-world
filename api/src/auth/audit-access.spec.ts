import { ExecutionContext } from '@nestjs/common';
import { GUARDS_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from './auth.guard';
import { RolesGuard } from './roles.guard';
import { AccountsController } from '../accounts/accounts.controller';
import { AccountingController } from '../accounting/accounting.controller';
import { JournalController } from '../accounting/journal.controller';
import { ReportsController } from '../accounting/reports.controller';
import { InvoicesController } from '../invoices/invoices.controller';
import { PaymentsController } from '../payments/payments.controller';
import { CustomerFinancialsController } from '../delivery-notes/customer-financials.controller';
import { DeliveryNotesController } from '../delivery-notes/delivery-notes.controller';
import { SuppliersController } from '../suppliers/suppliers.controller';
import { ContactsController } from '../contacts/contacts.controller';
import { EventsController } from '../events/events.controller';
import { EventOffersController } from '../events/event-offers.controller';
import { EventOperationsController } from '../events/event-operations.controller';
import { ExperiencesController, EventExperiencesController } from '../experiences/experiences.controller';
import { ReceiptsController } from '../receipts/receipts.controller';
import { B2cRequestsController } from '../b2c-requests/b2c-requests.controller';
import { AttachmentsController } from '../attachments/attachments.controller';
import { PurchaseOrdersController } from '../purchase-orders/purchase-orders.controller';
import { PurchaseOrdersService } from '../purchase-orders/purchase-orders.service';
import type { AuthenticatedRequest } from './interfaces/authenticated-request.interface';

const scopedControllers = [
  AccountsController, AccountingController, JournalController, ReportsController,
  InvoicesController, PaymentsController, CustomerFinancialsController, DeliveryNotesController,
  SuppliersController, ContactsController, EventsController, EventOffersController,
  EventOperationsController, ExperiencesController, EventExperiencesController,
  ReceiptsController, B2cRequestsController, AttachmentsController,
];

describe('Remediation route authorization', () => {
  const guard = new RolesGuard(new Reflector());
  it.each(scopedControllers)('applies authentication and the intended supplier role rules on %p', controller => {
    expect(Reflect.getMetadata(GUARDS_METADATA, controller)).toEqual(expect.arrayContaining([AuthGuard, RolesGuard]));
    for (const name of Object.getOwnPropertyNames(controller.prototype)) {
      const handler = controller.prototype[name];
      if (!Reflect.hasMetadata(METHOD_METADATA, handler)) continue;
      const context = {
        getClass: () => controller,
        getHandler: () => handler,
        switchToHttp: () => ({ getRequest: () => ({ user: { role: 'supplier', supplierId: 7 }, method: 'GET' }) }),
      } as unknown as ExecutionContext;
      const supplierAllowed =
        (controller === AccountsController && name === 'findAll') ||
        (controller === AttachmentsController && ['downloadFile', 'servePublicFile'].includes(name));
      expect(guard.canActivate(context)).toBe(supplierAllowed);
    }
  });

  it('redacts internal pricing from supplier PO detail', async () => {
    const product = { supplierId: 7, unitPrice: 42, landingPrice: 99, onePcPrice: 120, bulkPrice: 110, pricepoint: 80 };
    const service = { findOne: async () => ({ supplierId: 7, lineItems: [{ product }] }) } as unknown as PurchaseOrdersService;
    const controller = new PurchaseOrdersController(service);
    const req = { user: { role: 'supplier', supplierId: 7 } } as AuthenticatedRequest;
    const result = await controller.findOne(req, 1);
    expect(result.lineItems[0].product).toEqual({ supplierId: 7, unitPrice: 42 });
  });
});
