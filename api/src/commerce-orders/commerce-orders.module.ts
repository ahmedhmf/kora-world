import {PromotionsController,PromotionsService} from '../commerce-promotions/promotions.controller';
import { Module } from '@nestjs/common';
import { WarehouseModule } from '../warehouse/warehouse.module';
import { CommerceOrdersController, CommercePaymentWebhooksController } from './commerce-orders.controller';
import { CommerceOrdersService } from './commerce-orders.service';

@Module({imports:[WarehouseModule],controllers:[CommerceOrdersController,CommercePaymentWebhooksController,PromotionsController],providers:[CommerceOrdersService,PromotionsService],exports:[CommerceOrdersService]})
export class CommerceOrdersModule {}
