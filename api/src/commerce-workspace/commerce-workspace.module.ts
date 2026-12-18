import { Module } from '@nestjs/common';
import { WarehouseModule } from '../warehouse/warehouse.module';
import { CommerceListingsModule } from '../commerce-listings/commerce-listings.module';
import { CommerceWorkspaceController } from './commerce-workspace.controller';
import { CommerceWorkspaceService } from './commerce-workspace.service';

@Module({ imports: [WarehouseModule, CommerceListingsModule], controllers: [CommerceWorkspaceController], providers: [CommerceWorkspaceService] })
export class CommerceWorkspaceModule {}
