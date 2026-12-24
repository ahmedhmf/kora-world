import {CartRecoveryService} from './cart-recovery';
import {CartRecoveryController,CartRecoveryMetricsController} from './cart-recovery.controller';
import { Module } from '@nestjs/common';
import { CommerceListingsModule } from '../commerce-listings/commerce-listings.module';
import { WarehouseModule } from '../warehouse/warehouse.module';
import { StorefrontController } from './storefront.controller';
import { CommerceOrdersModule } from '../commerce-orders/commerce-orders.module';
import { GuestCheckoutController } from './guest-checkout.controller';
import { GuestCheckoutService } from './guest-checkout.service';
import { TurnstileVerifier } from './turnstile-verifier';
import { ShippingNotification } from './shipping-notification';
import { OrderConfirmationEmail } from './order-confirmation-email';
import { StorefrontService } from './storefront.service';

@Module({imports:[CommerceListingsModule,WarehouseModule,CommerceOrdersModule],controllers:[StorefrontController,GuestCheckoutController,CartRecoveryController,CartRecoveryMetricsController],providers:[StorefrontService,GuestCheckoutService,TurnstileVerifier,OrderConfirmationEmail,ShippingNotification,CartRecoveryService]})
export class StorefrontModule {}
