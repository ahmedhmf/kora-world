import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { CommerceOrdersService } from './commerce-orders.service';

@Controller('online-orders')
@UseGuards(AuthGuard,RolesGuard)
@Roles('admin','employee')
export class CommerceOrdersController {
  constructor(private readonly orders:CommerceOrdersService){}
  @Get() list(@Query('status') status?:string,@Query('before') before?:string){return this.orders.list(status,before);}
  @Get(':id') get(@Param('id',ParseIntPipe) id:number){return this.orders.get(id);}
  @Post() create(@Body() dto:Parameters<CommerceOrdersService['create']>[0],@Req() req:AuthenticatedRequest){return this.orders.create(dto,req.user.sub);}
  @Post(':id/confirm') @Roles('admin')
  confirm(@Param('id',ParseIntPipe) id:number,@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'confirm',dto,req.user.sub);}
  @Post(':id/cancel') cancel(@Param('id',ParseIntPipe) id:number,@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'cancel',dto,req.user.sub);}
  @Post(':id/refund-cancel') @Roles('admin')
  refundCancel(@Param('id',ParseIntPipe) id:number,@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'refund-cancel',dto,req.user.sub);}
  @Post(':id/fulfill') fulfill(@Param('id',ParseIntPipe) id:number,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'fulfill',{},req.user.sub);}
}
