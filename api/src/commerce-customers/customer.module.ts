import {Module} from '@nestjs/common';
import {StorefrontModule} from '../storefront/storefront.module';
import {ReturnsModule} from '../commerce-returns/returns.module';
import {CustomerController,StaffCustomerController} from './customer.controller';
import {CustomerService} from './customer.service';
import {CustomerNotification} from './customer-notification';
@Module({imports:[StorefrontModule,ReturnsModule],controllers:[CustomerController,StaffCustomerController],providers:[CustomerService,CustomerNotification],exports:[CustomerService]})
export class CustomerModule{}
