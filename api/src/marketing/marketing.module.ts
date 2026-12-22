import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { Influencer, InfluencerProfile } from './influencer.entity';
import { InfluencersController } from './influencers.controller';
import { ScoutController } from './scout/scout.controller';
import { ScoutProviders } from './scout/scout-provider';
import { ScoutService } from './scout/scout.service';
import { InfluencersService } from './influencers.service';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([Influencer, InfluencerProfile])],
  controllers: [InfluencersController, ScoutController],
  providers: [InfluencersService, ScoutProviders, ScoutService],
  exports: [InfluencersService],
})
export class MarketingModule {}
