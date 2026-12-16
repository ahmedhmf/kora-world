import { User } from './user.model';

export type AccountStatus = 'under_discussion' | 'active' | 'inactive' | 'suspended';
export type CustomerType = 'Retailer' | 'Distributor' | 'Sports Club' | 'School / Academy' | 'Corporate' | 'Other';

export interface AccountContact {
  name: string;
  email?: string;
  phone?: string;
  jobTitle?: string;
  isPrimary: boolean;
}

export interface AccountAddress {
  type: 'head_office' | 'shop' | 'warehouse' | 'other';
  label?: string;
  street?: string;
  city?: string;
  zip?: string;
  country?: string;
  isPrimary: boolean;
}

export interface B2BAccount {
  id: number;
  companyName: string;
  accountNumber: string;
  status: AccountStatus;
  customerType: CustomerType;
  website?: string;
  contacts?: AccountContact[];
  addresses?: AccountAddress[];
  primaryContactName: string;
  primaryContactEmail?: string;
  primaryContactPhone?: string;
  billingStreet?: string;
  billingCity?: string;
  billingZip?: string;
  billingCountry?: string;
  shippingStreet?: string;
  shippingCity?: string;
  shippingZip?: string;
  shippingCountry?: string;
  defaultCurrency: string;
  paymentModel?: string | null;
  consignmentPricingMethod?: 'fixed' | 'percentage' | null;
  consignmentSharePercent?: number | null;
  settlementDueDay?: number | null;
  upfrontPercent?: number | null;
  balanceDue?: string | null;
  paymentTerms: string;
  creditLimit: number;
  vatNumber?: string;
  assignedSalesRepId?: number;
  assignedSalesRep?: User;
  remarks?: string;
  createdAt?: string;
  updatedAt?: string;
  forecasts?: Array<{
    id: string;
    year: number;
    status: 'draft' | 'po_created';
    items: Array<{
      productId: number;
      quantity: number;
      orderedQuantity?: number;
    }>;
  }>;
}

export interface CreateAccountDto {
  companyName: string;
  status?: AccountStatus;
  customerType: CustomerType;
  website?: string;
  contacts?: AccountContact[];
  addresses?: AccountAddress[];
  primaryContactName: string;
  primaryContactEmail?: string;
  primaryContactPhone?: string;
  billingStreet?: string;
  billingCity?: string;
  billingZip?: string;
  billingCountry?: string;
  shippingStreet?: string;
  shippingCity?: string;
  shippingZip?: string;
  shippingCountry?: string;
  defaultCurrency?: string;
  paymentModel?: string | null;
  consignmentPricingMethod?: 'fixed' | 'percentage' | null;
  consignmentSharePercent?: number | null;
  settlementDueDay?: number | null;
  upfrontPercent?: number | null;
  balanceDue?: string | null;
  paymentTerms?: string;
  creditLimit?: number;
  vatNumber?: string;
  assignedSalesRepId?: number;
  remarks?: string;
}
