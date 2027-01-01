import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { AccountsService } from './accounts.service';
import { Account } from './entities/account.entity';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';

import { ProductsService } from '../products/products.service';
import { PurchaseOrdersService } from '../purchase-orders/purchase-orders.service';

describe('AccountsService', () => {
  let service: AccountsService;

  const mockAccountRepo = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    remove: jest.fn(),
  };

  const mockProductsService = {
    findAll: jest.fn(),
    findOne: jest.fn(),
  };

  const mockPurchaseOrdersService = {
    create: jest.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AccountsService,
        {
          provide: getRepositoryToken(Account),
          useValue: mockAccountRepo,
        },
        {
          provide: ProductsService,
          useValue: mockProductsService,
        },
        {
          provide: PurchaseOrdersService,
          useValue: mockPurchaseOrdersService,
        },
      ],
    }).compile();

    service = module.get<AccountsService>(AccountsService);
    jest.clearAllMocks();
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  // ─── findAll ────────────────────────────────────────────────────────────────

  describe('findAll', () => {
    it('should return an array of accounts ordered by companyName', async () => {
      const mockAccounts = [
        { id: 1, companyName: 'Acme Corp' },
        { id: 2, companyName: 'Beta Ltd' },
      ] as Account[];

      mockAccountRepo.find.mockResolvedValue(mockAccounts);

      const result = await service.findAll();

      expect(result).toEqual(mockAccounts);
      expect(mockAccountRepo.find).toHaveBeenCalledWith({
        relations: { assignedSalesRep: true },
        order: { companyName: 'ASC' },
      });
    });
  });

  it('returns only projected forecasts for the requesting supplier', async () => {
    mockProductsService.findAll.mockResolvedValue([{ id: 1 }]);
    mockAccountRepo.find.mockResolvedValue([
      { id: 1, companyName: 'Customer', accountNumber: 'A1', primaryContactEmail: 'private@example.test',
        forecasts: [{ id: 'f1', year: 2027, status: 'draft', items: [{ productId: 1, quantity: 5, orderedQuantity: 2, privateValue: 3 }, { productId: 2, quantity: 9 }] }] },
      { id: 2, companyName: 'Other', forecasts: [{ id: 'f2', year: 2027, items: [{ productId: 2, quantity: 9 }] }] },
    ]);
    expect(await service.findSupplierForecasts(7)).toEqual([
      { id: 1, companyName: 'Customer', accountNumber: 'A1', forecasts: [{ id: 'f1', year: 2027, status: 'draft', items: [{ productId: 1, quantity: 5, orderedQuantity: 2 }] }] },
    ]);
    expect(mockProductsService.findAll).toHaveBeenCalledWith(7);
  });

  // ─── findOne ────────────────────────────────────────────────────────────────

  describe('findOne', () => {
    it('should return the account when found', async () => {
      const mockAccount = { id: 1, companyName: 'Acme Corp' } as Account;
      mockAccountRepo.findOne.mockResolvedValue(mockAccount);

      const result = await service.findOne(1);

      expect(result).toEqual(mockAccount);
      expect(mockAccountRepo.findOne).toHaveBeenCalledWith({
        where: { id: 1 },
        relations: { assignedSalesRep: true },
      });
    });

    it('should throw NotFoundException when account is not found', async () => {
      mockAccountRepo.findOne.mockResolvedValue(null);

      await expect(service.findOne(99)).rejects.toThrow(NotFoundException);
    });
  });

  // ─── generateNextAccountNumber ───────────────────────────────────────────────

  describe('generateNextAccountNumber', () => {
    it('should return ACC-0001 when no accounts exist', async () => {
      mockAccountRepo.findOne.mockResolvedValue(null);

      const result = await service.generateNextAccountNumber();

      expect(result).toBe('ACC-0001');
    });

    it('should increment the counter based on the last account number', async () => {
      mockAccountRepo.findOne.mockResolvedValue({
        id: 5,
        accountNumber: 'ACC-0005',
      } as Account);

      const result = await service.generateNextAccountNumber();

      expect(result).toBe('ACC-0006');
    });

    it('should return ACC-0001 when last account has no parsable account number', async () => {
      mockAccountRepo.findOne.mockResolvedValue({
        id: 1,
        accountNumber: null,
      } as Account);

      const result = await service.generateNextAccountNumber();

      expect(result).toBe('ACC-0001');
    });

    it('should return ACC-0001 when last accountNumber has unexpected format', async () => {
      mockAccountRepo.findOne.mockResolvedValue({
        id: 1,
        accountNumber: 'INVALID',
      } as Account);

      const result = await service.generateNextAccountNumber();

      expect(result).toBe('ACC-0001');
    });
  });

  // ─── create ─────────────────────────────────────────────────────────────────

  describe('create', () => {
    it('should assign an account number and save the new account', async () => {
      mockAccountRepo.findOne.mockResolvedValue(null); // no existing accounts
      const dto: CreateAccountDto = { companyName: 'New Corp', primaryContactName: 'Jane Smith' } as CreateAccountDto;
      const created = { id: 1, companyName: 'New Corp', accountNumber: 'ACC-0001', primaryContactName: 'Jane Smith' } as Account;

      mockAccountRepo.create.mockReturnValue(created);
      mockAccountRepo.save.mockResolvedValue(created);

      const result = await service.create(dto);

      expect(result).toEqual(created);
      expect(mockAccountRepo.create).toHaveBeenCalledWith({
        ...dto,
        accountNumber: 'ACC-0001',
      });
      expect(mockAccountRepo.save).toHaveBeenCalledWith(created);
    });
  });

  // ─── update ─────────────────────────────────────────────────────────────────

  describe('update', () => {
    it('should update fields on the account and save', async () => {
      const existingAccount = { id: 1, companyName: 'Old Corp', primaryContactName: 'Jane Smith' } as Account;
      mockAccountRepo.findOne.mockResolvedValue(existingAccount);
      mockAccountRepo.save.mockImplementation((val: Account) => Promise.resolve(val));

      const dto: UpdateAccountDto = { companyName: 'New Corp' } as UpdateAccountDto;
      const result = await service.update(1, dto);

      expect(result.companyName).toBe('New Corp');
      expect(mockAccountRepo.save).toHaveBeenCalledWith(existingAccount);
    });

    it('should throw NotFoundException if account does not exist', async () => {
      mockAccountRepo.findOne.mockResolvedValue(null);

      await expect(
        service.update(999, { companyName: 'X' } as UpdateAccountDto),
      ).rejects.toThrow(NotFoundException);
    });
  });

  // ─── remove ─────────────────────────────────────────────────────────────────

  describe('remove', () => {
    it('should remove the account when found', async () => {
      const mockAccount = { id: 1, companyName: 'Acme' } as Account;
      mockAccountRepo.findOne.mockResolvedValue(mockAccount);
      mockAccountRepo.remove.mockResolvedValue(mockAccount);

      await service.remove(1);

      expect(mockAccountRepo.remove).toHaveBeenCalledWith(mockAccount);
    });

    it('should throw NotFoundException if account does not exist', async () => {
      mockAccountRepo.findOne.mockResolvedValue(null);

      await expect(service.remove(999)).rejects.toThrow(NotFoundException);
    });
  });

  // ─── updateForecasts ────────────────────────────────────────────────────────
  describe('updateForecasts', () => {
    it('should update forecasts property and save', async () => {
      const existingAccount = { id: 1, companyName: 'Acme', forecasts: [] } as Account;
      mockAccountRepo.findOne.mockResolvedValue(existingAccount);
      mockAccountRepo.save.mockImplementation((val: Account) => Promise.resolve(val));

      const newForecasts = [{ id: 'f1', year: 2026, status: 'draft', items: [] }];
      const result = await service.updateForecasts(1, newForecasts);

      expect(result.forecasts).toEqual(newForecasts);
      expect(mockAccountRepo.save).toHaveBeenCalledWith(existingAccount);
    });
  });

  // ─── createPOsFromForecast ──────────────────────────────────────────────────
  describe('createPOsFromForecast', () => {
    it('should successfully group items by supplier and create draft POs', async () => {
      const existingAccount = {
        id: 1,
        companyName: 'Acme',
        forecasts: [
          {
            id: 'f1',
            year: 2027,
            status: 'draft',
            items: [
              { productId: 101, quantity: 50 },
              { productId: 102, quantity: 30 },
            ],
          },
        ],
      } as unknown as Account;

      mockAccountRepo.findOne.mockResolvedValue(existingAccount);
      mockAccountRepo.save.mockImplementation((val: Account) => Promise.resolve(val));

      mockProductsService.findOne.mockImplementation(async (id: number) => {
        if (id === 101) return { id: 101, supplierId: 10 };
        if (id === 102) return { id: 102, supplierId: 20 };
        return null;
      });

      mockPurchaseOrdersService.create.mockImplementation(async (dto: any) => {
        if (dto.supplierId === 10) return { id: 501 };
        if (dto.supplierId === 20) return { id: 502 };
        return null;
      });

      const result = await service.createPOsFromForecast(1, 'f1');

      expect(result).toEqual({ success: true, poIds: [501, 502] });
      expect(mockPurchaseOrdersService.create).toHaveBeenCalledTimes(2);
      expect(mockPurchaseOrdersService.create).toHaveBeenNthCalledWith(1, {
        supplierId: 10,
        orderDate: expect.any(String),
        notes: expect.any(String),
        lineItems: [{ productId: 101, quantity: 50 }],
      });
      expect(existingAccount.forecasts[0].status).toBe('po_created');
      expect(mockAccountRepo.save).toHaveBeenCalledWith(existingAccount);
    });

    it('should generate POs for only a custom subset of items if provided', async () => {
      const existingAccount = {
        id: 1,
        companyName: 'Acme',
        forecasts: [
          {
            id: 'f1',
            year: 2027,
            status: 'draft',
            items: [
              { productId: 101, quantity: 50, orderedQuantity: 0 },
              { productId: 102, quantity: 30, orderedQuantity: 0 },
            ],
          },
        ],
      } as unknown as Account;

      mockAccountRepo.findOne.mockResolvedValue(existingAccount);
      mockAccountRepo.save.mockImplementation((val: Account) => Promise.resolve(val));

      mockProductsService.findOne.mockImplementation(async (id: number) => {
        if (id === 101) return { id: 101, supplierId: 10 };
        return null;
      });

      mockPurchaseOrdersService.create.mockImplementation(async (dto: any) => {
        if (dto.supplierId === 10) return { id: 501 };
        return null;
      });

      const result = await service.createPOsFromForecast(1, 'f1', [
        { productId: 101, quantity: 20 },
      ]);

      expect(result).toEqual({ success: true, poIds: [501] });
      expect(existingAccount.forecasts[0].items[0].orderedQuantity).toBe(20);
      expect(existingAccount.forecasts[0].status).toBe('draft'); // Not fully fulfilled yet
    });
  });
});
