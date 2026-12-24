import {ShippingOperationsController} from '../commerce-shipping/shipping-operations.controller';
import {ShippingOperationsService} from '../commerce-shipping/shipping-operations.service';
import {PromotionsController,PromotionsService} from '../commerce-promotions/promotions.controller';
import { Module } from '@nestjs/common';
import { WarehouseModule } from '../warehouse/warehouse.module';
import { CommerceOrdersController, CommercePaymentWebhooksController } from './commerce-orders.controller';
import { CommerceOrdersService } from './commerce-orders.service';

@Module({imports:[WarehouseModule],controllers:[CommerceOrdersController,CommercePaymentWebhooksController,PromotionsController,ShippingOperationsController],providers:[CommerceOrdersService,PromotionsService,ShippingOperationsService],exports:[CommerceOrdersService]})
export class CommerceOrdersModule {}
