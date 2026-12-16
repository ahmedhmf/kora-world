import { BadRequestException, Body, Controller, Delete, Get, Param, ParseIntPipe, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { DashboardPerformanceService } from './dashboard-performance.service';
import { DashboardService } from './dashboard.service';

@Controller('dashboard')
@UseGuards(AuthGuard)
export class DashboardController {
  constructor(private readonly service: DashboardService, private readonly performance: DashboardPerformanceService) {}

  @Get()
  overview(@Req() req: AuthenticatedRequest, @Query('month') month: string) {
    if (typeof month !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) {
      throw new BadRequestException('month must be YYYY-MM');
    }
    return this.service.overview(req.user, month);
  }
  @Get('performance')
  salesPerformance(@Req() req: AuthenticatedRequest, @Query('month') month: string, @Query('period') period: string) {
    return this.performance.overview(req.user, month, period);
  }
  @Put('targets')
  saveTarget(@Req() req: AuthenticatedRequest, @Body() body: unknown) {
    return this.performance.saveTarget(req.user, body);
  }
  @Delete('targets/:id')
  deleteTarget(@Req() req: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.performance.deleteTarget(req.user, id);
  }
}
