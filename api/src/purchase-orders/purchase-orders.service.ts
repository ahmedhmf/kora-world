import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Inject,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, FindOptionsWhere } from 'typeorm';
import { PurchaseOrder, POStatus } from './entities/purchase-order.entity';
import { PurchaseOrderLineItem } from './entities/purchase-order-line-item.entity';
import { CreatePurchaseOrderDto } from './dto/create-purchase-order.dto';
import { UpdatePurchaseOrderDto } from './dto/update-purchase-order.dto';
import { SuppliersService } from '../suppliers/suppliers.service';
import { ProductsService } from '../products/products.service';
import { AccountsService } from '../accounts/accounts.service';

@Injectable()
export class PurchaseOrdersService {
  constructor(
    @InjectRepository(PurchaseOrder)
    private readonly poRepo: Repository<PurchaseOrder>,
    @InjectRepository(PurchaseOrderLineItem)
    private readonly lineItemRepo: Repository<PurchaseOrderLineItem>,
    private readonly suppliersService: SuppliersService,
    private readonly productsService: ProductsService,
    @Inject(forwardRef(() => AccountsService))
    private readonly accountsService: AccountsService,
  ) {}

  async findAll(supplierId?: number): Promise<PurchaseOrder[]> {
    const where: FindOptionsWhere<PurchaseOrder> = {};
    if (supplierId) {
      where.supplierId = supplierId;
    }
    return this.poRepo.find({
      where,
      relations: { supplier: true },
      order: { orderDate: 'DESC', createdAt: 'DESC' },
    });
  }

  async findOne(id: number): Promise<PurchaseOrder> {
    const po = await this.poRepo.findOne({
      where: { id },
      relations: {
        supplier: {
          contacts: true,
        },
        lineItems: {
          product: true,
        },
      },
    });
    if (!po) throw new NotFoundException(`Purchase Order #${id} not found`);
    return po;
  }

  async create(dto: CreatePurchaseOrderDto): Promise<PurchaseOrder> {
    if (dto.status === POStatus.RECEIVED) throw new BadRequestException('Use Goods Receipts to receive purchase orders');
    // 1. Validate Supplier exists
    const supplier = await this.suppliersService.findOne(dto.supplierId);

    // 2. Generate unique poNumber
    let poNumber = '';
    let exists = true;
    while (exists) {
      const todayStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const randomSuffix = Math.floor(1000 + Math.random() * 9000);
      poNumber = `PO-${todayStr}-${randomSuffix}`;
      const existing = await this.poRepo.findOneBy({ poNumber });
      if (!existing) {
        exists = false;
      }
    }

    // 3. Resolve and snapshot line items
    let itemsSubtotal = 0;
    const lineItemsData: PurchaseOrderLineItem[] = [];

    for (const item of dto.lineItems) {
      const product = await this.productsService.findOne(item.productId);

      // Ensure product belongs to supplier
      if (product.supplierId !== dto.supplierId) {
        throw new BadRequestException(
          `Product #${product.id} (${product.name}) does not belong to Supplier #${dto.supplierId} (${supplier.name})`,
        );
      }

      const lineTotal = Number(product.unitPrice) * item.quantity;
      itemsSubtotal += lineTotal;

      const lineItem = this.lineItemRepo.create({
        productId: product.id,
        articleNumber: product.articleNumber,
        description: product.name,
        quantity: item.quantity,
        unitPrice: product.unitPrice,
        lineTotal: lineTotal,
      });

      lineItemsData.push(lineItem);
    }

    // Shipping is entered manually per purchase order.
    const shippingCost = dto.shippingCost ?? 0;
    const totalValue = itemsSubtotal + shippingCost;
    const totalQuantity = dto.lineItems.reduce((sum, item) => sum + item.quantity, 0);
    const tiers = supplier.leadTimeTiers ?? [];
    const matchingTier = tiers.find(t => totalQuantity >= t.minQuantity && (t.maxQuantity == null || totalQuantity <= t.maxQuantity));
    const productionLeadTimeDays = matchingTier?.leadTimeDays ?? supplier.leadTimeDays ?? null;

    // 4. Calculate expectedDelivery based on leadTimeDays if not provided
    let expectedDelivery: Date | null = null;
    if (dto.expectedDelivery) {
      expectedDelivery = new Date(dto.expectedDelivery);
    } else if (productionLeadTimeDays) {
      const orderDate = new Date(dto.orderDate);
      expectedDelivery = new Date(
        orderDate.getTime() + productionLeadTimeDays * 24 * 60 * 60 * 1000,
      );
    }

    // 5. Create and Save Purchase Order
    const po = this.poRepo.create({
      poNumber,
      supplierId: dto.supplierId,
      orderDate: new Date(dto.orderDate),
      expectedDelivery,
      status: dto.status || POStatus.DRAFT,
      notes: dto.notes,
      shippingCost,
      productionLeadTimeDays,
      totalValue,
      currency: supplier.currency || 'USD',
      lineItems: lineItemsData,
      carrier: dto.carrier,
      trackingNumber: dto.trackingNumber,
    });

    return this.poRepo.save(po);
  }

