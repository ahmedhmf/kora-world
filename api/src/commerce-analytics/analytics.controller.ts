import { Body, Controller, Get, Header, Post, Query, Req, StreamableFile, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { CommerceAnalyticsService } from './analytics.service';
import { parseAnalyticsFilters } from './analytics-policy';
import { analyticsWorkbook } from './analytics-xlsx';

@Controller('commerce-analytics')
@UseGuards(AuthGuard,RolesGuard)
@Roles('admin','employee')
export class CommerceAnalyticsController {
  constructor(private readonly service:CommerceAnalyticsService){}
  @Get() @Header('Cache-Control','no-store')
  report(@Query() q:Record<string,unknown>,@Req() req:AuthenticatedRequest){return this.service.report(parseAnalyticsFilters(q),req.user.role==='admin');}
  @Get('export') @Header('Cache-Control','no-store') @Header('X-Content-Type-Options','nosniff')
  async export(@Query() q:Record<string,unknown>,@Req() req:AuthenticatedRequest){
    const f=parseAnalyticsFilters(q),r=await this.service.report(f,req.user.role==='admin');
    return new StreamableFile(analyticsWorkbook(r),{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',disposition:'attachment; filename="KORA-Commerce-'+f.from+'-'+f.to+'.xlsx"'});
  }
  @Get('costs') @Roles('admin') @Header('Cache-Control','no-store')
  costs(){return this.service.settings();}
  @Post('costs') @Roles('admin') @Header('Cache-Control','no-store')
  configure(@Body() raw:unknown,@Req() req:AuthenticatedRequest){return this.service.configure(raw,req.user.sub);}
}
