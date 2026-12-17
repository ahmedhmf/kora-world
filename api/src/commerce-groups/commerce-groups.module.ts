import { Module } from '@nestjs/common';
import { CommerceGroupsController } from './commerce-groups.controller';
import { CommerceGroupsService } from './commerce-groups.service';

@Module({
  controllers: [CommerceGroupsController],
  providers: [CommerceGroupsService],
  exports: [CommerceGroupsService],
})
export class CommerceGroupsModule {}
