import { Body, Controller, ForbiddenException, Get, Param, ParseIntPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../auth/auth.guard';
import { RolesGuard } from '../../auth/roles.guard';
import { Roles } from '../../auth/roles.decorator';
import { hasPermission } from '../../auth/permissions';
import type { AuthenticatedRequest } from '../../auth/interfaces/authenticated-request.interface';
import { CampaignInput, CampaignQuery, CampaignStatusInput, GiftDispatchInput, GiftInput, ParticipantInput, ParticipantUpdateInput } from './campaign.dto';
import { CampaignService } from './campaign.service';

@Controller('marketing/campaigns')
@UseGuards(AuthGuard,RolesGuard)
@Roles('admin','employee')
export class CampaignController{
  constructor(private readonly service:CampaignService){}
  private requireWarehouseView(req:AuthenticatedRequest){
    if(req.user.role==='accountant'&&!hasPermission(req.user,'warehouseView'))throw new ForbiddenException('Warehouse view permission required');
  }
  @Get() list(@Query() input:CampaignQuery){return this.service.list(input);}
  @Get('inventory') inventory(@Query('search') search:string|undefined,@Req() req:AuthenticatedRequest){
    this.requireWarehouseView(req);
    return this.service.inventory(typeof search==='string'?search.slice(0,150):undefined);
  }
  @Get(':id') detail(@Param('id',ParseIntPipe) id:number){return this.service.detail(id);}
  @Post() create(@Body() input:CampaignInput,@Req() req:AuthenticatedRequest){return this.service.create(input,req.user.sub);}
  @Put(':id') update(@Param('id',ParseIntPipe) id:number,@Body() input:CampaignInput){return this.service.update(id,input);}
  @Put(':id/status') status(@Param('id',ParseIntPipe) id:number,@Body() input:CampaignStatusInput){return this.service.transition(id,input.status);}
  @Post(':id/participants') participant(@Param('id',ParseIntPipe) id:number,@Body() input:ParticipantInput){return this.service.addParticipant(id,input);}
  @Put(':id/participants/:pid') updateParticipant(@Param('id',ParseIntPipe) id:number,@Param('pid',ParseIntPipe) pid:number,@Body() input:ParticipantUpdateInput){return this.service.updateParticipant(id,pid,input);}
  @Post(':id/gifts') gift(@Param('id',ParseIntPipe) id:number,@Body() input:GiftInput,@Req() req:AuthenticatedRequest){this.requireWarehouseView(req);return this.service.saveGift(id,input,req.user.sub);}
  @Put(':id/gifts/:gid') editGift(@Param('id',ParseIntPipe) id:number,@Param('gid',ParseIntPipe) gid:number,@Body() input:GiftInput,@Req() req:AuthenticatedRequest){this.requireWarehouseView(req);return this.service.saveGift(id,input,req.user.sub,gid);}
  @Post(':id/gifts/:gid/approve') @Roles('admin') approve(@Param('id',ParseIntPipe) id:number,@Param('gid',ParseIntPipe) gid:number,@Req() req:AuthenticatedRequest){return this.service.giftAction(id,gid,'approve',req.user.sub);}
  @Post(':id/gifts/:gid/dispatch') @Roles('admin') dispatch(@Param('id',ParseIntPipe) id:number,@Param('gid',ParseIntPipe) gid:number,@Body() input:GiftDispatchInput,@Req() req:AuthenticatedRequest){return this.service.giftAction(id,gid,'dispatch',req.user.sub,input);}
  @Post(':id/gifts/:gid/deliver') deliver(@Param('id',ParseIntPipe) id:number,@Param('gid',ParseIntPipe) gid:number,@Req() req:AuthenticatedRequest){return this.service.giftAction(id,gid,'deliver',req.user.sub);}
  @Post(':id/gifts/:gid/cancel') cancel(@Param('id',ParseIntPipe) id:number,@Param('gid',ParseIntPipe) gid:number,@Req() req:AuthenticatedRequest){return this.service.giftAction(id,gid,'cancel',req.user.sub);}
}
