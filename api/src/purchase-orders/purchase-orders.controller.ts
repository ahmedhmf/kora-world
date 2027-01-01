import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  Body,
  ParseIntPipe,
  HttpCode,
  HttpStatus,
  UseGuards,
  Req,
  ForbiddenException,
} from '@nestjs/common';
import { PurchaseOrdersService } from './purchase-orders.service';
import { CreatePurchaseOrderDto } from './dto/create-purchase-order.dto';
import { UpdatePurchaseOrderDto } from './dto/update-purchase-order.dto';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';

@Controller('purchase-orders')
@UseGuards(AuthGuard, RolesGuard)
export class PurchaseOrdersController {
  constructor(private readonly purchaseOrdersService: PurchaseOrdersService) {}

  @Get()
  findAll(@Req() req: AuthenticatedRequest) {
    let supplierId: number | undefined;
    if (req.user.role === 'supplier') {
      if (!Number.isSafeInteger(req.user.supplierId) || req.user.supplierId! <= 0) {
        throw new ForbiddenException('Supplier assignment required');
      }
      supplierId = req.user.supplierId!;
    }
    return this.purchaseOrdersService.findAll(supplierId);
  }

  @Get(':id')
  async findOne(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const po = await this.purchaseOrdersService.findOne(id);
    if (req.user.role === 'supplier' && po.supplierId !== req.user.supplierId) {
      throw new ForbiddenException(
        'You do not have permission to view this purchase order',
      );
    }
    if (req.user.role === 'supplier') {
      for (const { product } of po.lineItems ?? []) {
        if (!product) continue;
        delete product.landingPrice;
        delete product.onePcPrice;
        delete product.bulkPrice;
        delete product.pricepoint;
        if (product.supplierId !== req.user.supplierId) delete (product as Partial<typeof product>).unitPrice;
      }
    }
    return po;
  }

  @Post()
  @Roles('admin', 'employee')
  create(@Body() dto: CreatePurchaseOrderDto) {
    return this.purchaseOrdersService.create(dto);
  }

  @Put(':id')
  @Roles('admin', 'employee')
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdatePurchaseOrderDto,
  ) {
    return this.purchaseOrdersService.update(id, dto);
  }

  @Delete(':id')
  @Roles('admin', 'employee')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.purchaseOrdersService.remove(id);
  }
}
