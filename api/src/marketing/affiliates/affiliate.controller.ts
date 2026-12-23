import { Body,Controller,Get,Param,ParseIntPipe,Put,Query,Req,UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../auth/auth.guard';
import { RolesGuard } from '../../auth/roles.guard';
import { Roles } from '../../auth/roles.decorator';
import type { AuthenticatedRequest } from '../../auth/interfaces/authenticated-request.interface';
import { AffiliateService } from './affiliate.service';

@Controller('marketing/affiliates')
@UseGuards(AuthGuard,RolesGuard)
@Roles('admin','employee')
export class AffiliateController{
  constructor(private readonly service:AffiliateService){}
  @Get(':campaignId') summary(@Param('campaignId',ParseIntPipe) id:number){return this.service.summary(id);}
  @Get(':campaignId/:affiliateId/orders') orders(@Param('campaignId',ParseIntPipe) id:number,@Param('affiliateId',ParseIntPipe) aid:number,@Query('before') before?:string){
    return this.service.orders(id,aid,before===undefined?undefined:Number(before));
  }
  @Put(':campaignId/code') @Roles('admin') save(@Param('campaignId',ParseIntPipe) id:number,@Body() body:Parameters<AffiliateService['save']>[1],@Req() req:AuthenticatedRequest){return this.service.save(id,body,req.user.sub);}
  @Put(':campaignId/orders/:orderId/cost') @Roles('admin') cost(@Param('campaignId',ParseIntPipe) id:number,@Param('orderId',ParseIntPipe) oid:number,@Body('directCostMinor') value:unknown,@Req() req:AuthenticatedRequest){return this.service.cost(id,oid,value,req.user.sub);}
}
