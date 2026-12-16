import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CommerceGroupsService } from './commerce-groups.service';

@Controller('product-groups')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin', 'employee')
export class CommerceGroupsController {
  constructor(private readonly groups: CommerceGroupsService) {}

  @Get() list() { return this.groups.list(); }
  @Get('candidates') candidates() { return this.groups.candidates(); }
  @Get('for-product/:productId') forProduct(@Param('productId', ParseIntPipe) productId: number) {
    return this.groups.forProduct(productId);
  }
  @Get(':groupId') detail(@Param('groupId', ParseIntPipe) groupId: number) { return this.groups.detail(groupId); }
  @Post() create(@Body() body: unknown) { return this.groups.create(body); }
  @Put(':groupId') rename(@Param('groupId', ParseIntPipe) groupId: number, @Body() body: unknown) {
    return this.groups.rename(groupId, body);
  }
  @Put(':groupId/variants/:productId')
  setVariant(@Param('groupId', ParseIntPipe) groupId: number, @Param('productId', ParseIntPipe) productId: number, @Body() body: unknown) {
    return this.groups.setVariant(groupId, productId, body);
  }
  @Delete(':groupId/variants/:productId')
  @HttpCode(204)
  detach(@Param('groupId', ParseIntPipe) groupId: number, @Param('productId', ParseIntPipe) productId: number) {
    return this.groups.detach(groupId, productId);
  }
}
