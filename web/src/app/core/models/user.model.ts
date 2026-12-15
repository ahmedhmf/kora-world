export interface User {
  id: number;
  email: string;
  name: string;
  role: string;
  autoApproveInvoices?: boolean;
  supplierId?: number;
  createdAt?: string;
  updatedAt?: string;
  password?: string;
}

export interface CreateUserDto {
  email: string;
  name: string;
  role: string;
  autoApproveInvoices?: boolean;
  supplierId?: number;
  password?: string;
}
