import {Body,Controller,ForbiddenException,Get,Header,Headers,Param,Post,Query,Req,UseGuards} from '@nestjs/common';
import {Throttle} from '@nestjs/throttler';
import type {Request} from 'express';
import {AuthGuard} from '../auth/auth.guard';
import {RolesGuard} from '../auth/roles.guard';
import {Roles} from '../auth/roles.decorator';
import type {AuthenticatedRequest} from '../auth/interfaces/authenticated-request.interface';
import {token} from '../commerce-customers/customer.controller';
import {storefrontCorsOptions} from '../storefront/storefront-cors';
import {SupportService} from './support.service';
function origin(req:Request){if(!req.headers.origin||storefrontCorsOptions(req.path,req.headers.origin,process.env)?.origin!==true)throw new ForbiddenException('Invalid storefront origin');}
const bearer=(a:unknown)=>typeof a==='string'&&a.startsWith('Bearer ')?a.slice(7):null;
@Controller('storefront/v1/support')
export class GuestSupportController{
 constructor(private s:SupportService){}
 @Header('Cache-Control','no-store') @Get('config') config(){return this.s.config();}
 @Header('Cache-Control','no-store') @Post('tickets') @Throttle({default:{ttl:60000,limit:4}}) create(@Req() req:Request,@Body() b:unknown){origin(req);return this.s.create(b);}
 @Header('Cache-Control','no-store') @Post('verify') @Throttle({default:{ttl:60000,limit:8}}) verify(@Req() req:Request,@Headers('authorization') a:unknown){origin(req);return this.s.guestVerify(bearer(a));}
 @Header('Cache-Control','no-store') @Get('ticket') @Throttle({default:{ttl:60000,limit:30}}) detail(@Headers('authorization') a:unknown){return this.s.guestDetail(bearer(a));}
 @Header('Cache-Control','no-store') @Post('reply') @Throttle({default:{ttl:60000,limit:5}}) reply(@Req() req:Request,@Headers('authorization') a:unknown,@Body() b:unknown){origin(req);return this.s.customerReply(b,bearer(a));}
}
@Controller('storefront/v1/account/support')
export class AccountSupportController{
 constructor(private s:SupportService){}
 @Header('Cache-Control','no-store') @Get('tickets') list(@Req() req:Request,@Query('offset') offset?:string){return this.s.accountList(token(req),offset);}
 @Header('Cache-Control','no-store') @Post('tickets') @Throttle({default:{ttl:60000,limit:5}}) create(@Req() req:Request,@Body() b:unknown){origin(req);return this.s.create(b,token(req),true);}
 @Header('Cache-Control','no-store') @Get('tickets/:id') detail(@Req() req:Request,@Param('id') id:string){return this.s.accountDetail(id,token(req));}
 @Header('Cache-Control','no-store') @Post('tickets/:id/reply') @Throttle({default:{ttl:60000,limit:8}}) reply(@Req() req:Request,@Param('id') id:string,@Body() b:unknown){origin(req);return this.s.customerReply(b,token(req),id);}
}
@Controller('commerce-support')
@UseGuards(AuthGuard,RolesGuard) @Roles('admin','employee')
export class StaffSupportController{
 constructor(private s:SupportService){}
 @Header('Cache-Control','no-store') @Get() list(@Query() q:Record<string,unknown>){return this.s.staffList(q);}
 @Header('Cache-Control','no-store') @Get('stats') stats(){return this.s.stats();}
 @Header('Cache-Control','no-store') @Get('employees') employees(){return this.s.staffUsers();}
 @Header('Cache-Control','no-store') @Get(':id') detail(@Param('id') id:string){return this.s.staffDetail(id);}
 @Header('Cache-Control','no-store') @Post(':id/resend-verification') @Throttle({default:{ttl:60000,limit:5}}) resend(@Param('id') id:string,@Req() req:AuthenticatedRequest){return this.s.resendVerification(id,req.user.sub);}
 @Header('Cache-Control','no-store') @Post(':id') update(@Param('id') id:string,@Body() b:unknown,@Req() req:AuthenticatedRequest){return this.s.staffUpdate(id,b,req.user.sub);}
}
