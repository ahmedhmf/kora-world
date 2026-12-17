import { Body, Controller, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { CommerceReservationsService } from './commerce-reservations.service';

@Controller('commerce-reservations')
@UseGuards(AuthGuard,RolesGuard)
@Roles('admin','employee')
export class CommerceReservationsController {
  constructor(private readonly service:CommerceReservationsService) {}
  @Post()
  reserve(@Body() dto:{reference:string;items:{productId:number;quantity:number}[]},@Req() req:AuthenticatedRequest) {
    return this.service.reserve(dto,req.user.sub);
  }
  @Get(':reference')
  get(@Param('reference') reference:string) { return this.service.get(reference); }
  @Post(':reference/confirm')
  confirm(@Param('reference') reference:string,@Req() req:AuthenticatedRequest) { return this.service.transition(reference,'confirm',req.user.sub); }
  @Post(':reference/cancel')
  cancel(@Param('reference') reference:string,@Req() req:AuthenticatedRequest) { return this.service.transition(reference,'cancel',req.user.sub); }
  @Post(':reference/fulfill')
  fulfill(@Param('reference') reference:string,@Req() req:AuthenticatedRequest) { return this.service.transition(reference,'fulfill',req.user.sub); }
}
