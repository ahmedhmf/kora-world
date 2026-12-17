import { Component, DestroyRef, OnInit, inject, signal, computed } from '@angular/core';
import { CurrencyPipe, DecimalPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { CommerceOverview, CommerceListingRow, CommerceInventoryRow } from '../../core/models/commerce-workspace.model';

@Component({
  selector:'app-commerce-workspace',standalone:true,imports:[RouterLink,FormsModule,CurrencyPipe,DecimalPipe],
  templateUrl:'./commerce-workspace.component.html',
})
export class CommerceWorkspaceComponent implements OnInit {
  private readonly route=inject(ActivatedRoute);
  private readonly api=inject(ApiService);
  private readonly destroy=inject(DestroyRef);
  private readonly auth=inject(AuthService);
  private request?:Subscription;
  readonly page=this.route.snapshot.data['page'] as 'overview'|'listings'|'inventory'|'settings';
  readonly admin=computed(()=>this.auth.currentUser()?.role==='admin');
  readonly data=signal<CommerceOverview|null>(null);
  readonly listings=signal<CommerceListingRow[]>([]);
  readonly inventory=signal<CommerceInventoryRow[]>([]);
  readonly loading=signal(false);
  readonly error=signal('');
  readonly nextOffset=signal<number|null>(null);
  readonly title=({overview:'E-Commerce',listings:'Store Listings',inventory:'Online Inventory',settings:'Store Settings'})[this.page];
  search='';
  filter='';
  readonly filters = this.page==='listings'
    ? [{value:'',label:'All listings'},{value:'published',label:'Published'},{value:'draft',label:'Draft'},{value:'missing',label:'Not created'},{value:'archived',label:'Archived'}]
    : [{value:'',label:'Online SKUs'},{value:'all',label:'All active SKUs'}];
  ngOnInit(){this.load();}
  load(more=false){
    const offset=more?this.nextOffset():0;
    if(offset===null)return;
    this.request?.unsubscribe();this.loading.set(true);this.error.set('');
    if(!more){this.listings.set([]);this.inventory.set([]);this.nextOffset.set(null);}
    const failed=()=>{this.error.set('Could not load commerce data. Please retry.');this.loading.set(false);};
    if(this.page==='overview'||this.page==='settings'){
      this.data.set(null);
      this.request=this.api.getCommerceOverview().pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next:d=>{this.data.set(d);this.loading.set(false);},error:failed,
      });
    }else if(this.page==='listings'){
      this.request=this.api.getCommerceListings(this.search,this.filter,offset).pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next:d=>{this.listings.set(more?[...this.listings(),...d.items]:d.items);this.nextOffset.set(d.nextOffset);this.loading.set(false);},error:failed,
      });
    }else{
      this.request=this.api.getCommerceInventory(this.search,this.filter,offset).pipe(takeUntilDestroyed(this.destroy)).subscribe({
        next:d=>{this.inventory.set(more?[...this.inventory(),...d.items]:d.items);this.nextOffset.set(d.nextOffset);this.loading.set(false);},error:failed,
      });
    }
  }
  reset(){this.search='';this.filter='';this.load();}
  listingState(row:CommerceListingRow){return row.state==='missing'?'Not created':row.state==='published'&&!row.ready?'Published · blocked':row.state;}
  stockState(row:CommerceInventoryRow){return row.available===0?'Out of stock':row.available<=5?'Low stock':'In stock';}
}
