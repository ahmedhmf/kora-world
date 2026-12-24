import { Body, Controller, Get, Header, HttpCode, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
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
  @Get() list(@Query('status') status?:string,@Query('before') before?:string,@Query('queue') queue?:string){return this.orders.list(status,before,queue);}
  @Get('shipping/regions') regions(){return this.orders.shippingRegions();}
  @Get('shipping/rates') rates(){return this.orders.shippingRates();}
  @Post('shipping/rates') @Roles('admin') saveRate(@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.saveShippingRate(dto,req.user.sub);}
  @Get('shipping/quote') quote(@Query('governorate') governorate:string,@Query('subtotalMinor') subtotal:string){return this.orders.shippingQuote(governorate,subtotal);}
  @Get(':id') get(@Param('id',ParseIntPipe) id:number){return this.orders.get(id);}
  @Post() create(@Body() dto:Parameters<CommerceOrdersService['create']>[0],@Req() req:AuthenticatedRequest){return this.orders.create(dto,req.user.sub);}
  @Post(':id/test-checkout') @Roles('admin') @Header('Cache-Control','no-store')
  startCheckout(@Param('id',ParseIntPipe) id:number,@Req() req:AuthenticatedRequest){return this.orders.startCheckout(id,req.user.sub);}
  @Post(':id/cod-settlement') @Roles('admin')
  settleCod(@Param('id',ParseIntPipe) id:number,@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.settleCod(id,dto,req.user.sub);}
  @Post(':id/confirm') @Roles('admin')
  confirm(@Param('id',ParseIntPipe) id:number,@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'confirm',dto,req.user.sub);}
  @Post(':id/cancel') cancel(@Param('id',ParseIntPipe) id:number,@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'cancel',dto,req.user.sub);}
  @Post(':id/refund-cancel') @Roles('admin')
  refundCancel(@Param('id',ParseIntPipe) id:number,@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'refund-cancel',dto,req.user.sub);}
  @Post(':id/pack') pack(@Param('id',ParseIntPipe) id:number,@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'pack',dto,req.user.sub);}
  @Post(':id/dispatch') dispatch(@Param('id',ParseIntPipe) id:number,@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'dispatch',dto,req.user.sub);}
  @Post(':id/out-for-delivery') outForDelivery(@Param('id',ParseIntPipe) id:number,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'out-for-delivery',{},req.user.sub);}
  @Post(':id/deliver') deliver(@Param('id',ParseIntPipe) id:number,@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'deliver',dto,req.user.sub);}
  @Post(':id/fail') fail(@Param('id',ParseIntPipe) id:number,@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'fail',dto,req.user.sub);}
  @Post(':id/return') return(@Param('id',ParseIntPipe) id:number,@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'return',dto,req.user.sub);}
  @Post(':id/refund-return') @Roles('admin') refundreturn(@Param('id',ParseIntPipe) id:number,@Body() dto:unknown,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'refund-return',dto,req.user.sub);}
  @Post(':id/fulfill') fulfill(@Param('id',ParseIntPipe) id:number,@Req() req:AuthenticatedRequest){return this.orders.transition(id,'fulfill',{},req.user.sub);}
}

// Deliberately separate from authenticated staff routes; verification is performed by the provider adapter.
@Controller('commerce-payment-webhooks')
export class CommercePaymentWebhooksController {
  constructor(private readonly orders:CommerceOrdersService){}
  @Post('paymob') @HttpCode(200)
  paymob(@Body() body:unknown,@Query('hmac') signature:unknown){return this.orders.paymentWebhook(body,signature);}
}
