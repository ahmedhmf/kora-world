import {Module} from '@nestjs/common';
import {ReturnsService} from './returns.service';
import {ReturnsController,GuestReturnsController} from './returns.controller';
import {ReturnNotification} from './return-notification';
@Module({controllers:[ReturnsController,GuestReturnsController],providers:[ReturnsService,ReturnNotification],exports:[ReturnsService]})
export class ReturnsModule{}
