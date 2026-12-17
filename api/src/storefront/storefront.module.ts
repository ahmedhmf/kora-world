import { Module } from '@nestjs/common';
import { CommerceListingsModule } from '../commerce-listings/commerce-listings.module';
import { WarehouseModule } from '../warehouse/warehouse.module';
import { StorefrontController } from './storefront.controller';
import { StorefrontService } from './storefront.service';

@Module({imports:[CommerceListingsModule,WarehouseModule],controllers:[StorefrontController],providers:[StorefrontService]})
export class StorefrontModule {}
