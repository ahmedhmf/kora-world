export interface WarehouseSite { id: number; code: string; name: string; address: string | null; is_active: boolean; }
export interface WarehouseLocation { id: number; warehouse_id: number; code: string; name: string; is_active: boolean; }
export interface WarehouseStock { locationId: number; locationCode: string; productId: number; articleNumber: string; productName: string; quantity: number; }
export interface WarehouseMovement { id: string; locationId: number; productId: number; quantityChange: number; type: string; reference: string | null; notes: string | null; performedById: number | null; createdAt: string; }
export type WarehouseAction = 'receipts' | 'issues' | 'returns' | 'adjustments' | 'transfers';
export interface WarehouseStockInput { locationId: number; productId: number; quantity: number; reference?: string; notes?: string; }
export interface WarehouseTransferInput { fromLocationId: number; toLocationId: number; productId: number; quantity: number; notes?: string; }

export interface StockAvailabilityQuantities {
  physical: number;
  excluded: number;
  eventProtected: number;
  available: number;
  eventShortfall: number;
}
export interface WarehouseAvailability extends StockAvailabilityQuantities {
  warehouseId: number;
  warehouseCode: string;
  warehouseName: string;
  isActive: boolean;
}
export interface ProductAvailability {
  productId: number;
  isActive: boolean;
  asOf: string;
  totals: StockAvailabilityQuantities;
  warehouses: WarehouseAvailability[];
  allocation: ChannelAllocation;
  reservation: { temporary:number; confirmed:number; held:number; onlineAvailable:number };
}

export type ChannelAllocationQuantities = {online:number; b2b:number; retail:number; buffer:number};
export interface ChannelAllocation extends ChannelAllocationQuantities {
  revision:number;
  updatedAt:string|null;
  updatedById:number|null;
  allocated:number;
  unallocated:number;
  shortfall:number;
}
export interface ChannelAllocationInput extends ChannelAllocationQuantities { expectedRevision:number; }
