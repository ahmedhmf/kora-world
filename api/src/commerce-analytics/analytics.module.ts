import { Module } from '@nestjs/common';
import { WarehouseModule } from '../warehouse/warehouse.module';
import { CommerceAnalyticsService } from './analytics.service';
import { CommerceAnalyticsController } from './analytics.controller';

@Module({imports:[WarehouseModule],controllers:[CommerceAnalyticsController],providers:[CommerceAnalyticsService]})
export class CommerceAnalyticsModule {}
