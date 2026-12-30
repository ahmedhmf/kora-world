import {Body,Controller,Get,Header,Param,ParseIntPipe,Post,Query,Req,Res,ForbiddenException,UploadedFile,UseGuards,UseInterceptors} from '@nestjs/common';
import {Throttle} from '@nestjs/throttler';
import {FileInterceptor} from '@nestjs/platform-express';
import type {Request,Response} from 'express';
import {AuthGuard} from '../auth/auth.guard';
import {RolesGuard} from '../auth/roles.guard';
import {Roles} from '../auth/roles.decorator';
import {CustomerService} from './customer.service';
import {storefrontCorsOptions} from '../storefront/storefront-cors';
const COOKIE='kora_customer_session',path='/storefront/v1/account';
export function token(req:Request){const found=(req.headers.cookie??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(COOKIE+'='));return found.length===1?found[0].slice(COOKIE.length+1):undefined;}
function origin(req:Request){if(!req.headers.origin||storefrontCorsOptions(path,req.headers.origin,process.env)?.origin!==true)throw new ForbiddenException('Invalid storefront origin');}
const cookieOptions=()=>({httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax' as const,path:process.env.NODE_ENV==='production'?'/api'+path:path});
function set(res:Response,t:string|null){if(t)res.cookie(COOKIE,t,{...cookieOptions(),maxAge:7*86400000});else res.clearCookie(COOKIE,cookieOptions());}
@Controller('storefront/v1/account')
export class CustomerController{
 constructor(private s:CustomerService){}
 @Header('Cache-Control','no-store') @Get('session') @Throttle({default:{ttl:60000,limit:40}}) async session(@Req() req:Request,@Res({passthrough:true}) res:Response){const result=await this.s.session(token(req));if(!result.profile&&token(req))set(res,null);return result;}
 @Header('Cache-Control','no-store') @Post('register') @Throttle({default:{ttl:60000,limit:4}}) register(@Req() req:Request,@Body() b:unknown){origin(req);return this.s.request(b,'register');}
 @Header('Cache-Control','no-store') @Post('reset') @Throttle({default:{ttl:60000,limit:4}}) reset(@Req() req:Request,@Body() b:unknown){origin(req);return this.s.request(b,'reset');}
 @Header('Cache-Control','no-store') @Post('complete') @Throttle({default:{ttl:60000,limit:5}}) async complete(@Req() req:Request,@Res({passthrough:true}) res:Response,@Body() b:unknown){origin(req);const r=await this.s.complete(b);if(token(req))await this.s.logout(token(req));set(res,r.token);return {profile:r.profile};}
 @Header('Cache-Control','no-store') @Post('login') @Throttle({default:{ttl:60000,limit:10}}) async login(@Req() req:Request,@Res({passthrough:true}) res:Response,@Body() b:unknown){origin(req);const r=await this.s.login(b);if(token(req))await this.s.logout(token(req));set(res,r.token);return {profile:r.profile};}
 @Header('Cache-Control','no-store') @Post('logout') async logout(@Req() req:Request,@Res({passthrough:true}) res:Response){origin(req);const r=await this.s.logout(token(req));set(res,null);return r;}
 @Header('Cache-Control','no-store') @Post('profile') profile(@Req() req:Request,@Body() b:unknown){origin(req);return this.s.updateProfile(token(req),b);}
 @Header('Cache-Control','no-store') @Get('addresses') addresses(@Req() req:Request){return this.s.addresses(token(req));}
 @Header('Cache-Control','no-store') @Post('addresses') address(@Req() req:Request,@Body() b:unknown){origin(req);return this.s.saveAddress(token(req),b);}
 @Header('Cache-Control','no-store') @Post('addresses/remove') remove(@Req() req:Request,@Body() b:unknown){origin(req);return this.s.removeAddress(token(req),b);}
 @Header('Cache-Control','no-store') @Post('orders/claim') @Throttle({default:{ttl:60000,limit:10}}) claim(@Req() req:Request,@Body() b:unknown){origin(req);return this.s.claim(token(req),b);}
 @Header('Cache-Control','no-store') @Get('orders') orders(@Req() req:Request,@Query('offset') offset?:string){return this.s.orders(token(req),offset);}
 @Header('Cache-Control','no-store') @Get('orders/:id') order(@Req() req:Request,@Param('id',ParseIntPipe) id:number){return this.s.order(token(req),id);}
 @Header('Cache-Control','no-store') @Get('orders/:id/returns') returns(@Req() req:Request,@Param('id',ParseIntPipe) id:number){return this.s.returnStatus(token(req),id);}
 @Header('Cache-Control','no-store') @Post('orders/:id/returns') @Throttle({default:{ttl:60000,limit:5}}) requestReturn(@Req() req:Request,@Param('id',ParseIntPipe) id:number,@Body() b:unknown){origin(req);return this.s.returnRequest(token(req),id,b);}
 @Header('Cache-Control','no-store') @Post('orders/:id/returns/:caseId/photos') @Throttle({default:{ttl:60000,limit:6}}) @UseInterceptors(FileInterceptor('file',{limits:{fileSize:3*1024*1024,files:1,fields:0,parts:2}}))
 photo(@Req() req:Request,@Param('id',ParseIntPipe) id:number,@Param('caseId') c:string,@UploadedFile() file:any){origin(req);return this.s.returnPhoto(token(req),id,c,file);}
}
@Controller('commerce-customers')
@UseGuards(AuthGuard,RolesGuard) @Roles('admin','employee')
export class StaffCustomerController{
 constructor(private s:CustomerService){}
 @Header('Cache-Control','no-store') @Get() list(@Query('search') search?:string,@Query('offset') offset?:string){return this.s.staffList(search,offset);}
 @Header('Cache-Control','no-store') @Get(':id/orders') orders(@Param('id') id:string,@Query('offset') offset?:string){return this.s.staffOrders(id,offset);}
 @Header('Cache-Control','no-store') @Post(':id/status') @Roles('admin') status(@Param('id') id:string,@Body() b:unknown){return this.s.staffActive(id,b);}
}
