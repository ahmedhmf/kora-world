import {SupportModule} from './commerce-support/support.module';
import {CustomerModule} from './commerce-customers/customer.module';
import {CommerceAnalyticsModule} from './commerce-analytics/analytics.module';
import {ReturnsModule} from './commerce-returns/returns.module';
import { MarketingModule } from './marketing/marketing.module';
import { Influencer, InfluencerProfile } from './marketing/influencer.entity';
import { Module } from '@nestjs/common';
import { koraMigrationPaths } from './migration-selection';
import { DashboardModule } from './dashboard/dashboard.module';
import { AcademyModule } from './academy/academy.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import {HealthController} from './production-readiness/health.controller';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { Supplier } from './suppliers/entities/supplier.entity';
import { SupplierContact } from './suppliers/entities/supplier-contact.entity';
import { Product } from './products/entities/product.entity';
import { PurchaseOrder } from './purchase-orders/entities/purchase-order.entity';
import { PurchaseOrderLineItem } from './purchase-orders/entities/purchase-order-line-item.entity';
import { Sample } from './samples/entities/sample.entity';
import { User } from './users/entities/user.entity';
import { Event } from './events/entities/event.entity';
import { EventOffer } from './events/entities/event-offer.entity';
import { EventOfferFile } from './events/entities/event-offer-file.entity';
import { EventDocument } from './events/entities/event-document.entity';
import { EventReport } from './events/entities/event-report.entity';
import { Account } from './accounts/entities/account.entity';
import { Receipt } from './receipts/entities/receipt.entity';
import { ReceiptLineItem } from './receipts/entities/receipt-line-item.entity';
import { Contact } from './contacts/entities/contact.entity';
import { B2cRequest } from './b2c-requests/entities/b2c-request.entity.js';
import { SuppliersModule } from './suppliers/suppliers.module';
import { ProductsModule } from './products/products.module';
import { CommercePricingModule } from './commerce-pricing/commerce-pricing.module';
import { CommerceMediaModule } from './commerce-media/commerce-media.module';
import { CommerceListingsModule } from './commerce-listings/commerce-listings.module';
import { BundlesModule } from './commerce-bundles/bundles.module';
import { CommerceGroupsModule } from './commerce-groups/commerce-groups.module';
import { SamplesModule } from './samples/samples.module';
import { PurchaseOrdersModule } from './purchase-orders/purchase-orders.module';
import { UsersModule } from './users/users.module';
import { AuthModule } from './auth/auth.module';
import { AttachmentsModule } from './attachments/attachments.module';
import { EventsModule } from './events/events.module';
import { AccountsModule } from './accounts/accounts.module';
import { ReceiptsModule } from './receipts/receipts.module';
import { ContactsModule } from './contacts/contacts.module';
import { B2cRequestsModule } from './b2c-requests/b2c-requests.module.js';

// Accounting, Invoices, Payments Imports
import { AccountingAccount } from './accounting/entities/accounting-account.entity';
import { ExchangeRate } from './accounting/entities/exchange-rate.entity';
import { JournalEntry } from './accounting/entities/journal-entry.entity';
import { JournalLine } from './accounting/entities/journal-line.entity';
import { Invoice } from './invoices/entities/invoice.entity';
import { InvoiceLine } from './invoices/entities/invoice-line.entity';
import { Payment } from './payments/entities/payment.entity';

