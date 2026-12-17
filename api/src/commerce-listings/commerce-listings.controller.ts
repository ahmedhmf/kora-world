import { Body, Controller, Get, Param, ParseIntPipe, Put, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { CommerceListingsService } from './commerce-listings.service';

@Controller('store-listings')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin','employee')
export class CommerceListingsController {
  constructor(private readonly listings: CommerceListingsService) {}
  @Get(':kind/:id')
  get(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number) { return this.listings.get(kind,id); }
  @Put(':kind/:id')
  save(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number, @Body() input: unknown, @Req() req: AuthenticatedRequest) {
    return this.listings.save(kind,id,input,req.user.sub);
  }
  @Put(':kind/:id/state')
  @Roles('admin')
  transition(@Param('kind') kind: string, @Param('id', ParseIntPipe) id: number, @Body() input: unknown, @Req() req: AuthenticatedRequest) {
    return this.listings.transition(kind,id,input,req.user.sub);
  }
}
