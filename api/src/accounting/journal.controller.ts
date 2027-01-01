import {
  Controller,
  Get,
  Post,
  Param,
  Body,
  Query,
  UseGuards,
  ParseIntPipe,
  GoneException,
} from '@nestjs/common';
import { JournalService } from './journal.service';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { AuthGuard } from '../auth/auth.guard';
import { CreateJournalEntryDto } from './dto/create-journal-entry.dto';
import { CreatePOPaymentEntryDto } from './dto/create-po-payment-entry.dto';
import { CreatePOReceiptEntryDto } from './dto/create-po-receipt-entry.dto';

@Controller('accounting/journal')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin', 'employee', 'accountant')
export class JournalController {
  constructor(private readonly journalService: JournalService) {}

  @Post('manual')
  createManualEntry(@Body() _dto: CreateJournalEntryDto) {
    throw new GoneException('Legacy manual journal posting is disabled. Use /accounting/manual-journals/drafts and the approval workflow.');
  }

  @Post('po-payment')
  createPOPaymentEntry(@Body() dto: CreatePOPaymentEntryDto) {
    return this.journalService.createPOPaymentEntry(
      dto.poId,
      dto.amount,
      dto.currency,
      dto.exchangeRate,
      dto.bankAccountId,
    );
  }

  @Post('po-receipt')
  createPOReceiptEntry(@Body() dto: CreatePOReceiptEntryDto) {
    return this.journalService.createPOReceiptEntry(
      dto.poId,
      dto.amount,
      dto.currency,
      dto.exchangeRate,
    );
  }

  @Get('balance/:accountId')
  getAccountBalance(
    @Param('accountId', ParseIntPipe) accountId: number,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.journalService.getAccountBalance(accountId, startDate, endDate);
  }

  @Get('ledger/:accountId')
  getLedger(
    @Param('accountId', ParseIntPipe) accountId: number,
    @Query('startDate') startDate?: string,
    @Query('endDate') endDate?: string,
  ) {
    return this.journalService.getLedger(accountId, startDate, endDate);
  }
}
