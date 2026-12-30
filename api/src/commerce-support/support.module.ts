import {Module} from '@nestjs/common';
import {CustomerModule} from '../commerce-customers/customer.module';
import {StorefrontModule} from '../storefront/storefront.module';
import {GuestSupportController,AccountSupportController,StaffSupportController} from './support.controller';
import {SupportService} from './support.service';
import {SupportNotification} from './support-notification';
@Module({imports:[CustomerModule,StorefrontModule],controllers:[GuestSupportController,AccountSupportController,StaffSupportController],providers:[SupportService,SupportNotification]})
export class SupportModule{}