  async update(
    id: number,
    dto: UpdatePurchaseOrderDto,
  ): Promise<PurchaseOrder> {
    const po = await this.findOne(id);

    // If updating supplier or line items, we restrict this in update (business rule)
    // To update line items, users should cancel and make a new PO, or we only update basic properties
    if (dto.supplierId && dto.supplierId !== po.supplierId) {
      throw new BadRequestException(
        'Cannot change supplier of an existing Purchase Order',
      );
    }

    if (dto.lineItems) {
      // For simplicity, we only allow modifying status/dates/notes.
      // Re-calculating nested line items on update requires deleting old line items, but for now we block it.
      throw new BadRequestException(
        'Line items cannot be modified after creation. Please recreate the order if changes are needed.',
      );
    }

    if (dto.status && dto.status !== po.status) {
      if (dto.status === POStatus.RECEIVED) throw new BadRequestException('Use Goods Receipts to receive purchase orders');
      const [receipt] = await this.poRepo.query('SELECT id FROM warehouse_goods_receipts WHERE po_id = $1 LIMIT 1', [id]);
      if (receipt || po.status === POStatus.RECEIVED) throw new BadRequestException('Cannot change status of a received order or an order with goods receipts');
      po.status = dto.status;
    }
    if (dto.expectedDelivery !== undefined)
      po.expectedDelivery = dto.expectedDelivery
        ? new Date(dto.expectedDelivery)
        : null;
    if (dto.notes !== undefined) po.notes = dto.notes;
    if (dto.shippingCost !== undefined) {
      if (po.status !== POStatus.DRAFT) {
        throw new BadRequestException('Shipping cost can only be changed on draft purchase orders');
      }
      const subtotal = po.lineItems.reduce((sum, item) => sum + Number(item.lineTotal), 0);
      po.shippingCost = dto.shippingCost;
      po.totalValue = Math.round((subtotal + dto.shippingCost) * 100) / 100;
    }
    if (dto.carrier !== undefined) po.carrier = dto.carrier;
    if (dto.trackingNumber !== undefined)
      po.trackingNumber = dto.trackingNumber;

    return this.poRepo.save(po);
  }

  async remove(id: number): Promise<void> {
    const po = await this.findOne(id);
    const [receipt] = await this.poRepo.query('SELECT id FROM warehouse_goods_receipts WHERE po_id = $1 LIMIT 1', [id]);
    if (receipt) throw new BadRequestException('Cannot delete an order with goods receipts');
    
    // Parse notes to check if it was auto-generated from a B2B Client Forecast
    // Notes format: "Auto-generated from B2B Client Forecast (Year: 2027) for Account: Acme Corp"
    if (po.notes && po.notes.includes('Auto-generated from B2B Client Forecast')) {
      try {
        const yearMatch = po.notes.match(/Year:\s*(\d+)/);
        const accountMatch = po.notes.match(/Account:\s*(.+)$/);
        
        if (yearMatch && accountMatch) {
          const year = parseInt(yearMatch[1], 10);
          const companyName = accountMatch[1].trim();
          
          const itemsToRollback = po.lineItems.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
          }));
          
          await this.accountsService.rollbackForecastQuantities(companyName, year, itemsToRollback);
        }
      } catch (err) {
        console.error('Failed to rollback forecast quantities during PO deletion:', err);
      }
    }

    await this.poRepo.remove(po);
  }
}
