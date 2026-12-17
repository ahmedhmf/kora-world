import { Body, Controller, Get, Param, ParseIntPipe, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { CommercePricingService } from './commerce-pricing.service';

@Controller('products/:productId/retail-prices')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin', 'employee')
export class CommercePricingController {
  constructor(private readonly pricing: CommercePricingService) {}

  @Get()
  list(@Param('productId', ParseIntPipe) productId: number) {
    return this.pricing.list(productId);
  }

  @Put(':priceListId')
  set(
    @Param('productId', ParseIntPipe) productId: number,
    @Param('priceListId', ParseIntPipe) priceListId: number,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.pricing.set(productId, priceListId, body, req.user.sub);
  }
}
