import {Body,Controller,Get,Header,Param,ParseIntPipe,Post,Req,UseGuards} from '@nestjs/common';
import {AuthGuard} from '../auth/auth.guard';
import {RolesGuard} from '../auth/roles.guard';
import {Roles} from '../auth/roles.decorator';
import type {AuthenticatedRequest} from '../auth/interfaces/authenticated-request.interface';
import {ShippingOperationsService} from './shipping-operations.service';

@Controller('commerce-shipping')
@UseGuards(AuthGuard,RolesGuard)
@Roles('admin','employee')
export class ShippingOperationsController {
 constructor(private readonly shipping:ShippingOperationsService){}
 @Get('providers') @Header('Cache-Control','no-store') providers(){return this.shipping.providers();}
 @Post('providers') @Roles('admin') save(@Body() body:unknown,@Req() req:AuthenticatedRequest){return this.shipping.saveProvider(body,req.user.sub);}
 @Get('orders/:id/bookings') @Header('Cache-Control','no-store') bookings(@Param('id',ParseIntPipe) id:number){return this.shipping.bookings(id);}
 @Post('orders/:id/bookings') book(@Param('id',ParseIntPipe) id:number,@Body() body:unknown,@Req() req:AuthenticatedRequest){return this.shipping.book(id,body,req.user.sub);}
 @Post('orders/:id/bookings/:bookingId') update(@Param('id',ParseIntPipe) id:number,@Param('bookingId') bookingId:string,@Body() body:unknown,@Req() req:AuthenticatedRequest){return this.shipping.update(id,bookingId,body,req.user.sub,req.user.role==='admin');}
}
