import { Body, Controller, Get, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../../auth/auth.guard';
import { Roles } from '../../auth/roles.decorator';
import { RolesGuard } from '../../auth/roles.guard';
import { ScoutImportInput, ScoutSettingsInput } from './scout.dto';
import { ScoutService } from './scout.service';

@Controller('marketing/scout')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin')
export class ScoutController {
  constructor(private readonly service: ScoutService) {}
  @Get() snapshot() { return this.service.snapshot(); }
  @Put('settings') settings(@Body() input: ScoutSettingsInput) { return this.service.updateSettings(input); }
  @Post('runs') start() { return this.service.start(); }
  @Post('candidates/:id/import') importCandidate(@Param('id', ParseIntPipe) id: number, @Body() input: ScoutImportInput) {
    return this.service.importCandidate(id, input);
  }
  @Post('candidates/:id/dismiss') dismiss(@Param('id', ParseIntPipe) id: number) { return this.service.dismiss(id); }
}
