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
import { AccountsService } from './accounts.service';
import { CreateAccountDto } from './dto/create-account.dto';
import { UpdateAccountDto } from './dto/update-account.dto';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { AuthGuard } from '../auth/auth.guard';

import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';

@Controller('accounts')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin', 'employee', 'accountant')
export class AccountsController {
  constructor(private readonly accountsService: AccountsService) {}

  @Get()
  @Roles('admin', 'employee', 'accountant', 'supplier')
  findAll(@Req() req: AuthenticatedRequest) {
    if (req.user.role === 'supplier') {
      const supplierId = req.user.supplierId;
      if (!Number.isSafeInteger(supplierId) || supplierId! <= 0) throw new ForbiddenException('Supplier assignment required');
      return this.accountsService.findSupplierForecasts(supplierId!);
    }
    return this.accountsService.findAll();
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.accountsService.findOne(id);
  }

  @Post()
  create(@Body() dto: CreateAccountDto) {
    return this.accountsService.create(dto);
  }

  @Put(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: UpdateAccountDto) {
    return this.accountsService.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.accountsService.remove(id);
  }

  @Put(':id/forecasts')
  updateForecasts(
    @Param('id', ParseIntPipe) id: number,
    @Body() forecasts: any[],
  ) {
    return this.accountsService.updateForecasts(id, forecasts);
  }

  @Post(':id/forecasts/:forecastId/create-pos')
  createPOs(
    @Param('id', ParseIntPipe) id: number,
    @Param('forecastId') forecastId: string,
    @Body() body?: { items?: Array<{ productId: number; quantity: number }> },
  ) {
    return this.accountsService.createPOsFromForecast(id, forecastId, body?.items);
  }
}
