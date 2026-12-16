import { Module } from '@nestjs/common';
import { CommerceListingsController } from './commerce-listings.controller';
import { CommerceListingsService } from './commerce-listings.service';

@Module({ controllers: [CommerceListingsController], providers: [CommerceListingsService], exports: [CommerceListingsService] })
export class CommerceListingsModule {}
