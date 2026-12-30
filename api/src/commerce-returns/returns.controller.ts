import {Body,Controller,Get,Header,Headers,Param,ParseIntPipe,Post,Query,Req,StreamableFile,UploadedFile,UseGuards,UseInterceptors} from '@nestjs/common';
import {Throttle} from '@nestjs/throttler';
import {FileInterceptor} from '@nestjs/platform-express';
import {AuthGuard} from '../auth/auth.guard';
import {RolesGuard} from '../auth/roles.guard';
import {Roles} from '../auth/roles.decorator';
import type {AuthenticatedRequest} from '../auth/interfaces/authenticated-request.interface';
import {ReturnsService} from './returns.service';
@Controller('storefront/v1/checkout/returns')
export class GuestReturnsController{
 constructor(private readonly service:ReturnsService){}
 @Get() @Header('Cache-Control','no-store') @Throttle({default:{ttl:60000,limit:20}}) get(@Headers('authorization') a:unknown){return this.service.guestStatus(a);}
 @Post() @Header('Cache-Control','no-store') @Throttle({default:{ttl:60000,limit:5}}) create(@Headers('authorization') a:unknown,@Body() b:unknown){return this.service.createGuest(a,b);}
 @Post(':id/photos') @Header('Cache-Control','no-store') @Throttle({default:{ttl:60000,limit:6}}) @UseInterceptors(FileInterceptor('file',{limits:{fileSize:3*1024*1024,files:1,fields:0,parts:2}}))
 upload(@Headers('authorization') a:unknown,@Param('id') id:string,@UploadedFile() file:any){return this.service.upload(a,id,file);}
}
@Controller('commerce-returns')
@UseGuards(AuthGuard,RolesGuard) @Roles('admin','employee')
export class ReturnsController{
 constructor(private readonly service:ReturnsService){}
 @Get('settings') @Header('Cache-Control','no-store') settings(){return this.service.settings();}
 @Post('settings') @Roles('admin') config(@Body() raw:unknown){return this.service.configure(raw);}
 @Get() @Header('Cache-Control','no-store') list(@Query('status') status?:string,@Query('orderId') id?:string){return this.service.list(status,id===undefined?undefined:Number(id));}
 @Post('orders/:id') create(@Param('id',ParseIntPipe) id:number,@Body() raw:unknown,@Req() req:AuthenticatedRequest){return this.service.create(id,raw,req.user.sub);}
 @Get('dispositions') @Header('Cache-Control','no-store') dispositions(){return this.service.dispositions();}
 @Get(':id') @Header('Cache-Control','no-store') detail(@Param('id') id:string){return this.service.detail(id);}
 @Post(':id') update(@Param('id') id:string,@Body() raw:unknown,@Req() req:AuthenticatedRequest){return this.service.update(id,raw,req.user.sub,req.user.role==='admin');}
 @Get(':id/photos/:photo') @Header('Cache-Control','no-store') @Header('X-Content-Type-Options','nosniff') async photo(@Param('id') id:string,@Param('photo') photo:string){return new StreamableFile(await this.service.photo(id,photo),{type:'image/webp',disposition:'inline'});}
}
