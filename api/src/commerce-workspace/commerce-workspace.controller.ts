import { Controller, Get, Header, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CommerceWorkspaceService, parseWorkspacePage } from './commerce-workspace.service';

@Controller('commerce-workspace')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin','employee')
export class CommerceWorkspaceController {
  constructor(private readonly service: CommerceWorkspaceService) {}
  @Get('overview') @Header('Cache-Control','no-store') overview() { return this.service.overview(); }
  @Get('listings') @Header('Cache-Control','no-store') listings(@Query() q: Record<string,unknown>) { return this.service.listings(parseWorkspacePage(q, ['draft','published','archived','missing'])); }
  @Get('inventory') @Header('Cache-Control','no-store') inventory(@Query() q: Record<string,unknown>) { return this.service.inventory(parseWorkspacePage(q, ['online','all'])); }
}
