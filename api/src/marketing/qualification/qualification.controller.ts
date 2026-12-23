import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../auth/auth.guard';
import { Roles } from '../../auth/roles.decorator';
import { RolesGuard } from '../../auth/roles.guard';
import type { AuthenticatedRequest } from '../../auth/interfaces/authenticated-request.interface';
import { OutreachActionInput, OutreachCreateInput, OutreachEditInput, QualificationInput, QualificationQuery } from './qualification.dto';
import { QualificationService } from './qualification.service';

@Controller('marketing/qualification')
@UseGuards(AuthGuard,RolesGuard)
@Roles('admin','employee')
export class QualificationController {
  constructor(private readonly service: QualificationService) {}
  @Get() list(@Query() query:QualificationQuery) { return this.service.list(query); }
  @Get(':id') detail(@Param('id',ParseIntPipe) id:number) { return this.service.detail(id); }
  @Put(':id') assess(@Param('id',ParseIntPipe) id:number,@Body() input:QualificationInput,@Req() req:AuthenticatedRequest) {
    return this.service.assess(id,input,req.user.sub);
  }
  @Post(':id/outreach') create(@Param('id',ParseIntPipe) id:number,@Body() input:OutreachCreateInput,@Req() req:AuthenticatedRequest) {
    return this.service.createDraft(id,input,req.user.sub);
  }
  @Put(':id/outreach/:messageId') edit(@Param('id',ParseIntPipe) id:number,@Param('messageId',ParseIntPipe) messageId:number,@Body() input:OutreachEditInput) {
    return this.service.editDraft(id,messageId,input);
  }
  @Post(':id/outreach/:messageId/approve') approve(@Param('id',ParseIntPipe) id:number,@Param('messageId',ParseIntPipe) mid:number,@Body() input:OutreachActionInput,@Req() req:AuthenticatedRequest) {
    return this.service.action(id,mid,input,'approve',req.user.sub);
  }
  @Post(':id/outreach/:messageId/sent') sent(@Param('id',ParseIntPipe) id:number,@Param('messageId',ParseIntPipe) mid:number,@Body() input:OutreachActionInput,@Req() req:AuthenticatedRequest) {
    return this.service.action(id,mid,input,'sent',req.user.sub);
  }
  @Post(':id/outreach/:messageId/discard') discard(@Param('id',ParseIntPipe) id:number,@Param('messageId',ParseIntPipe) mid:number,@Body() input:OutreachActionInput,@Req() req:AuthenticatedRequest) {
    return this.service.action(id,mid,input,'discard',req.user.sub);
  }
}
