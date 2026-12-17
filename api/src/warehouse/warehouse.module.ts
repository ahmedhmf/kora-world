import { Module } from '@nestjs/common';
import { WarehouseController } from './warehouse.controller';
import { WarehouseService } from './warehouse.service';
import { CommerceReservationsController } from './commerce-reservations.controller';
import { CommerceReservationsService } from './commerce-reservations.service';

import { GoodsReceiptsController } from './goods-receipts.controller';
import { GoodsReceiptsService } from './goods-receipts.service';

import { EquipmentService } from './equipment.service';
import { EquipmentController } from './equipment.controller';

@Module({
  controllers: [WarehouseController, CommerceReservationsController, GoodsReceiptsController, EquipmentController],
  providers: [WarehouseService, CommerceReservationsService, GoodsReceiptsService, EquipmentService],
  exports: [WarehouseService, CommerceReservationsService],
})
export class WarehouseModule {}
