import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { Roles } from '../auth/roles.decorator';
import { RolesGuard } from '../auth/roles.guard';
import { InfluencerInput, InfluencerQuery } from './influencer.dto';
import { InfluencersService } from './influencers.service';

@Controller('marketing/influencers')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin', 'employee')
export class InfluencersController {
  constructor(private readonly service: InfluencersService) {}

  @Get()
  findAll(@Query() query: InfluencerQuery) {
    return this.service.findAll(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseIntPipe) id: number) {
    return this.service.findOne(id);
  }

  @Post()
  create(@Body() dto: InfluencerInput) {
    return this.service.save(dto);
  }

  @Put(':id')
  update(@Param('id', ParseIntPipe) id: number, @Body() dto: InfluencerInput) {
    return this.service.save(dto, id);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.service.remove(id);
  }
}
