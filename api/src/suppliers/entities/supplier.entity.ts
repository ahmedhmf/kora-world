import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  OneToMany,
} from 'typeorm';
import { Product } from 'src/products/entities/product.entity';
import { SupplierContact } from './supplier-contact.entity';
import { PurchaseOrder } from 'src/purchase-orders/entities/purchase-order.entity';
import { SupplierStatus } from './supplier-status.enum';
@Entity('suppliers')
export class Supplier {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 100 })
  name: string;

  @Column({ length: 100, nullable: true })
  country: string;

  @OneToMany(() => SupplierContact, (contact) => contact.supplier, {
    cascade: true,
    orphanedRowAction: 'delete',
  })
  contacts: SupplierContact[];

  @Column({ name: 'payment_terms', length: 100, nullable: true })
  paymentTerms: string;

  @Column({ name: 'lead_time_days', nullable: true })
  leadTimeDays: number; // Legacy fallback until all suppliers configure tiers

  @Column({ name: 'lead_time_tiers', type: 'jsonb', default: () => "'[]'::jsonb" })
  leadTimeTiers: { minQuantity: number; maxQuantity: number | null; leadTimeDays: number }[];

  @Column({ length: 10, nullable: true })
  currency: string;

  @Column({ type: 'text', nullable: true })
  notes: string;

  @Column({
    name: 'relationship_status',
    type: 'varchar',
    length: 30,
    default: SupplierStatus.TRIAL,
  })
  relationshipStatus: SupplierStatus;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @OneToMany(() => Product, (product) => product.supplier)
  products: Product[];

  @OneToMany(() => PurchaseOrder, (po) => po.supplier)
  purchaseOrders: PurchaseOrder[];
}