import { AccountingModule } from './accounting/accounting.module';
import { InvoicesModule } from './invoices/invoices.module';
import { PaymentsModule } from './payments/payments.module';
import {
  KoraExperience,
  EventKoraExperience,
  EventKoraChecklist,
} from './experiences/experience.entity';
import { ExperiencesModule } from './experiences/experiences.module';
import { DeliveryNote } from './delivery-notes/delivery-note.entity';
import { CustomerPricingRule } from './delivery-notes/customer-pricing-rule.entity';
import { CustomerStatement } from './delivery-notes/customer-statement.entity';
import { SalesSettlement } from './delivery-notes/sales-settlement.entity';
import { CustomerPayment } from './delivery-notes/customer-payment.entity';
import { PaymentAllocation } from './delivery-notes/payment-allocation.entity';
import { InventoryAdjustment } from './delivery-notes/inventory-adjustment.entity';
import { WeeklySalesReport } from './delivery-notes/weekly-sales-report.entity';
import { DeliveryNotesModule } from './delivery-notes/delivery-notes.module';
import { WarehouseModule } from './warehouse/warehouse.module';
import { StorefrontModule } from './storefront/storefront.module';
import { CommerceWorkspaceModule } from './commerce-workspace/commerce-workspace.module';
import { CommerceOrdersModule } from './commerce-orders/commerce-orders.module';
import { DropdownOption } from './dropdown-options/entities/dropdown-option.entity';
import { DropdownOptionsModule } from './dropdown-options/dropdown-options.module';

@Module({
  imports: [
 ConfigModule.forRoot({ isGlobal: true, envFilePath: ['../.env', '.env'] }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('DATABASE_HOST') || 'localhost',
        port: Number(config.get<string>('DATABASE_PORT') || '5432'),
        username: config.get<string>('DATABASE_USER') || config.getOrThrow<string>('DB_USER'),
        password: config.get<string>('DATABASE_PASSWORD') || config.getOrThrow<string>('DB_PASSWORD'),
        database: config.get<string>('DATABASE_NAME') || config.getOrThrow<string>('DB_NAME'),
        entities: [
          Supplier,
          SupplierContact,
          Product,
          PurchaseOrder,
          PurchaseOrderLineItem,
          Sample,
          User,
          Event,
          EventOffer,
          EventOfferFile,
          EventDocument,
          EventReport,
          KoraExperience,
          EventKoraExperience,
          EventKoraChecklist,
          Account,
          Receipt,
          ReceiptLineItem,
          Contact,
          Influencer,
          InfluencerProfile,
          B2cRequest,
          AccountingAccount,
          ExchangeRate,
          JournalEntry,
          JournalLine,
          Invoice,
          InvoiceLine,
          Payment,
          DropdownOption,
          DeliveryNote,
          WeeklySalesReport,
          InventoryAdjustment,
          CustomerPricingRule,
          SalesSettlement,
          CustomerPayment,
          PaymentAllocation,
          CustomerStatement,
        ],
        migrations: koraMigrationPaths(__dirname + '/migrations', config.get<string>('DATABASE_NAME') || config.getOrThrow<string>('DB_NAME')),
        migrationsRun: true,
        synchronize: false,
        logging: config.get('NODE_ENV') === 'development',
      }),
      inject: [ConfigService],
    }),
    AcademyModule,
    DashboardModule,
    SuppliersModule,
    ProductsModule,
    CommercePricingModule,
    CommerceGroupsModule,
    CommerceListingsModule,
    BundlesModule,
    CommerceMediaModule,
    SamplesModule,
    PurchaseOrdersModule,
    UsersModule,
    AuthModule,
    AttachmentsModule,
    EventsModule,
    ExperiencesModule,
    AccountsModule,
    ReceiptsModule,
    ContactsModule,
    MarketingModule,
    B2cRequestsModule,
    AccountingModule,
    InvoicesModule,
    PaymentsModule,
    DropdownOptionsModule,
    DeliveryNotesModule,
    WarehouseModule,
    CommerceOrdersModule,
    CommerceWorkspaceModule,
    StorefrontModule,
    ReturnsModule,
    CustomerModule,
    SupportModule,
    CommerceAnalyticsModule,
    ThrottlerModule.forRoot([
      {
        ttl: 60000,
        limit: 120,
      },
    ]),
  ],
  controllers: [AppController,HealthController],
  providers: [
    AppService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}

