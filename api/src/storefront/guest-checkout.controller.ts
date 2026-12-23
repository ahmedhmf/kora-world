import { Body, Controller, Get, Header, Headers, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { GuestCheckoutService } from './guest-checkout.service';

@Controller('storefront/v1/checkout')
export class GuestCheckoutController {
  constructor(private readonly checkout:GuestCheckoutService){}
  @Get('governorates') @Header('Cache-Control','no-store')
  governorates(){return this.checkout.governorates();}
  @Post('quote') @Throttle({default:{ttl:60000,limit:30}}) @Header('Cache-Control','no-store')
  quote(@Body() body:unknown){return this.checkout.quote(body);}
  @Post('session') @Throttle({default:{ttl:60000,limit:5}}) @Header('Cache-Control','no-store')
  session(@Body() body:unknown){return this.checkout.session(body);}
  @Post('order') @Throttle({default:{ttl:60000,limit:5}}) @Header('Cache-Control','no-store')
  create(@Headers('authorization') authorization:unknown,@Body() body:unknown){return this.checkout.create(authorization,body);}
  @Post('payment') @Throttle({default:{ttl:60000,limit:5}}) @Header('Cache-Control','no-store')
  payment(@Headers('authorization') authorization:unknown){return this.checkout.payment(authorization);}
  @Get('order') @Throttle({default:{ttl:60000,limit:30}}) @Header('Cache-Control','no-store')
  get(@Headers('authorization') authorization:unknown){return this.checkout.get(authorization);}
}
