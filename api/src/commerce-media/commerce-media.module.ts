import { Module } from '@nestjs/common';
import { CommerceMediaController } from './commerce-media.controller';
import { CommerceMediaService } from './commerce-media.service';
@Module({controllers:[CommerceMediaController],providers:[CommerceMediaService]})
export class CommerceMediaModule {}
