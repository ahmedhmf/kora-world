import {SupportRow,SupportDetail,SupportStats} from '../models/commerce-support.model';
import {CommerceCustomer,CustomerOrderSummary,CustomerPage} from '../models/commerce-customer.model';
import { AnalyticsReport, AnalyticsFilters, AnalyticsCosts, AnalyticsCostInput } from '../models/commerce-analytics.model';
import { CommerceOverview, CommerceListingRow, CommerceInventoryRow, CommercePage } from '../models/commerce-workspace.model';
import { OnlineOrder, OnlineOrderInput, OrderAction, OrderSummary, ShippingCountry, ShippingRate, ShippingProvider, ShippingBooking } from '../models/online-order.model';
import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { WarehouseSite, WarehouseLocation, WarehouseStock, WarehouseMovement, WarehouseStockInput, WarehouseTransferInput, WarehouseAction, ProductAvailability, ChannelAllocationInput } from '../models/warehouse.model';
import { Supplier, CreateSupplierDto } from '../models/supplier.model';
import { Product, CreateProductDto } from '../models/product.model';
import { RetailPrice, B2bPrice, B2bPriceTier } from '../models/commerce-pricing.model';
import { ListingDraft, ListingState, ListingTarget, ListingView } from '../models/store-listing.model';
import { ProductGroupSummary, ProductGroupDetail, ProductGroupVariant, ProductGroupCandidate, ProductGroupMembership, SetGroupVariantInput } from '../models/commerce-groups.model';
import { Sample, CreateSampleDto } from '../models/sample.model';
import { PurchaseOrder, CreatePurchaseOrderDto } from '../models/purchase-order.model';
import { User, CreateUserDto } from '../models/user.model';
import { CalendarEvent, CreateEventDto } from '../models/event.model';
import { B2BAccount, CreateAccountDto } from '../models/account.model';
import { Receipt, CreateReceiptDto, UpdateReceiptDto } from '../models/receipt.model';
import { Contact, CreateContactDto, UpdateContactDto } from '../models/contact.model';
import { B2cRequest, CreateB2cRequestDto, UpdateB2cRequestDto } from '../models/b2c-request.model';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private get base(): string {
    const isLocal = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    return isLocal ? 'http://localhost:3000' : '/api';
  }

  catalogImageUrl(listingId:number,mediaId:string):string {
    return `${this.base}/catalog-media/${listingId}/${encodeURIComponent(mediaId)}/image`;
  }
  uploadCatalogImage(listingId:number,revision:number,file:File,productId?:number) {
    const form=new FormData(); form.append('revision',String(revision)); form.append('file',file);
    return this.http.post<{revision:number;id:string}>(`${this.base}/catalog-media/${listingId}/upload${productId===undefined?'':'?productId='+productId}`,form);
  }
  catalogRotationUrl(listingId:number,id:string):string {
    return `${this.base}/catalog-media/${listingId}/rotation/${encodeURIComponent(id)}`;
  }
  uploadCatalogRotation(listingId:number,revision:number,file:File,productId:number){
    const form=new FormData();form.append('revision',String(revision));form.append('file',file);
    return this.http.post<{revision:number;id:string}>(`${this.base}/catalog-media/${listingId}/rotation/upload?productId=${productId}`,form);
  }
  assignCatalogRotation(listingId:number,id:string,input:{revision:number;productId:number}){
    return this.http.put<{revision:number}>(this.catalogRotationUrl(listingId,id)+'/assign',input);
  }
  approveCatalogRotation(listingId:number,id:string,input:{revision:number;approved:boolean}){
    return this.http.put<{revision:number}>(this.catalogRotationUrl(listingId,id)+'/approval',input);
  }
  removeCatalogRotation(listingId:number,id:string,revision:number){
    return this.http.delete<{revision:number}>(this.catalogRotationUrl(listingId,id)+'?revision='+revision);
  }
  saveCatalogGallery(listingId:number,input:{revision:number;items:{id:string;isPrimary:boolean;altEn:string;altAr:string;variantIds?:number[]}[]}) {
    return this.http.put<{revision:number}>(`${this.base}/catalog-media/${listingId}/gallery`,input);
  }
  approveCatalogImage(listingId:number,mediaId:string,input:{revision:number;approved:boolean}) {
    return this.http.put<{revision:number}>(`${this.base}/catalog-media/${listingId}/${encodeURIComponent(mediaId)}/approval`,input);
  }
  removeCatalogImage(listingId:number,mediaId:string,revision:number) {
    return this.http.delete<{revision:number}>(`${this.base}/catalog-media/${listingId}/${encodeURIComponent(mediaId)}?revision=${revision}`);
  }
  getStoreListing(kind: ListingTarget, id: number) {
    return this.http.get<ListingView>(`${this.base}/store-listings/${kind}/${id}`);
  }
  saveStoreListing(kind: 'sku' | 'group', id: number, draft: ListingDraft) {
    return this.http.put<ListingView>(`${this.base}/store-listings/${kind}/${id}`, draft);
  }
  transitionStoreListing(kind: 'sku' | 'group', id: number, input: { revision: number; state: ListingState }) {
    return this.http.put<ListingView>(`${this.base}/store-listings/${kind}/${id}/state`, input);
  }

  getGoodsReceipts(id: number) {
    return this.http.get<{ status: string; legacyReceived: boolean; canReceive: boolean;
      lines: { poLineId: number; productId: number | null; articleNumber: string; description: string; ordered: number; received: number; remaining: number }[];
      receipts: { id: number; receiptNumber: string; warehouseName: string; locationCode: string; createdAt: string; supplierReference: string | null; quantity: number }[];
    }>(`${this.base}/purchase-orders/${id}/goods-receipts`);
  }
  receivePurchaseOrder(id: number, dto: { warehouseId: number; locationId: number; requestKey: string; supplierReference: string; notes: string; lines: { poLineId: number; quantity: number }[] }) {
    return this.http.post<{ id: number; status: string; duplicate: boolean }>(`${this.base}/purchase-orders/${id}/goods-receipts`, dto);
  }

  getCustomerReturns(id:number) { return this.http.get<{id:number;productName:string;quantity:number;warehouseName:string;locationCode:string;notes:string;createdAt:string}[]>(`${this.base}/delivery-notes/account/${id}/returns`); }
  returnCustomerStock(id:number,dto:{productId:number;quantity:number;warehouseId:number;locationId:number;notes:string;requestKey:string}) { return this.http.post<{id:number;duplicate:boolean}>(`${this.base}/delivery-notes/account/${id}/returns`,dto); }
  getEquipment() { return this.http.get<{id:number;code:string;name:string;category:string|null;description:string|null}[]>(`${this.base}/equipment`); }
  createEquipment(dto:{code:string;name:string;category:string;description:string}) { return this.http.post<unknown>(`${this.base}/equipment`,dto); }
  getEquipmentStock(id:number) { return this.http.get<{equipmentId:number;code:string;name:string;locationId:number;locationCode:string;quantity:number}[]>(`${this.base}/equipment/warehouse/${id}/stock`); }
  getEquipmentMovements(id:number) { return this.http.get<{id:string;code:string;name:string;locationCode:string;quantityChange:number;type:string;reference:string|null;notes:string|null;createdAt:string;performedById:number|null}[]>(`${this.base}/equipment/warehouse/${id}/movements`); }
  recordEquipment(id:number,dto:{equipmentId:number;locationId:number;toLocationId:number;quantity:number;action:string;reference:string;notes:string}) { return this.http.post<unknown>(`${this.base}/equipment/warehouse/${id}/movements`,dto); }

  getWarehouseReport(id:number){return this.http.get<{stock:{kind:string;itemId:number;code:string;name:string;locationCode:string;physical:number;reservedPeak:number;dispatched:number}[];events:{eventId:number;title:string;status:string;name:string;quantity:number;startsAt:string;endsAt:string;returned:number|null;damaged:number|null;missing:number|null;consumed:number|null;notes:string|null}[]}>(`${this.base}/warehouses/${id}/report`);}
  getSupportTickets(params:Record<string,string|number>){return this.http.get<{items:SupportRow[];nextOffset:number|null}>(`${this.base}/commerce-support`,{params});}
  getSupportStats(){return this.http.get<SupportStats>(`${this.base}/commerce-support/stats`);}
  getSupportStaff(){return this.http.get<{id:number;name:string}[]>(`${this.base}/commerce-support/employees`);}
  getSupportTicket(id:string){return this.http.get<SupportDetail>(`${this.base}/commerce-support/${encodeURIComponent(id)}`);}
  resendSupportVerification(id:string){return this.http.post<SupportDetail>(`${this.base}/commerce-support/${encodeURIComponent(id)}/resend-verification`,{});}
  updateSupportTicket(id:string,body:object){return this.http.post<SupportDetail>(`${this.base}/commerce-support/${encodeURIComponent(id)}`,body);}
  getCommerceCustomers(search:string,offset:number){return this.http.get<CustomerPage<CommerceCustomer>>(`${this.base}/commerce-customers`,{params:{search,offset}});}
  getCommerceCustomerOrders(id:string,offset:number){return this.http.get<CustomerPage<CustomerOrderSummary>>(`${this.base}/commerce-customers/${encodeURIComponent(id)}/orders`,{params:{offset}});}
  setCommerceCustomerStatus(id:string,active:boolean,revision:number){return this.http.post(`${this.base}/commerce-customers/${encodeURIComponent(id)}/status`,{active,revision});}
  getShippingProviders(){return this.http.get<ShippingProvider[]>(`${this.base}/commerce-shipping/providers`);}
  saveShippingProvider(dto:ShippingProvider){return this.http.post<ShippingProvider[]>(`${this.base}/commerce-shipping/providers`,dto);}
  getShippingBookings(id:number){return this.http.get<ShippingBooking[]>(`${this.base}/commerce-shipping/orders/${id}/bookings`);}
  createShippingBooking(id:number,body:object){return this.http.post<ShippingBooking[]>(`${this.base}/commerce-shipping/orders/${id}/bookings`,body);}
  updateShippingBooking(id:number,bookingId:string,body:object){return this.http.post<ShippingBooking[]>(`${this.base}/commerce-shipping/orders/${id}/bookings/${encodeURIComponent(bookingId)}`,body);}
  getShippingRegions(){return this.http.get<ShippingCountry[]>(`${this.base}/online-orders/shipping/regions`);}
  getShippingRates(){return this.http.get<ShippingRate[]>(`${this.base}/online-orders/shipping/rates`);}
  saveShippingRate(dto:Omit<ShippingRate,'id'>){return this.http.post<ShippingRate[]>(`${this.base}/online-orders/shipping/rates`,dto);}
  getShippingQuote(governorate:string,subtotalMinor:number){return this.http.get<{shippingMinor:number;rateId:number;revision:number;governorate:string}>(`${this.base}/online-orders/shipping/quote`,{params:{governorate,subtotalMinor:String(subtotalMinor)}});}
  getCommerceAnalytics(filters:AnalyticsFilters){return this.http.get<AnalyticsReport>(`${this.base}/commerce-analytics`,{params:{...filters}});}
  exportCommerceAnalytics(filters:AnalyticsFilters){return this.http.get(`${this.base}/commerce-analytics/export`,{params:{...filters},responseType:'blob'});}
  getCommerceAnalyticsCosts(){return this.http.get<AnalyticsCosts>(`${this.base}/commerce-analytics/costs`);}
  saveCommerceAnalyticsCosts(input:AnalyticsCostInput){return this.http.post<AnalyticsCosts>(`${this.base}/commerce-analytics/costs`,input);}
  getCommerceOverview(){return this.http.get<CommerceOverview>(`${this.base}/commerce-workspace/overview`);}
  getCommerceListings(search='',filter='',offset=0){
    return this.http.get<CommercePage<CommerceListingRow>>(`${this.base}/commerce-workspace/listings`,{params:{search,filter,offset:String(offset)}});
  }
  getCommerceInventory(search='',filter='',offset=0){
    return this.http.get<CommercePage<CommerceInventoryRow>>(`${this.base}/commerce-workspace/inventory`,{params:{search,filter,offset:String(offset)}});
  }
  getOnlineOrders(status='',before?:number,queue?:'shipping'|'payments') {
    const params:Record<string,string>={};
    if(status)params['status']=status;
    if(before!==undefined)params['before']=String(before);
    if(queue)params['queue']=queue;
    return this.http.get<{orders:OrderSummary[];nextBefore:number|null}>(`${this.base}/online-orders`,{params});
  }
  getOnlineOrder(id:number){return this.http.get<OnlineOrder>(`${this.base}/online-orders/${id}`);}
  createOnlineOrder(dto:OnlineOrderInput){return this.http.post<OnlineOrder>(`${this.base}/online-orders`,dto);}
  startTestCheckout(id:number){return this.http.post<{checkoutUrl:string}>(`${this.base}/online-orders/${id}/test-checkout`,{});}
  transitionOnlineOrder(id:number,action:OrderAction,body:object){return this.http.post<OnlineOrder>(`${this.base}/online-orders/${id}/${action}`,body);}
  // Warehouse
  getWarehouses() { return this.http.get<WarehouseSite[]>(`${this.base}/warehouses`); }
  createWarehouse(dto: { code: string; name: string; address?: string }) { return this.http.post<WarehouseSite>(`${this.base}/warehouses`, dto); }
  getWarehouseLocations(id: number) { return this.http.get<WarehouseLocation[]>(`${this.base}/warehouses/${id}/locations`); }
  createWarehouseLocation(id: number, dto: { code: string; name: string }) { return this.http.post<WarehouseLocation>(`${this.base}/warehouses/${id}/locations`, dto); }
  getProductAvailability(productId: number) { return this.http.get<ProductAvailability>(`${this.base}/warehouses/products/${productId}/availability`); }
  setChannelAllocation(productId: number, dto: ChannelAllocationInput) { return this.http.put<ProductAvailability>(`${this.base}/warehouses/products/${productId}/allocations`,dto); }
  getWarehouseStock(id: number) { return this.http.get<WarehouseStock[]>(`${this.base}/warehouses/${id}/stock`); }
  getWarehouseMovements(id: number) { return this.http.get<WarehouseMovement[]>(`${this.base}/warehouses/${id}/movements`); }
  recordWarehouseMovement(id: number, action: Exclude<WarehouseAction, 'transfers'>, dto: WarehouseStockInput) {
    return this.http.post<unknown>(`${this.base}/warehouses/${id}/${action}`, dto);
  }
  transferWarehouseStock(id: number, dto: WarehouseTransferInput) {
    return this.http.post<unknown>(`${this.base}/warehouses/${id}/transfers`, dto);
  }

  // Suppliers
  getSuppliers(): Observable<Supplier[]> {
    return this.http.get<Supplier[]>(`${this.base}/suppliers`);
  }

  getSupplier(id: number): Observable<Supplier> {
    return this.http.get<Supplier>(`${this.base}/suppliers/${id}`);
  }

  createSupplier(dto: CreateSupplierDto): Observable<Supplier> {
    return this.http.post<Supplier>(`${this.base}/suppliers`, dto);
  }

  updateSupplier(id: number, dto: Partial<CreateSupplierDto>): Observable<Supplier> {
    return this.http.put<Supplier>(`${this.base}/suppliers/${id}`, dto);
  }

  deleteSupplier(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/suppliers/${id}`);
  }

  // Products
  getProducts(supplierId?: number, category?: string): Observable<Product[]> {
    let url = `${this.base}/products`;
    const params: string[] = [];
    if (supplierId) params.push(`supplierId=${supplierId}`);
    if (category) params.push(`category=${category}`);
    if (params.length) url += `?${params.join('&')}`;
    return this.http.get<Product[]>(url);
  }

  getProduct(id: number): Observable<Product> {
    return this.http.get<Product>(`${this.base}/products/${id}`);
  }

  createProduct(dto: CreateProductDto): Observable<Product> {
    return this.http.post<Product>(`${this.base}/products`, dto);
  }

  createProductVariant(sourceId: number, input: { expectedGroupId: number | null; groupName?: string; sourceColorLabel?: string; sizeLabel?: string; colorLabel?: string; product: CreateProductDto }): Observable<Product> {
    return this.http.post<Product>(`${this.base}/products/${sourceId}/variants`, input);
  }

  updateProduct(id: number, dto: Partial<CreateProductDto>): Observable<Product> {
    return this.http.put<Product>(`${this.base}/products/${id}`, dto);
  }

  deleteProduct(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/products/${id}`);
  }

  // Independent commerce prices (internal staff APIs)
  getRetailPrices(productId: number): Observable<RetailPrice[]> {
    return this.http.get<RetailPrice[]>(`${this.base}/products/${productId}/retail-prices`);
  }

  setRetailPrice(productId: number, priceListId: number, amountMinor: number): Observable<RetailPrice> {
    return this.http.put<RetailPrice>(`${this.base}/products/${productId}/retail-prices/${priceListId}`, { amountMinor });
  }

  getB2bPrices(productId: number): Observable<B2bPrice[]> {
    return this.http.get<B2bPrice[]>(`${this.base}/products/${productId}/b2b-prices`);
  }

  setB2bPrice(productId: number, priceListId: number, tier: B2bPriceTier, amountMinor: number): Observable<B2bPrice> {
    return this.http.put<B2bPrice>(`${this.base}/products/${productId}/b2b-prices/${priceListId}/${tier}`, { amountMinor });
  }

  // Commerce product families (internal staff API)
  getProductGroups(): Observable<ProductGroupSummary[]> {
    return this.http.get<ProductGroupSummary[]>(`${this.base}/product-groups`);
  }

  getProductGroupCandidates(): Observable<ProductGroupCandidate[]> {
    return this.http.get<ProductGroupCandidate[]>(`${this.base}/product-groups/candidates`);
  }

  getProductGroupMembership(productId: number): Observable<ProductGroupMembership | null> {
    return this.http.get<ProductGroupMembership | null>(`${this.base}/product-groups/for-product/${productId}`);
  }

  getProductGroup(groupId: number): Observable<ProductGroupDetail> {
    return this.http.get<ProductGroupDetail>(`${this.base}/product-groups/${groupId}`);
  }

  createProductGroup(name: string): Observable<ProductGroupSummary> {
    return this.http.post<ProductGroupSummary>(`${this.base}/product-groups`, { name });
  }

  renameProductGroup(groupId: number, name: string): Observable<ProductGroupDetail> {
    return this.http.put<ProductGroupDetail>(`${this.base}/product-groups/${groupId}`, { name });
  }

  setProductGroupVariant(groupId: number, productId: number, input: SetGroupVariantInput): Observable<ProductGroupVariant> {
    return this.http.put<ProductGroupVariant>(`${this.base}/product-groups/${groupId}/variants/${productId}`, input);
  }

  detachProductGroupVariant(groupId: number, productId: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/product-groups/${groupId}/variants/${productId}`);
  }

  // Samples
  getSamples(): Observable<Sample[]> {
    return this.http.get<Sample[]>(`${this.base}/samples`);
  }

  getSample(id: number): Observable<Sample> {
    return this.http.get<Sample>(`${this.base}/samples/${id}`);
  }

  createSample(dto: CreateSampleDto): Observable<Sample> {
    return this.http.post<Sample>(`${this.base}/samples`, dto);
  }

  updateSample(id: number, dto: Partial<CreateSampleDto>): Observable<Sample> {
    return this.http.put<Sample>(`${this.base}/samples/${id}`, dto);
  }

  deleteSample(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/samples/${id}`);
  }

  getSampleRounds(id: number): Observable<Sample[]> {
    return this.http.get<Sample[]>(`${this.base}/samples/${id}/rounds`);
  }

  // Purchase Orders
  getPurchaseOrders(): Observable<PurchaseOrder[]> {
    return this.http.get<PurchaseOrder[]>(`${this.base}/purchase-orders`);
  }

  getPurchaseOrder(id: number): Observable<PurchaseOrder> {
    return this.http.get<PurchaseOrder>(`${this.base}/purchase-orders/${id}`);
  }

  createPurchaseOrder(dto: CreatePurchaseOrderDto): Observable<PurchaseOrder> {
    return this.http.post<PurchaseOrder>(`${this.base}/purchase-orders`, dto);
  }

  updatePurchaseOrder(id: number, dto: Partial<CreatePurchaseOrderDto>): Observable<PurchaseOrder> {
    return this.http.put<PurchaseOrder>(`${this.base}/purchase-orders/${id}`, dto);
  }

  deletePurchaseOrder(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/purchase-orders/${id}`);
  }

  // Users
  getUsers(): Observable<User[]> {
    return this.http.get<User[]>(`${this.base}/users`);
  }

  getUser(id: number): Observable<User> {
    return this.http.get<User>(`${this.base}/users/${id}`);
  }

  createUser(dto: CreateUserDto): Observable<User> {
    return this.http.post<User>(`${this.base}/users`, dto);
  }

  updateUser(id: number, dto: Partial<CreateUserDto>): Observable<User> {
    return this.http.put<User>(`${this.base}/users/${id}`, dto);
  }

  deleteUser(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/users/${id}`);
  }

  // Attachments
  uploadFile(file: File): Observable<{ path: string; name: string }> {
    const formData = new FormData();
    formData.append('file', file);
    return this.http.post<{ path: string; name: string }>(`${this.base}/attachments/upload`, formData);
  }

  downloadFile(path: string): Observable<Blob> {
    return this.http.get(`${this.base}/attachments/download/${path}`, {
      responseType: 'blob',
    });
  }

  getPublicImageUrl(path: string): string {
    return `${this.base}/attachments/public/${path}`;
  }

  getProductNextCounter(collection: string, year: number, category: string): Observable<{ counter: number }> {
    return this.http.get<{ counter: number }>(`${this.base}/products/next-counter?collection=${collection}&year=${year}&category=${category}`);
  }

  getSampleNextCounter(collection: string, year: number, category: string): Observable<{ counter: number }> {
    return this.http.get<{ counter: number }>(`${this.base}/samples/next-counter?collection=${collection}&year=${year}&category=${category}`);
  }

  // Events
  getEvents(): Observable<CalendarEvent[]> {
    return this.http.get<CalendarEvent[]>(`${this.base}/events`);
  }

  getEvent(id: number): Observable<CalendarEvent> {
    return this.http.get<CalendarEvent>(`${this.base}/events/${id}`);
  }

  createEvent(dto: CreateEventDto): Observable<CalendarEvent> {
    return this.http.post<CalendarEvent>(`${this.base}/events`, dto);
  }

  updateEvent(id: number, dto: Partial<CreateEventDto>): Observable<CalendarEvent> {
    return this.http.put<CalendarEvent>(`${this.base}/events/${id}`, dto);
  }

  deleteEvent(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/events/${id}`);
  }

  // Accounts
  getAccounts(): Observable<B2BAccount[]> {
    return this.http.get<B2BAccount[]>(`${this.base}/accounts`);
  }

  getAccount(id: number): Observable<B2BAccount> {
    return this.http.get<B2BAccount>(`${this.base}/accounts/${id}`);
  }

  createAccount(dto: CreateAccountDto): Observable<B2BAccount> {
    return this.http.post<B2BAccount>(`${this.base}/accounts`, dto);
  }

  updateAccount(id: number, dto: Partial<CreateAccountDto>): Observable<B2BAccount> {
    return this.http.put<B2BAccount>(`${this.base}/accounts/${id}`, dto);
  }

  deleteAccount(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/accounts/${id}`);
  }

  updateAccountForecasts(id: number, forecasts: any[]): Observable<B2BAccount> {
    return this.http.put<B2BAccount>(`${this.base}/accounts/${id}/forecasts`, forecasts);
  }

  createPOsFromForecast(id: number, forecastId: string, selectedItems?: Array<{ productId: number; quantity: number }>): Observable<{ success: boolean; poIds: number[] }> {
    return this.http.post<{ success: boolean; poIds: number[] }>(`${this.base}/accounts/${id}/forecasts/${forecastId}/create-pos`, { items: selectedItems });
  }

  previewCustomerStatement(accountId: number, from: string, to: string, currency?: string): Observable<any> {
    const params = new URLSearchParams({ from, to });
    if (currency) params.set('currency', currency);
    return this.http.get<any>(`${this.base}/customer-financials/account/${accountId}/statements/preview?${params.toString()}`);
  }
  getCustomerStatements(accountId: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.base}/customer-financials/account/${accountId}/statements`);
  }
  saveCustomerStatement(accountId: number, dto: { from: string; to: string; currency?: string }): Observable<any> {
    return this.http.post<any>(`${this.base}/customer-financials/account/${accountId}/statements`, dto);
  }
  getSavedCustomerStatement(accountId: number, statementId: number): Observable<any> {
    return this.http.get<any>(`${this.base}/customer-financials/account/${accountId}/statements/${statementId}`);
  }

  getCustomerPricing(accountId: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.base}/customer-financials/account/${accountId}/pricing`);
  }
  addCustomerPricing(accountId: number, dto: any): Observable<any> {
    return this.http.post<any>(`${this.base}/customer-financials/account/${accountId}/pricing`, dto);
  }
  updateCustomerPricing(accountId: number, ruleId: number, dto: any): Observable<any> {
    return this.http.patch<any>(`${this.base}/customer-financials/account/${accountId}/pricing/${ruleId}`, dto);
  }
  getCustomerFinancialOverview(accountId: number): Observable<any> {
    return this.http.get<any>(`${this.base}/customer-financials/account/${accountId}/overview`);
  }
  previewSalesSettlement(reportId: number): Observable<any> {
    return this.http.get<any>(`${this.base}/customer-financials/sales/${reportId}/preview`);
  }
  recordCustomerPayment(accountId: number, dto: any): Observable<any> {
    return this.http.post<any>(`${this.base}/customer-financials/account/${accountId}/payments`, dto);
  }
  allocateCustomerPayment(accountId: number, dto: any): Observable<any> {
    return this.http.post<any>(`${this.base}/customer-financials/account/${accountId}/allocations`, dto);
  }

  // Delivery notes
  getDeliveryNotes(accountId: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.base}/delivery-notes/account/${accountId}`);
  }

  getInventoryMovements(accountId: number, filters: {
    productId?: number; type?: string; from?: string; to?: string;
  } = {}): Observable<any> {
    const params = new URLSearchParams();
    if (filters.productId) params.set('productId', String(filters.productId));
    if (filters.type) params.set('type', filters.type);
    if (filters.from) params.set('from', filters.from);
    if (filters.to) params.set('to', filters.to);
    const query = params.toString();
    return this.http.get<any>(`${this.base}/delivery-notes/account/${accountId}/movements${query ? '?' + query : ''}`);
  }

  getAccountInventory(accountId: number): Observable<Array<{
    productId: number; articleNumber: string; productName: string; quantity: number;
    deliveries: Array<{ noteId: number; noteNumber: string; deliveryDate: string; quantity: number }>;
  }>> {
    return this.http.get<any[]>(`${this.base}/delivery-notes/account/${accountId}/inventory`);
  }

  getWeeklySalesReports(accountId: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.base}/delivery-notes/account/${accountId}/sales`);
  }

  createWeeklySalesReport(accountId: number, dto: {
    weekStart: string; weekEnd: string; filePath: string; fileName: string;
    remarks?: string; retailPrices?: Record<string, string>; items: Array<{ productId: number; quantity: number }>;
  }): Observable<any> {
    return this.http.post<any>(`${this.base}/delivery-notes/account/${accountId}/sales`, dto);
  }

  updateWeeklySalesDraft(reportId: number, dto: { items: Array<{ productId: number; quantity: number }>; remarks?: string; retailPrices?: Record<string, string> }): Observable<any> {
    return this.http.patch<any>(`${this.base}/delivery-notes/sales/${reportId}/draft`, dto);
  }

  cancelWeeklySalesReport(reportId: number, reason: string): Observable<any> {
    return this.http.post<any>(`${this.base}/delivery-notes/sales/${reportId}/cancel`, { reason });
  }

  getInventoryAdjustments(accountId: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.base}/delivery-notes/account/${accountId}/adjustments`);
  }

  createInventoryAdjustment(accountId: number, dto: { productId: number; quantity: number; reason: string; notes: string }): Observable<any> {
    return this.http.post<any>(`${this.base}/delivery-notes/account/${accountId}/adjustments`, dto);
  }

  approveWeeklySalesReport(reportId: number): Observable<any> {
    return this.http.post<any>(`${this.base}/delivery-notes/sales/${reportId}/approve`, {});
  }

  createDeliveryNote(accountId: number, dto: { deliveryDate: string; remarks?: string; items: Array<{ productId: number; quantity: number }>; deliverySource?: 'warehouse' | 'supplier' | 'external'; warehouseId?: number; locationId?: number; sourceDetails?: string }): Observable<any> {
    return this.http.post<any>(`${this.base}/delivery-notes/account/${accountId}`, dto);
  }

  dispatchDeliveryNote(id: number) { return this.http.post<unknown>(`${this.base}/delivery-notes/${id}/dispatch`, {}); }

  attachDeliveryNoteSignedCopy(noteId: number, file: { path: string; name: string }): Observable<any> {
    return this.http.patch<any>(`${this.base}/delivery-notes/${noteId}/signed-copy`, file);
  }

  // Receipts
  getReceipts(): Observable<Receipt[]> {
    return this.http.get<Receipt[]>(`${this.base}/receipts`);
  }

  getReceipt(id: number): Observable<Receipt> {
    return this.http.get<Receipt>(`${this.base}/receipts/${id}`);
  }

  getAccountReceipts(accountId: number): Observable<Receipt[]> {
    return this.http.get<Receipt[]>(`${this.base}/receipts/account/${accountId}`);
  }

  createReceipt(dto: CreateReceiptDto): Observable<Receipt> {
    return this.http.post<Receipt>(`${this.base}/receipts`, dto);
  }

  updateReceipt(id: number, dto: UpdateReceiptDto): Observable<Receipt> {
    return this.http.patch<Receipt>(`${this.base}/receipts/${id}`, dto);
  }

  deleteReceipt(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/receipts/${id}`);
  }

  // Contacts
  getContacts(): Observable<Contact[]> {
    return this.http.get<Contact[]>(`${this.base}/contacts`);
  }

  getContact(id: number): Observable<Contact> {
    return this.http.get<Contact>(`${this.base}/contacts/${id}`);
  }

  createContact(dto: CreateContactDto): Observable<Contact> {
    return this.http.post<Contact>(`${this.base}/contacts`, dto);
  }

  updateContact(id: number, dto: UpdateContactDto): Observable<Contact> {
    return this.http.put<Contact>(`${this.base}/contacts/${id}`, dto);
  }

  deleteContact(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/contacts/${id}`);
  }

  // B2C Requests
  getB2cRequests(): Observable<B2cRequest[]> {
    return this.http.get<B2cRequest[]>(`${this.base}/b2c-requests`);
  }

  getB2cRequest(id: number): Observable<B2cRequest> {
    return this.http.get<B2cRequest>(`${this.base}/b2c-requests/${id}`);
  }

  createB2cRequest(dto: CreateB2cRequestDto): Observable<B2cRequest> {
    return this.http.post<B2cRequest>(`${this.base}/b2c-requests`, dto);
  }

  updateB2cRequest(id: number, dto: UpdateB2cRequestDto): Observable<B2cRequest> {
    return this.http.put<B2cRequest>(`${this.base}/b2c-requests/${id}`, dto);
  }

  deleteB2cRequest(id: number): Observable<void> {
    return this.http.delete<void>(`${this.base}/b2c-requests/${id}`);
  }
}

