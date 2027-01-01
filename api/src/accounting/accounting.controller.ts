import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  Body,
  Query,
  UseGuards,
  ParseIntPipe,
  GoneException,
  Req,
} from '@nestjs/common';
import { AccountingService } from './accounting.service';
import { JournalWorkflowService } from './journal-workflow.service';
import type { AuthenticatedRequest } from '../auth/interfaces/authenticated-request.interface';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { AuthGuard } from '../auth/auth.guard';
import { CreateAccountingAccountDto } from './dto/create-accounting-account.dto';
import { UpdateAccountingAccountDto } from './dto/update-accounting-account.dto';
import { CreateJournalEntryDto } from './dto/create-journal-entry.dto';
import { CreateExchangeRateDto } from './dto/create-exchange-rate.dto';

@Controller('accounting')
@UseGuards(AuthGuard, RolesGuard)
@Roles('admin', 'employee', 'accountant')
export class AccountingController {
  constructor(
    private readonly accountingService: AccountingService,
    private readonly journalWorkflow: JournalWorkflowService,
  ) {}

  // --- Accounts ---
  @Post('accounts')
  createAccount(@Body() dto: CreateAccountingAccountDto) {
    return this.accountingService.createAccount(dto);
  }

  @Put('accounts/:id')
  updateAccount(
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: UpdateAccountingAccountDto,
  ) {
    return this.accountingService.updateAccount(id, dto);
  }

  @Get('accounts')
  findAllAccounts(
    @Query('type') type?: string,
    @Query('codes') codes?: string,
  ) {
    return this.accountingService.findAllAccounts(type, codes);
  }

  @Get('accounts/tree')
  findAccountTree() {
    return this.accountingService.findAccountTree();
  }

  @Get('accounts/:id')
  findAccountById(@Param('id', ParseIntPipe) id: number) {
    return this.accountingService.findAccountById(id);
  }

  // --- Exchange Rates ---
  @Post('exchange-rates')
  createExchangeRate(@Body() dto: CreateExchangeRateDto) {
    return this.accountingService.createExchangeRate(dto);
  }

  @Get('exchange-rates/rate')
  getExchangeRate(
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('date') date: string,
  ) {
    return this.accountingService.getExchangeRate(from, to, date);
  }

  // --- Journal Entries ---
  @Post('journal-entries')
  createJournalEntry(@Body() _dto: CreateJournalEntryDto) {
    throw new GoneException('Legacy manual journal posting is disabled. Use /accounting/manual-journals/drafts and the approval workflow.');
  }

  @Get('journal-entries')
  findAllJournalEntries(@Req() req: AuthenticatedRequest) {
    return this.journalWorkflow.listVisible(req.user.sub);
  }

  @Get('journal-entries/:id')
  findJournalEntryById(
    @Param('id', ParseIntPipe) id: number,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.journalWorkflow.getVisible(id, req.user.sub);
  }
}
