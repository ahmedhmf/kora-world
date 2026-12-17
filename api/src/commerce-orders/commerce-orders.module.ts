import { Module } from '@nestjs/common';
import { WarehouseModule } from '../warehouse/warehouse.module';
import { CommerceOrdersController } from './commerce-orders.controller';
import { CommerceOrdersService } from './commerce-orders.service';

@Module({imports:[WarehouseModule],controllers:[CommerceOrdersController],providers:[CommerceOrdersService],exports:[CommerceOrdersService]})
export class CommerceOrdersModule {}
