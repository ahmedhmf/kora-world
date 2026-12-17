import { Body, Controller, Get, Param, ParseIntPipe, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { B2bPricingService } from './b2b-pricing.service';

@Controller('products/:productId/b2b-prices')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin', 'employee')
export class B2bPricingController {
  constructor(private readonly pricing: B2bPricingService) {}

  @Get()
  list(@Param('productId', ParseIntPipe) productId: number) {
    return this.pricing.list(productId);
  }

  @Put(':priceListId/:tier')
  set(
    @Param('productId', ParseIntPipe) productId: number,
    @Param('priceListId', ParseIntPipe) priceListId: number,
    @Param('tier') tier: string,
    @Body() body: unknown,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.pricing.set(productId, priceListId, tier, body, req.user.sub);
  }
}
