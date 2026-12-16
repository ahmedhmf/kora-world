import { Module } from '@nestjs/common';
import { CommercePricingController } from './commerce-pricing.controller';
import { CommercePricingService } from './commerce-pricing.service';

@Module({
  controllers: [CommercePricingController],
  providers: [CommercePricingService],
  exports: [CommercePricingService],
})
export class CommercePricingModule {}
