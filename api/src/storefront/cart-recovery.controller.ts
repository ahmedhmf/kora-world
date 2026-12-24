import {Body,Controller,Get,Header,Headers,Post,UseGuards} from '@nestjs/common';
import {Throttle} from '@nestjs/throttler';
import {DataSource} from 'typeorm';
import {AuthGuard} from '../auth/auth.guard';
import {RolesGuard} from '../auth/roles.guard';
import {Roles} from '../auth/roles.decorator';
import {CartRecoveryService,cartRecoveryAvailable} from './cart-recovery';
@Controller('storefront/v1/checkout/cart-reminder')
export class CartRecoveryController{
 constructor(private readonly service:CartRecoveryService){}
 @Post() @Throttle({default:{ttl:60000,limit:3}}) @Header('Cache-Control','no-store')
 save(@Body() body:unknown){return this.service.save(body);}
 @Get() @Throttle({default:{ttl:60000,limit:15}}) @Header('Cache-Control','no-store')
 get(@Headers('authorization') auth:unknown){return this.service.recover(auth);}
 @Post('stop') @Throttle({default:{ttl:60000,limit:10}}) @Header('Cache-Control','no-store')
 stop(@Headers('authorization') auth:unknown){return this.service.stop(auth);}
}
@Controller('commerce-cart-recovery')
@UseGuards(AuthGuard,RolesGuard)
@Roles('admin','employee')
export class CartRecoveryMetricsController{
 constructor(private readonly db:DataSource){}
 @Get() @Header('Cache-Control','no-store') async metrics(){
  const [row]=await this.db.query(`SELECT count(*)::int AS consented,count(*) FILTER(WHERE r.status='queued')::int AS queued,
   count(*) FILTER(WHERE r.status='sent')::int AS accepted,count(*) FILTER(WHERE r.status='failed')::int AS failed,
   count(*) FILTER(WHERE r.status='review')::int AS review,count(*) FILTER(WHERE r.stopped_at IS NOT NULL)::int AS stopped,
   count(*) FILTER(WHERE r.conversion='link')::int AS "linkOrders",
   COALESCE(sum(o.total_minor) FILTER(WHERE r.conversion='link' AND o.state='fulfilled' AND o.payment_status='paid' AND s.status='delivered'),0)::text AS "deliveredPaidMinor"
   FROM commerce_cart_reminders r LEFT JOIN commerce_orders o ON o.id=r.order_id LEFT JOIN commerce_shipments s ON s.order_id=o.id`);
  return {...row,enabled:cartRecoveryAvailable()};
 }
}
