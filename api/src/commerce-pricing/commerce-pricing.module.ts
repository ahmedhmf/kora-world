import { Module } from '@nestjs/common';
import { CommercePricingController } from './commerce-pricing.controller';
import { CommercePricingService } from './commerce-pricing.service';
import { B2bPricingController } from './b2b-pricing.controller';
import { B2bPricingService } from './b2b-pricing.service';

@Module({
  controllers: [CommercePricingController, B2bPricingController],
  providers: [CommercePricingService, B2bPricingService],
  exports: [CommercePricingService, B2bPricingService],
})
export class CommercePricingModule {}
