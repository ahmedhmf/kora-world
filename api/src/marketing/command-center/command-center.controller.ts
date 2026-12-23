import { Controller, Get, Header, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../auth/auth.guard';
import { RolesGuard } from '../../auth/roles.guard';
import { Roles } from '../../auth/roles.decorator';
import type { AuthenticatedRequest } from '../../auth/interfaces/authenticated-request.interface';
import { CommandCenterService } from './command-center.service';

@Controller('marketing/command-center')
@UseGuards(AuthGuard,RolesGuard)
@Roles('admin','employee')
export class CommandCenterController{
  constructor(private readonly service:CommandCenterService){}
  @Get() @Header('Cache-Control','no-store')
  overview(@Req() req:AuthenticatedRequest){return this.service.overview(req.user.role==='admin');}
}
