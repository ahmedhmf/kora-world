import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component,DestroyRef,OnInit,computed,inject,signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { CommandCenterSnapshot,changeLabel,displayDay,percentage } from './command-center.model';

@Component({
 selector:'app-marketing-command-center',
 standalone:true,imports:[CommonModule,RouterLink],
 templateUrl:'./command-center.component.html',
 styles:[`
 .panel{border:1px solid #27272a;background:#09090b;border-radius:.85rem;padding:1rem}
 .metric{border:1px solid #27272a;background:#09090b;border-radius:.85rem;padding:1rem;min-width:0}
 .link{color:#e4e4e7;text-decoration:underline;text-underline-offset:3px;font-size:.875rem}
 .link:hover{color:white}
 .control{border:1px solid #52525b;border-radius:.5rem;padding:.55rem .85rem;color:white;font-size:.875rem}
 .control:hover{background:#27272a}
 button:disabled{opacity:.5;cursor:wait}
 .track{height:.45rem;background:#27272a;border-radius:1rem;overflow:hidden}
 .bar{height:100%;border-radius:1rem;background:#e4e4e7}
 .bar.warning{background:#fbbf24}
 .priority{border-left:3px solid #f59e0b}
 `],
})
export class CommandCenterComponent implements OnInit{
 private readonly http=inject(HttpClient);
 private readonly destroy=inject(DestroyRef);
 private readonly url=(['localhost','127.0.0.1'].includes(window.location.hostname)?'http://localhost:3000':'/api')+'/marketing/command-center';
 readonly snapshot=signal<CommandCenterSnapshot|null>(null);
 readonly loading=signal(false);readonly error=signal('');
 readonly showAllActions=signal(false);
 readonly visibleActions=computed(()=>{const items=this.snapshot()?.recommendations??[];return this.showAllActions()?items:items.slice(0,5);});
 readonly chartMode=signal<'revenue'|'orders'>('revenue');
 readonly maxChart=computed(()=>Math.max(0,...(this.snapshot()?.week.days.map(d=>this.chartMode()==='revenue'?d.revenueMinor:d.earnedOrders)??[])));
 readonly changeLabel=changeLabel;readonly percentage=percentage;readonly displayDay=displayDay;
 readonly destinationLabels={qualification:'Qualification & outreach',influencers:'Influencer database',campaigns:'Campaigns & gifting',affiliates:'Affiliate performance',scout:'Influencer Scout'};
 ngOnInit(){this.refresh();}
 refresh(){
   if(this.loading())return;
   this.loading.set(true);this.error.set('');
   this.http.get<CommandCenterSnapshot>(this.url).pipe(takeUntilDestroyed(this.destroy)).subscribe({
     next:data=>{this.snapshot.set(data);this.loading.set(false);},
     error:()=>{this.error.set('Could not load the marketing overview. Try refreshing.');this.loading.set(false);}
   });
 }
 asOf(value:string):string{
   return new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone:'Africa/Cairo'}).format(new Date(value));
 }
}
