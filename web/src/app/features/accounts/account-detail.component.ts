import { Component, inject, OnInit, signal, effect } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/services/api.service';
import { AccountsStore } from '../../store/accounts.store';
import { PurchaseOrdersStore } from '../../store/purchase-orders.store';
import { B2BAccount, AccountStatus } from '../../core/models/account.model';
import { DialogService } from '../../core/services/dialog.service';
import { AuthService } from '../../core/services/auth.service';

import { FormsModule } from '@angular/forms';
import { LucideAngularModule } from 'lucide-angular';
import { CustomerReturnsComponent } from './customer-returns.component';
import { Product } from '../../core/models/product.model';

@Component({
  selector: 'app-account-detail',
  standalone: true,
  imports: [CommonModule, RouterLink, FormsModule, LucideAngularModule, CustomerReturnsComponent],
  templateUrl: './account-detail.component.html',
})
export class AccountDetailComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly store = inject(AccountsStore);
  readonly poStore = inject(PurchaseOrdersStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly dialogService = inject(DialogService);
  readonly authService = inject(AuthService);

  account = signal<B2BAccount | null>(null);
  loading = signal(false);
  error = signal<string | null>(null);

  activeTab = signal<'overview' | 'details' | 'forecasts' | 'inventory' | 'sales' | 'financials'>('overview');
  readonly workspaceTabs: Array<{id: 'overview' | 'details' | 'forecasts' | 'inventory' | 'sales' | 'financials'; label: string}> = [{id:'overview',label:'Overview'},{id:'inventory',label:'Inventory'},{id:'sales',label:'Sales Reports'},{id:'financials',label:'Finance & Pricing'},{id:'forecasts',label:'Forecasts'},{id:'details',label:'Account Details'}];
  financeArea = signal<'summary' | 'pricing' | 'payments'>('summary');
  readonly financeAreas: Array<{id: 'summary' | 'pricing' | 'payments'; label: string}> = [{id:'summary',label:'Financial overview & statements'},{id:'payments',label:'Payments & reconciliation'},{id:'pricing',label:'Pricing agreements'}];
  selectWorkspaceTab(tab: 'overview' | 'details' | 'forecasts' | 'inventory' | 'sales' | 'financials'): void { if (tab === 'inventory') this.showInventory(); else if (tab === 'financials') this.showFinancials(); else if (tab === 'sales') { this.activeTab.set('sales'); this.loadInventory(); } else this.activeTab.set(tab); }
  overviewStockTotal(): number { return this.inventory().reduce((sum, item) => sum + Number(item.quantity || 0), 0); }
  overviewDraftCount(): number { return this.salesReports().filter(report => report.status === 'draft').length; }
  refreshWorkspaceOverview(): void { this.loadInventory(); this.refreshBalance(); }

  inventory = signal<Array<{
    productId: number; articleNumber: string; productName: string; quantity: number;
    deliveries: Array<{ noteId: number; noteNumber: string; deliveryDate: string; quantity: number }>;
  }>>([]);
  inventoryError = signal('');
  statementFrom = new Date(new Date().getFullYear(), new Date().getMonth(), 1).toLocaleDateString('en-CA');
  statementTo = new Date().toLocaleDateString('en-CA');
  statementCurrency = '';
  statementPreview = signal<any | null>(null);
  statementHistory = signal<any[]>([]);
  statementError = signal('');
  statementBusy = signal(false);

  loadStatements(): void {
    const acct = this.account();
    if (!acct) return;
    this.api.getCustomerStatements(acct.id).subscribe({
      next: rows => this.statementHistory.set(rows),
      error: () => this.statementError.set('Could not load saved statements'),
    });
  }

  previewStatement(): void {
    const acct = this.account();
    if (!acct) return;
    this.statementBusy.set(true); this.statementError.set('');
    this.api.previewCustomerStatement(acct.id, this.statementFrom, this.statementTo, this.statementCurrency || undefined).subscribe({
      next: result => { this.statementPreview.set(result); this.statementBusy.set(false); },
      error: err => { this.statementError.set(err.error?.message || 'Statement preview failed'); this.statementBusy.set(false); },
    });
  }

  saveStatement(): void {
    const acct = this.account();
    if (!acct) return;
    this.statementBusy.set(true); this.statementError.set('');
    this.api.saveCustomerStatement(acct.id, {
      from: this.statementFrom, to: this.statementTo, currency: this.statementCurrency || undefined,
    }).subscribe({
      next: saved => { this.statementPreview.set(saved.snapshot); this.statementBusy.set(false); this.loadStatements(); },
      error: err => { this.statementError.set(err.error?.message || 'Could not save statement'); this.statementBusy.set(false); },
    });
  }

  viewSavedStatement(id: number): void {
    const acct = this.account();
    if (!acct) return;
    this.api.getSavedCustomerStatement(acct.id, id).subscribe({
      next: saved => this.statementPreview.set(saved.snapshot),
      error: () => this.statementError.set('Could not open saved statement'),
    });
  }

  async printStatement(): Promise<void> {
    const data = this.statementPreview();
    if (!data) return;
    this.statementBusy.set(true);
    this.statementError.set('');
    try {
      const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
      // Angular copies web/public verbatim to the site's root.
      const response = await fetch('/assets/kora-stationery.pdf');
      if (!response.ok) throw new Error('KORA stationery not found at /assets/kora-stationery.pdf');
      const templateBytes = await response.arrayBuffer();
      const template = await PDFDocument.load(templateBytes);
      if (template.getPageCount() < 1) throw new Error('KORA stationery PDF has no pages');
      const output = await PDFDocument.create();
      const regular = await output.embedFont(StandardFonts.Helvetica);
      const bold = await output.embedFont(StandardFonts.HelveticaBold);
      const black = rgb(0.12, 0.12, 0.12);
      const grey = rgb(0.37, 0.37, 0.37);
      const [templatePage] = await output.copyPages(template, [0]);
      const pageWidth = templatePage.getWidth();
      const pageHeight = templatePage.getHeight();
      // Margins are proportional to the original branded page so the KORA
      // border, top logo and black footer remain unobstructed.
      const left = pageWidth * 0.095;
      const right = pageWidth * 0.905;
      const top = pageHeight * 0.915;
      const bottom = pageHeight * 0.095;
      const available = right - left;
      let page = templatePage;
      output.addPage(page);
      let y = top;
      let pageNumber = 1;

      // Helvetica's built-in encoding is WinAnsi; replace unsupported glyphs
      // rather than silently producing a corrupt PDF for customer text.
      const safe = (v: unknown): string => String(v ?? '').replace(/[^\\x20-\\x7E\\xA0-\\xFF]/g, '?');
      const width = (v: string, size: number, isBold = false) =>
        (isBold ? bold : regular).widthOfTextAtSize(safe(v), size);
      const fit = (v: unknown, max: number, size = 9, isBold = false): string => {
        let value = safe(v);
        if (width(value, size, isBold) <= max) return value;
        while (value.length && width(value + '...', size, isBold) > max) value = value.slice(0, -1);
        return value + '...';
      };
      const draw = (v: unknown, x: number, atY: number, size = 9, isBold = false, color = black) => {
        page.drawText(safe(v), { x, y: atY, size, font: isBold ? bold : regular, color });
      };
      const rightText = (v: unknown, x: number, atY: number, size = 9, isBold = false) => {
        const value = safe(v);
        draw(value, x - width(value, size, isBold), atY, size, isBold);
      };
      const newPage = async () => {
        const [copied] = await output.copyPages(template, [0]);
        page = copied;
        output.addPage(page);
        pageNumber++;
        y = top;
        draw('CUSTOMER ACCOUNT STATEMENT (continued)', left, y, 11, true);
        rightText('Page ' + pageNumber, right, y, 8);
        y -= 30;
      };
      const ensureSpace = async (height: number) => {
        if (y - height < bottom) await newPage();
      };
      const line = () => {
        page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.6, color: grey });
        y -= 13;
      };
      draw('CUSTOMER ACCOUNT STATEMENT', left, y, 15, true);
      rightText('Page ' + pageNumber, right, y, 8);
      y -= 26;
      draw(fit(data.customer?.companyName, available, 11, true), left, y, 11, true);
      y -= 16;
      const address = [data.customer?.billingStreet, data.customer?.billingZip, data.customer?.billingCity,
        data.customer?.billingCountry].filter(Boolean).join(', ');
      if (address) { draw(fit(address, available, 9), left, y, 9); y -= 15; }
      draw('Account: ' + safe(data.customer?.accountNumber || data.accountId), left, y);
      y -= 16;
      draw('Period: ' + safe(data.periodFrom) + ' to ' + safe(data.periodTo), left, y);
      rightText('Currency: ' + safe(data.currency), right, y);
      y -= 19;
      line();
      draw('Opening balance', left, y, 10, true);
      rightText(safe(data.openingBalance) + ' ' + safe(data.currency), right, y, 10, true);
      y -= 22;

      const cols = {
        date: left, reference: left + available * 0.18,
        type: left + available * 0.57, amount: left + available * 0.83, balance: right,
      };
      const tableHeader = () => {
        draw('Date', cols.date, y, 8, true);
        draw('Reference', cols.reference, y, 8, true);
        draw('Type', cols.type, y, 8, true);
        rightText('Amount', cols.amount, y, 8, true);
        rightText('Balance', cols.balance, y, 8, true);
        y -= 10;
        line();
      };
      await ensureSpace(40);
      tableHeader();
      for (const item of data.transactions || []) {
        if (y - 24 < bottom) { await newPage(); tableHeader(); }
        draw(fit(item.date, available * 0.17, 8), cols.date, y, 8);
        draw(fit(item.reference, available * 0.37, 8), cols.reference, y, 8);
        draw(fit(item.type, available * 0.18, 8), cols.type, y, 8);
        rightText(item.amount, cols.amount, y, 8);
        rightText(item.runningBalance, cols.balance, y, 8);
        y -= 19;
      }
      await ensureSpace(90);
      line();
      draw('Charges', left, y);
      rightText(data.charges + ' ' + data.currency, right, y);
      y -= 16;
      draw('Credits', left, y);
      rightText(data.credits + ' ' + data.currency, right, y);
      y -= 18;
      draw('CLOSING BALANCE', left, y, 11, true);
      rightText(data.closingBalance + ' ' + data.currency, right, y, 11, true);
      y -= 21;
      draw('Unallocated customer credit', left, y, 9);
      rightText((data.unallocatedCredit || '0.00') + ' ' + data.currency, right, y, 9);
      y -= 17;
      draw('Net exposure after credit', left, y, 9, true);
      rightText((data.netExposure || data.closingBalance) + ' ' + data.currency, right, y, 9, true);
      y -= 28;
      if (data.overdue?.length) {
        await ensureSpace(40);
        draw('OVERDUE SETTLEMENTS', left, y, 10, true);
        y -= 18;
        for (const item of data.overdue) {
          await ensureSpace(19);
          draw(fit(item.reference + ' | Due ' + item.dueDate + ' | ' + item.daysOverdue +
            ' days overdue', available * 0.76, 8), left, y, 8);
          rightText(item.outstanding + ' ' + data.currency, right, y, 8);
          y -= 17;
        }
      }
      const bytes = await output.save();
      const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'KORA-Statement-' + data.accountId + '-' + data.periodFrom + '-to-' + data.periodTo + '.pdf';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      this.statementError.set(err instanceof Error ? err.message : 'Could not generate branded statement PDF');
    } finally {
      this.statementBusy.set(false);
    }
  }

  pricingRules = signal<any[]>([]);
  financialOverview = signal<any | null>(null);
  balanceLoading = signal(false);
  balanceError = signal(false);
  private balanceRequest = 0;
  financialError = signal('');
  financialSuccess = signal('');
  financialBusy = signal(false);
  editingPricingRuleId: number | null = null;
  pricingProductId = 0;
  pricingKind = 'customer_fixed';
  pricingUnitPrice = '';
  pricingCommission = '20';
  pricingRetailPrice = '';
  pricingEffectiveFrom = new Date().toISOString().slice(0, 10);
  pricingEffectiveTo = '';
  paymentAmount = '';
  paymentDate = new Date().toISOString().slice(0, 10);
  paymentReference = '';
  paymentMethod = 'bank_transfer';
  allocationPaymentId = 0;
  allocationSettlementId = 0;
  allocationAmount = '';
  stockCorrectionOpen = signal(false);
  closeStockCorrection(): void { if (!this.salesBusy()) this.stockCorrectionOpen.set(false); }
  pricingEntryOpen = signal(false);
  openPricingEntry(): void { this.cancelPricingEdit(); this.pricingEntryOpen.set(true); }
  closePricingEntry(): void { if (!this.financialBusy()) this.pricingEntryOpen.set(false); }
  paymentEntryOpen = signal(false);
  closePaymentEntry(): void { if (!this.financialBusy()) this.paymentEntryOpen.set(false); }
  salesEntryOpen = signal(false);
  salesWizardStep = signal(1);
  readonly salesWizardLabels = ['Period & PDF', 'Products', 'Review', 'Save draft'];
  salesProductLabel(id: number): string { const product = this.inventory().find(p => p.productId === Number(id)); return product ? product.articleNumber + ' — ' + product.productName : 'Select product'; }
  salesWizardBack(): void { this.salesError.set(''); if (this.salesWizardStep() === 1) this.closeSalesEntry(); else this.salesWizardStep.update(step => step - 1); }
  salesWizardNext(): void {
    this.salesError.set('');
    if (this.salesWizardStep() === 1 && (!this.isoWeekDates(Number(this.salesYear), Number(this.salesWeek)) || !this.salesFile)) { this.salesError.set('Select a valid ISO week and year and attach a PDF under 15 MB.'); return; }
    if (this.salesWizardStep() === 2 && (!this.salesItems.length || this.salesItems.some(i => !i.productId || !Number.isInteger(Number(i.quantity)) || Number(i.quantity) < 1 || Number(i.quantity) > this.salesAvailableQuantity(i.productId)) || new Set(this.salesItems.map(i => Number(i.productId))).size !== this.salesItems.length)) { this.salesError.set('Select unique products with positive whole-number quantities that do not exceed available stock.'); return; }
    if (this.salesWizardStep() < 4) this.salesWizardStep.update(step => step + 1);
  }
  openSalesEntry(): void { this.salesError.set(''); this.salesWizardStep.set(1); this.salesEntryOpen.set(true); }
  closeSalesEntry(): void { if (!this.salesBusy()) this.salesEntryOpen.set(false); }
  salesProductSearch = '';
  matchesSalesSearch(article: string, name: string): boolean { return (article + ' ' + name).toLowerCase().includes(this.salesProductSearch.trim().toLowerCase()); }
  salesAvailableQuantity(id: number): number { return this.inventory().find(p => p.productId === Number(id))?.quantity ?? 0; }
  salesTotalQuantity(): number { return this.salesItems.reduce((sum, item) => sum + (Number(item.quantity) > 0 ? Number(item.quantity) : 0), 0); }
  allocationAvailable(fin: any): number { return Number(fin.payments?.find((p: any) => p.id === Number(this.allocationPaymentId))?.unallocated ?? 0); }
  allocationOutstanding(fin: any): number { return Number(fin.settlements?.find((s: any) => s.id === Number(this.allocationSettlementId) && s.status === 'active')?.outstanding ?? 0); }
  allocationMaximum(fin: any): number { return Math.min(this.allocationAvailable(fin), this.allocationOutstanding(fin)); }
  validAllocation(fin: any): boolean { const amount = Number(this.allocationAmount); return !!this.allocationPaymentId && !!this.allocationSettlementId && this.allocationMaximum(fin) > 0 && Number.isFinite(amount) && amount > 0 && amount <= this.allocationMaximum(fin); }
  salesRetailPrices: Record<string, string> = {};
  editingRetailPrices: Record<string, string> = {};
  settlementPreview = signal<any | null>(null);

  showFinancials(): void { this.activeTab.set('financials'); this.loadFinancials(); this.loadStatements(); }
  loadFinancials(): void {
    const acct = this.account();
    if (!acct) return;
    this.financialError.set('');
    this.api.getCustomerPricing(acct.id).subscribe({
      next: rows => this.pricingRules.set(rows),
      error: () => this.financialError.set('Could not load pricing agreements'),
    });
    this.refreshBalance();
  }
  refreshBalance(): void {
    const acct = this.account();
    if (!acct) return;
    const request = ++this.balanceRequest;
    this.balanceLoading.set(true);
    this.balanceError.set(false);
    this.api.getCustomerFinancialOverview(acct.id).subscribe({
      next: data => {
        if (request !== this.balanceRequest || this.account()?.id !== acct.id) return;
        this.financialOverview.set(data);
        this.balanceLoading.set(false);
      },
      error: () => {
        if (request !== this.balanceRequest || this.account()?.id !== acct.id) return;
        this.financialOverview.set(null);
        this.balanceLoading.set(false);
        this.balanceError.set(true);
        this.financialError.set('Could not load financial balances');
      },
    });
  }
  pricingProductLabel(id: number): string {
    const product = this.allProducts().find(p => p.id === id);
    return product ? product.articleNumber + ' — ' + product.name : 'Product #' + id;
  }
  editPricingRule(rule: any): void {
    this.pricingEntryOpen.set(true);
    this.editingPricingRuleId = rule.id;
    this.pricingProductId = rule.productId;
    this.pricingKind = rule.kind;
    this.pricingUnitPrice = rule.unitPrice ?? '';
    this.pricingCommission = rule.commissionPercent ?? '20';
    this.pricingRetailPrice = rule.agreedRetailPrice ?? '';
    this.pricingEffectiveFrom = rule.effectiveFrom;
    this.pricingEffectiveTo = rule.effectiveTo ?? '';
    this.financialError.set('');
    this.financialSuccess.set('');
  }
  cancelPricingEdit(): void {
    this.editingPricingRuleId = null;
    this.pricingProductId = 0;
    this.pricingKind = 'customer_fixed';
    this.pricingUnitPrice = '';
    this.pricingCommission = '20';
    this.pricingRetailPrice = '';
    this.pricingEffectiveFrom = new Date().toISOString().slice(0, 10);
    this.pricingEffectiveTo = '';
  }
  addPricingRule(): void {
    const acct = this.account();
    if (!acct || !this.pricingProductId) { this.financialError.set('Select a product'); return; }
    this.financialBusy.set(true); this.financialError.set('');
    const dto = {
      productId: Number(this.pricingProductId), kind: this.pricingKind,
      unitPrice: this.pricingUnitPrice, commissionPercent: this.pricingCommission,
      agreedRetailPrice: this.pricingRetailPrice, effectiveFrom: this.pricingEffectiveFrom,
      effectiveTo: this.pricingEffectiveTo || undefined,
    };
    const request = this.editingPricingRuleId === null ? this.api.addCustomerPricing(acct.id, dto) : this.api.updateCustomerPricing(acct.id, this.editingPricingRuleId, dto);
    request.subscribe({
      next: () => { this.financialBusy.set(false); this.cancelPricingEdit(); this.financialSuccess.set('Pricing agreement saved'); this.pricingEntryOpen.set(false); this.loadFinancials(); },
      error: err => { this.financialBusy.set(false); this.financialError.set(err.error?.message || 'Could not save pricing agreement'); },
    });
  }
  recordPayment(): void {
    const acct = this.account();
    if (!acct) return;
    this.financialBusy.set(true); this.financialError.set('');
    this.api.recordCustomerPayment(acct.id, {
      amount: this.paymentAmount, paymentDate: this.paymentDate,
      reference: this.paymentReference, method: this.paymentMethod,
    }).subscribe({
      next: () => { this.financialBusy.set(false); this.paymentAmount = ''; this.paymentReference = ''; this.financialSuccess.set('Payment recorded; allocate it to a settlement below'); this.paymentEntryOpen.set(false); this.loadFinancials(); },
      error: err => { this.financialBusy.set(false); this.financialError.set(err.error?.message || 'Could not record payment'); },
    });
  }
  allocatePayment(): void {
    const acct = this.account();
    if (!acct) return;
    this.financialBusy.set(true); this.financialError.set('');
    this.api.allocateCustomerPayment(acct.id, {
      paymentId: Number(this.allocationPaymentId), settlementId: Number(this.allocationSettlementId),
      amount: this.allocationAmount,
    }).subscribe({
      next: () => { this.financialBusy.set(false); this.allocationAmount = ''; this.financialSuccess.set('Payment allocated'); this.loadFinancials(); },
      error: err => { this.financialBusy.set(false); this.financialError.set(err.error?.message || 'Could not allocate payment'); },
    });
  }
  previewReport(report: any): void {
    this.salesError.set('');
    this.api.previewSalesSettlement(report.id).subscribe({
      next: result => this.settlementPreview.set({ reportId: report.id, ...result }),
      error: err => this.salesError.set(err.error?.message || 'Cannot calculate settlement; check pricing agreements and retail prices'),
    });
  }

  salesReports = signal<any[]>([]);
  adjustments = signal<any[]>([]);
  correctionProductId = 0;
  correctionQuantity = -1;
  correctionReason = 'stocktake';
  correctionNotes = '';
  editingReportId: number | null = null;
  editingItems: Array<{ productId: number; quantity: number }> = [];
  editingRemarks = '';
  canManageInventory(permission: import('../../core/models/permissions').Permission = 'warehouseModify'): boolean {
    return ['admin', 'employee'].includes(this.authService.currentUser()?.role || '') || this.authService.hasPermission(permission);
  }

  startEditReport(report: any): void {
    this.editingReportId = report.id;
    this.editingItems = report.items.map((item: any) => ({ productId: item.productId, quantity: item.quantity }));
    this.editingRemarks = report.remarks || '';
    this.editingRetailPrices = { ...(report.retailPrices || {}) };
  }

  saveEditedReport(): void {
    if (!this.editingReportId || !this.editingItems.length ||
      this.editingItems.some(i => !i.productId || !Number.isInteger(Number(i.quantity)) || Number(i.quantity) < 1) ||
      new Set(this.editingItems.map(i => i.productId)).size !== this.editingItems.length) {
      this.salesError.set('Enter unique products with positive quantities');
      return;
    }
    this.salesBusy.set(true); this.salesError.set('');
    this.api.updateWeeklySalesDraft(this.editingReportId, {
      items: this.editingItems.map(i => ({ productId: Number(i.productId), quantity: Number(i.quantity) })),
      remarks: this.editingRemarks, retailPrices: this.editingRetailPrices,
    }).subscribe({
      next: () => { this.salesBusy.set(false); this.editingReportId = null; this.salesSuccess.set('Draft updated'); this.loadInventory(); },
      error: err => { this.salesBusy.set(false); this.salesError.set(err.error?.message || 'Could not update draft'); },
    });
  }

  async cancelReport(report: any): Promise<void> {
    const reason = window.prompt('Reason for cancelling this report (required):');
    if (!reason?.trim()) return;
    const ok = await this.dialogService.confirm('Cancel sales report',
      'Cancel this report? If it was approved, its deducted stock will be restored. The report stays in history.');
    if (!ok) return;
    this.salesBusy.set(true); this.salesError.set('');
    this.api.cancelWeeklySalesReport(report.id, reason.trim()).subscribe({
      next: () => { this.salesBusy.set(false); this.salesSuccess.set('Report cancelled'); this.loadInventory(); this.refreshBalance(); },
      error: err => { this.salesBusy.set(false); this.salesError.set(err.error?.message || 'Could not cancel report'); },
    });
  }

  async saveCorrection(): Promise<void> {
    if (this.correctionReason === 'return') { this.salesError.set('Use Customer returns to warehouse below for physical returns.'); return; }
    const acct = this.account();
    if (!acct || !this.correctionProductId || !Number.isInteger(Number(this.correctionQuantity)) ||
      !Number(this.correctionQuantity) || !this.correctionNotes.trim()) {
      this.salesError.set('Select product, non-zero whole-number adjustment and explanation');
      return;
    }
    const ok = await this.dialogService.confirm('Confirm inventory correction',
      'Apply this inventory adjustment? It will be permanently recorded in the audit history.');
    if (!ok) return;
    this.salesBusy.set(true); this.salesError.set('');
    this.api.createInventoryAdjustment(acct.id, {
      productId: Number(this.correctionProductId), quantity: Number(this.correctionQuantity),
      reason: this.correctionReason, notes: this.correctionNotes.trim(),
    }).subscribe({
      next: () => { this.salesBusy.set(false); this.correctionNotes = ''; this.salesSuccess.set('Stock correction recorded'); this.stockCorrectionOpen.set(false); this.loadInventory(); },
      error: err => { this.salesBusy.set(false); this.salesError.set(err.error?.message || 'Could not record correction'); },
    });
  }
  salesError = signal('');
  salesSuccess = signal('');
  salesBusy = signal(false);
  salesFile: File | null = null;
  salesYear = this.currentIsoYear();

  private currentIsoYear(): number {
    const date = new Date();
    const utc = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    utc.setUTCDate(utc.getUTCDate() + 4 - (utc.getUTCDay() || 7));
    return utc.getUTCFullYear();
  }
  salesWeek = this.currentIsoWeek();

  private currentIsoWeek(): number {
    const now = new Date();
    const date = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
    date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    return Math.ceil((((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  }

  reportWeekLabel(weekStart: string): string {
    const date = new Date(weekStart + 'T00:00:00Z');
    if (Number.isNaN(date.getTime())) return weekStart;
    date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
    const year = date.getUTCFullYear();
    const first = new Date(Date.UTC(year, 0, 1));
    const week = Math.ceil(((date.getTime() - first.getTime()) / 86400000 + 1) / 7);
    return 'Week ' + week + ' / ' + year;
  }

  private isoWeekDates(year: number, week: number): { weekStart: string; weekEnd: string } | null {
    if (!Number.isInteger(year) || year < 2000 || year > 2100 || !Number.isInteger(week) || week < 1 || week > 53) return null;
    const jan4 = new Date(Date.UTC(year, 0, 4));
    const monday = new Date(jan4);
    monday.setUTCDate(jan4.getUTCDate() - (jan4.getUTCDay() || 7) + 1 + (week - 1) * 7);
    const thursday = new Date(monday);
    thursday.setUTCDate(monday.getUTCDate() + 3);
    if (thursday.getUTCFullYear() !== year) return null;
    const sunday = new Date(monday);
    sunday.setUTCDate(monday.getUTCDate() + 6);
    return { weekStart: monday.toISOString().slice(0, 10), weekEnd: sunday.toISOString().slice(0, 10) };
  }
  salesRemarks = '';
  salesItems: Array<{ productId: number; quantity: number }> = [{ productId: 0, quantity: 1 }];

  selectSalesPdf(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] || null;
    this.salesFile = file && file.type === 'application/pdf' && file.size <= 15 * 1024 * 1024 ? file : null;
    if (file && !this.salesFile) this.salesError.set('Choose a PDF under 15 MB');
    else this.salesError.set('');
  }

  addSalesItem(): void { this.salesItems.push({ productId: 0, quantity: 1 }); }
  removeSalesItem(index: number): void { this.salesItems.splice(index, 1); }

  saveSalesDraft(): void {
    const acct = this.account();
    const period = this.isoWeekDates(Number(this.salesYear), Number(this.salesWeek));
    if (!acct || !this.salesFile || !period || !this.salesItems.length ||
      this.salesItems.some(i => !i.productId || !Number.isInteger(Number(i.quantity)) || Number(i.quantity) < 1) ||
      new Set(this.salesItems.map(i => i.productId)).size !== this.salesItems.length) {
      this.salesError.set('Provide a PDF, valid ISO work week and year, and unique products with positive quantities.');
      return;
    }
    this.salesBusy.set(true); this.salesError.set(''); this.salesSuccess.set('');
    this.api.uploadFile(this.salesFile).subscribe({
      next: uploaded => this.api.createWeeklySalesReport(acct.id, {
        weekStart: period!.weekStart, weekEnd: period!.weekEnd,
        filePath: uploaded.path, fileName: uploaded.name, remarks: this.salesRemarks, retailPrices: this.salesRetailPrices,
        items: this.salesItems.map(i => ({ productId: Number(i.productId), quantity: Number(i.quantity) })),
      }).subscribe({
        next: () => {
          this.salesBusy.set(false);
          this.salesRetailPrices = {};
          this.salesFile = null; this.salesRemarks = ''; this.salesItems = [{ productId: 0, quantity: 1 }];
          this.salesSuccess.set('Draft saved. Review and approve it to deduct inventory.');
          this.salesEntryOpen.set(false);
          this.loadInventory();
        },
        error: err => { this.salesBusy.set(false); this.salesError.set(err.error?.message || 'Could not save sales report'); },
      }),
      error: () => { this.salesBusy.set(false); this.salesError.set('PDF upload failed'); },
    });
  }

  async approveSalesReport(report: any): Promise<void> {
    if (this.salesBusy()) return;
    const ok = await this.dialogService.confirm('Approve weekly sales',
      'Approve this report and deduct its sold quantities from customer inventory? This action cannot be undone.');
    if (!ok) return;
    this.salesBusy.set(true); this.salesError.set(''); this.salesSuccess.set('');
    this.settlementPreview.set(null);
    this.api.approveWeeklySalesReport(report.id).subscribe({
      next: () => { this.salesBusy.set(false); this.salesSuccess.set('Report approved and inventory updated.'); this.loadInventory(); this.refreshBalance(); },
      error: err => { this.salesBusy.set(false); this.salesError.set(err.error?.message || 'Could not approve report'); },
    });
  }

  viewSalesPdf(report: any): void {
    this.api.downloadFile(report.filePath).subscribe({
      next: blob => {
        const url = URL.createObjectURL(blob);
        window.open(url, '_blank');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      },
      error: () => this.salesError.set('Could not open report PDF'),
    });
  }
  loadInventory(): void {
    const acct = this.account();
    if (!acct) return;
    this.inventoryError.set('');
    this.api.getInventoryAdjustments(acct.id).subscribe({
      next: rows => this.adjustments.set(rows),
      error: () => this.salesError.set('Could not load stock adjustments'),
    });
    this.api.getWeeklySalesReports(acct.id).subscribe({
      next: reports => this.salesReports.set(reports),
      error: () => this.salesError.set('Could not load weekly sales reports'),
    });
    this.api.getAccountInventory(acct.id).subscribe({
      next: rows => { this.inventory.set(rows); this.loadMovements(); },
      error: () => this.inventoryError.set('Could not load customer inventory'),
    });
  }
  inventoryMovements = signal<any[]>([]);
  inventoryMovementBalances = signal<Array<{ productId: number; quantity: number }>>([]);
  movementNotice = signal('');
  movementError = signal('');
  movementProductId = 0;
  movementType = '';
  movementFrom = '';
  movementTo = '';
  movementLoading = signal(false);

  loadMovements(): void {
    const acct = this.account();
    if (!acct) return;
    this.movementLoading.set(true);
    this.movementError.set('');
    this.api.getInventoryMovements(acct.id, {
      productId: this.movementProductId || undefined,
      type: this.movementType || undefined,
      from: this.movementFrom || undefined,
      to: this.movementTo || undefined,
    }).subscribe({
      next: result => {
        this.inventoryMovements.set(result.movements);
        this.inventoryMovementBalances.set(result.currentBalances);
        this.movementNotice.set(result.timestampNotice || '');
        this.movementLoading.set(false);
      },
      error: err => {
        this.movementError.set(err.error?.message || 'Could not load movement history');
        this.movementLoading.set(false);
      },
    });
  }

  inventoryReconciliation(): Array<{ productId: number; articleNumber: string; stock: number; ledger: number; matches: boolean }> {
    const balances = new Map(this.inventoryMovementBalances().map(row => [row.productId, row.quantity]));
    return this.inventory().map(row => ({
      productId: row.productId, articleNumber: row.articleNumber, stock: row.quantity,
      ledger: balances.get(row.productId) ?? 0, matches: row.quantity === (balances.get(row.productId) ?? 0),
    }));
  }

  exportMovementsCsv(): void {
    const headers = ['Timestamp', 'Document date', 'Article', 'Product', 'Type', 'Reference',
      'Quantity change', 'Balance before', 'Balance after', 'Performed by', 'Reason', 'Notes', 'Timestamp estimated'];
    const escapeCell = (value: unknown): string => {
      let text = String(value ?? '');
      // Prevent spreadsheet formula execution when the CSV is opened in Excel.
      if (/^\s*[=+@-]/.test(text)) text = "'" + text;
      return '"' + text.replace(/"/g, '""') + '"';
    };
    const rows = this.inventoryMovements().map(m => [
      m.timestamp, m.documentDate, m.articleNumber, m.productName, m.type, m.reference,
      m.quantityChange, m.balanceBefore, m.balanceAfter, m.performedBy, m.reason, m.notes, m.timestampEstimated,
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map(row => row.map(escapeCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'kora-inventory-movements-' + this.account()?.id + '.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  showInventory(): void {
    this.activeTab.set('inventory');
    this.loadInventory();
  }

  // Forecast-related state
  isModalOpen = signal(false);
  forecastId = signal<string | null>(null);
  forecastYear = signal<number>(new Date().getFullYear());
  forecastItems = signal<Array<{ productId: number; quantity: number }>>([]);
  allProducts = signal<Product[]>([]);

  constructor() {
    // Automatically keep the local account signal in sync with store updates
    effect(() => {
      const selected = this.store.selectedAccount();
      if (selected) {
        this.account.set(selected);
      }
    });
  }

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const id = params.get('id');
      if (id) {
        this.loading.set(true);
        ++this.balanceRequest;
        this.financialOverview.set(null);
        this.balanceError.set(false);
        this.balanceLoading.set(true);
        this.api.getAccount(+id).subscribe({
          next: (acct) => {
            this.account.set(acct);
            this.store.selectAccount(acct);
            const tab = this.route.snapshot.queryParamMap.get('tab');
            if (tab === 'financials' && (['admin', 'employee'].includes(this.authService.currentUser()?.role || '') || this.authService.hasPermission('financialReports'))) this.showFinancials();
            else if (tab === 'inventory') { this.refreshBalance(); this.showInventory(); }
            else { this.activeTab.set('overview'); this.refreshWorkspaceOverview(); }
            this.loading.set(false);
          },
          error: (err) => {
            this.error.set('Failed to load account details.');
            this.loading.set(false);
            console.error(err);
          }
        });
      }
    });

    this.api.getProducts().subscribe({
      next: (prods) => this.allProducts.set(prods),
      error: (err) => console.error('Failed to load products', err),
    });

    this.poStore.loadPurchaseOrders();
  }

  async confirmDelete(id: number): Promise<void> {
    const ok = await this.dialogService.confirm('Delete Account', 'Are you sure you want to delete this account? This action cannot be undone.');
    if (ok) {
      this.store.deleteAccount(id);
      this.router.navigate(['/accounts']);
    }
  }

  getStatusClass(status: AccountStatus): string {
    switch (status) {
      case 'active':           return 'bg-emerald-950/40 text-emerald-400 border-emerald-800/60';
      case 'under_discussion': return 'bg-amber-950/40 text-amber-400 border-amber-800/60';
      case 'suspended':        return 'bg-red-950/40 text-red-400 border-red-800/60';
      case 'inactive':
      default:                 return 'bg-zinc-800/50 text-zinc-400 border-zinc-700/60';
    }
  }

  getStatusLabel(status: AccountStatus): string {
    const labels: Record<AccountStatus, string> = {
      active: 'Active', under_discussion: 'Under Discussion',
      suspended: 'Suspended', inactive: 'Inactive',
    };
    return labels[status] ?? status;
  }

  getAvatarBg(type: string): string {
    const map: Record<string, string> = {
      'Retailer':         'bg-gradient-to-br from-blue-600 to-indigo-700',
      'Distributor':      'bg-gradient-to-br from-violet-600 to-purple-700',
      'Sports Club':      'bg-gradient-to-br from-emerald-600 to-teal-700',
      'School / Academy': 'bg-gradient-to-br from-amber-600 to-orange-700',
      'Corporate':        'bg-gradient-to-br from-zinc-600 to-zinc-700',
      'Other':            'bg-gradient-to-br from-pink-600 to-rose-700',
    };
    return map[type] ?? 'bg-zinc-700';
  }

  // Forecast actions
  openAddForecastModal(): void {
    this.forecastId.set(null);
    this.forecastYear.set(new Date().getFullYear());
    this.forecastItems.set([{ productId: this.allProducts()[0]?.id || 0, quantity: 1 }]);
    this.isModalOpen.set(true);
  }

  openEditForecastModal(forecast: any): void {
    this.forecastId.set(forecast.id);
    this.forecastYear.set(forecast.year);
    this.forecastItems.set(forecast.items.map((it: any) => ({ ...it })));
    this.isModalOpen.set(true);
  }

  closeModal(): void {
    this.isModalOpen.set(false);
  }

  addForecastItem(): void {
    const firstProd = this.allProducts()[0]?.id || 0;
    this.forecastItems.update((items) => [...items, { productId: firstProd, quantity: 1 }]);
  }

  removeForecastItem(index: number): void {
    this.forecastItems.update((items) => items.filter((_, i) => i !== index));
  }

  saveForecast(): void {
    const acct = this.account();
    if (!acct) return;

    const currentForecasts = acct.forecasts ? [...acct.forecasts] : [];
    const validItems = this.forecastItems().filter((item) => item.productId > 0 && item.quantity > 0);

    if (this.forecastId()) {
      // Edit mode
      const idx = currentForecasts.findIndex((f) => f.id === this.forecastId());
      if (idx !== -1) {
        currentForecasts[idx] = {
          ...currentForecasts[idx],
          year: this.forecastYear(),
          items: validItems,
        };
      }
    } else {
      // Add mode
      currentForecasts.push({
        id: Math.random().toString(36).substring(2, 9),
        year: this.forecastYear(),
        status: 'draft',
        items: validItems,
      });
    }

    this.store.updateForecasts({
      id: acct.id,
      forecasts: currentForecasts,
    });

    this.closeModal();
  }

  async deleteForecast(forecastId: string): Promise<void> {
    const acct = this.account();
    if (!acct) return;

    const ok = await this.dialogService.confirm('Delete Forecast', 'Are you sure you want to delete this forecast?');
    if (!ok) return;

    const currentForecasts = (acct.forecasts || []).filter((f) => f.id !== forecastId);
    this.store.updateForecasts({
      id: acct.id,
      forecasts: currentForecasts,
    });
  }

  // PO Generation with Selection modal state
  isPOModalOpen = signal(false);
  poForecastId = signal<string | null>(null);
  poItems = signal<Array<{ productId: number; quantity: number; selected: boolean }>>([]);

  openPOModal(forecast: any): void {
    this.poForecastId.set(forecast.id);
    this.poItems.set(forecast.items.map((it: any) => {
      const remaining = it.quantity - (it.orderedQuantity || 0);
      return {
        productId: it.productId,
        quantity: remaining > 0 ? remaining : 0,
        selected: remaining > 0
      };
    }));
    this.isPOModalOpen.set(true);
  }

  closePOModal(): void {
    this.isPOModalOpen.set(false);
  }

  generateSelectedPOs(): void {
    const acct = this.account();
    if (!acct || !this.poForecastId()) return;

    const selectedList = this.poItems()
      .filter((it) => it.selected && it.quantity > 0)
      .map((it) => ({ productId: it.productId, quantity: it.quantity }));

    if (selectedList.length === 0) {
      alert('Please select at least one item with quantity greater than 0.');
      return;
    }

    this.store.createPOsFromForecast({
      id: acct.id,
      forecastId: this.poForecastId()!,
      selectedItems: selectedList,
      onSuccess: () => {
        this.closePOModal();
      },
    });
  }

  openAccountOperation(section: 'sales' | 'stock' | 'pricing' | 'payments'): void {
    if (section === 'sales') this.selectWorkspaceTab('sales'); else if (section === 'stock') this.showInventory(); else { this.financeArea.set(section === 'pricing' ? 'pricing' : 'payments'); this.showFinancials(); }
    // The target is inside a conditional tab; wait for Angular to render it.
    setTimeout(() => {
      const panel = document.getElementById('account-' + section) as HTMLElement | null;
      if (!panel) return;
      if (panel instanceof HTMLDetailsElement) panel.open = true;
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 0);
  }

  getProductName(id: number): string {
    const prod = this.allProducts().find((p) => Number(p.id) === Number(id));
    return prod ? `${prod.name} (${prod.articleNumber})` : `Product #${id}`;
  }

  getPOsForForecast(companyName: string, year: number): any[] {
    const term = `Auto-generated from B2B Client Forecast (Year: ${year}) for Account: ${companyName}`;
    return this.poStore.purchaseOrders().filter((po) => po.notes && po.notes.includes(term));
  }
}
