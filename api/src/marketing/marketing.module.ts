import { CommandCenterController } from './command-center/command-center.controller';
import { CommandCenterService } from './command-center/command-center.service';
import { AffiliateController } from './affiliates/affiliate.controller';
import { AffiliateService } from './affiliates/affiliate.service';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { Influencer, InfluencerProfile } from './influencer.entity';
import { InfluencersController } from './influencers.controller';
import { ScoutController } from './scout/scout.controller';
import { ScoutProviders } from './scout/scout-provider';
import { ScoutService } from './scout/scout.service';
import { QualificationController } from './qualification/qualification.controller';
import { QualificationService } from './qualification/qualification.service';
import { WarehouseModule } from '../warehouse/warehouse.module';
import { CampaignController } from './campaigns/campaign.controller';
import { CampaignService } from './campaigns/campaign.service';
import { InfluencersService } from './influencers.service';

@Module({
  imports: [AuthModule, WarehouseModule, TypeOrmModule.forFeature([Influencer, InfluencerProfile])],
  controllers: [CommandCenterController, AffiliateController, InfluencersController, ScoutController, QualificationController, CampaignController],
  providers: [CommandCenterService, AffiliateService, InfluencersService, ScoutProviders, ScoutService, QualificationService, CampaignService],
  exports: [InfluencersService],
})
export class MarketingModule {}
