import { CommonModule } from '@angular/common';
import { Component,DestroyRef,inject,OnInit,signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute,RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { Observable } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { MarketingApiService } from './marketing-api.service';
import { Influencer } from './influencer.model';
import { CampaignApiService } from './campaign-api.service';
import { Campaign,CampaignDetail,CampaignForm,CampaignPage,CampaignStatus,campaignPayload,campaignStatuses,editCampaign,editGift,Gift,GiftForm,giftPayload,label,newCampaign,Participant,ParticipantUpdate,participantTransitions,StockOption } from './campaign.model';

@Component({
 selector:'app-campaigns',standalone:true,imports:[CommonModule,FormsModule,RouterLink],
 templateUrl:'./campaign.component.html',
 styles:[`
 .field{display:flex;flex-direction:column;gap:.375rem;color:#d4d4d8;font-size:.875rem}
 .control{width:100%;min-width:0;background:#18181b;border:1px solid #3f3f46;color:#fafafa;border-radius:.5rem;padding:.625rem .75rem;font-size:.875rem}
 .control:focus{outline:2px solid #a1a1aa;outline-offset:1px}
 .secondary{border:1px solid #3f3f46;color:#e4e4e7;border-radius:.5rem;padding:.5rem .875rem;font-size:.875rem}
 .secondary:hover{background:#27272a}
 button:disabled{opacity:.5;cursor:not-allowed}
 `],
})
export class CampaignComponent implements OnInit{
 private readonly api=inject(CampaignApiService);
 private readonly marketing=inject(MarketingApiService);
 private readonly auth=inject(AuthService);
 get commerceAccess(){return ['admin','employee'].includes(this.auth.currentUser()?.role??'');}
 private readonly destroy=inject(DestroyRef);
 private readonly route=inject(ActivatedRoute);
 readonly page=signal<CampaignPage|null>(null);
 readonly detail=signal<CampaignDetail|null>(null);
 readonly campaignForm=signal<CampaignForm|null>(null);
 readonly editingCampaign=signal<number|undefined>(undefined);
 readonly participantForm=signal<{id:number;input:ParticipantUpdate;original:Participant}|null>(null);
 readonly addingParticipant=signal(false);
 readonly creators=signal<Influencer[]>([]);
 readonly stock=signal<StockOption[]>([]);
 readonly giftForm=signal<GiftForm|null>(null);
 readonly editingGift=signal<number|undefined>(undefined);
 readonly confirming=signal<{kind:'campaign';status:CampaignStatus}|{kind:'gift';gift:Gift;action:'approve'|'dispatch'|'deliver'|'cancel'}|null>(null);
 readonly loading=signal(false);readonly working=signal(false);readonly searchLoading=signal(false);
 readonly error=signal('');readonly notice=signal('');
 readonly statuses=campaignStatuses;readonly label=label;readonly transitions=participantTransitions;
 filters={search:'',status:''};applied={...this.filters};
 creatorSearch='';stockSearch='';participantAdd={influencerId:null as number|null,deliverables:'',notes:''};
 trackingReference='';
 get admin(){return this.auth.currentUser()?.role==='admin';}
 get canSeeStock(){return ['admin','employee'].includes(this.auth.currentUser()?.role)||this.auth.hasPermission('warehouseView');}
 get editable(){return ['draft','active'].includes(this.detail()?.campaign.status||'');}
 get busyForm(){return !!this.campaignForm()||!!this.participantForm()||this.addingParticipant()||!!this.giftForm()||!!this.confirming();}
 ngOnInit(){this.load();const id=Number(this.route.snapshot.queryParamMap.get('campaignId'));if(Number.isInteger(id)&&id>0&&id<=2147483647)this.openId(id);}
 apply(){this.applied={...this.filters};this.load();}
 load(offset=0){
  if(this.loading())return;
  this.loading.set(true);
  const params:Record<string,string>={offset:String(offset),limit:'25'};
  if(this.applied.search.trim())params['search']=this.applied.search.trim();
  if(this.applied.status)params['status']=this.applied.status;
  this.api.list(params).pipe(takeUntilDestroyed(this.destroy)).subscribe({next:p=>{this.page.set(p);this.loading.set(false);},error:e=>{this.loading.set(false);this.fail(e);}});
 }
 open(campaign:Campaign){this.openId(campaign.id);}
 private openId(id:number){if(this.working())return;this.begin();this.api.detail(id).pipe(takeUntilDestroyed(this.destroy)).subscribe({next:d=>{this.detail.set(d);this.working.set(false);},error:e=>this.fail(e)});}
 close(){this.detail.set(null);this.clearForms();this.load(this.page()?.offset||0);}
 private clearForms(){this.campaignForm.set(null);this.participantForm.set(null);this.addingParticipant.set(false);this.giftForm.set(null);this.confirming.set(null);}
 startCampaign(campaign?:Campaign){this.editingCampaign.set(campaign?.id);this.campaignForm.set(campaign?editCampaign(campaign):newCampaign());}
 saveCampaign(form:CampaignForm){try{const input=campaignPayload(form);this.mutate(this.api.save(input,this.editingCampaign()),'Campaign saved.');}catch(e){this.fail(e);}}
 addParticipant(){this.addingParticipant.set(true);this.participantAdd={influencerId:null,deliverables:'',notes:''};this.creatorSearch='';this.searchCreators();}
 searchCreators(){if(this.searchLoading())return;this.searchLoading.set(true);const params:Record<string,string>={offset:'0',limit:'50'};
  if(this.creatorSearch.trim())params['search']=this.creatorSearch.trim();
  this.marketing.list(params).pipe(takeUntilDestroyed(this.destroy)).subscribe({next:p=>{const ids=new Set(this.detail()?.participants.map(x=>x.influencerId));this.creators.set(p.items.filter(x=>x.status!=='rejected'&&!ids.has(x.id)));this.searchLoading.set(false);},error:e=>{this.searchLoading.set(false);this.fail(e);}});
 }
 saveParticipant(){const id=this.detail()?.campaign.id;if(id===undefined||this.participantAdd.influencerId===null)return;
  this.mutate(this.api.addParticipant(id,{influencerId:this.participantAdd.influencerId,deliverables:this.participantAdd.deliverables.trim()||null,notes:this.participantAdd.notes.trim()||null}),'Participant added.');
 }
 editParticipant(p:Participant){this.participantForm.set({id:p.id,original:p,input:{status:p.status,deliverables:p.deliverables,contentUrl:p.contentUrl,notes:p.notes}});}
 saveParticipantEdit(f:{id:number;input:ParticipantUpdate}){const id=this.detail()?.campaign.id;if(id===undefined)return;const input={...f.input,contentUrl:f.input.contentUrl?.trim()||null,deliverables:f.input.deliverables?.trim()||null,notes:f.input.notes?.trim()||null};
  this.mutate(this.api.updateParticipant(id,f.id,input),'Participant updated.');
 }
 startGift(gift?:Gift){this.editingGift.set(gift?.id);this.giftForm.set(gift?editGift(gift):{participantId:null,shippingEGP:0,notes:'',lines:[]});this.stockSearch='';this.searchStock();}
 searchStock(){if(this.searchLoading())return;this.searchLoading.set(true);this.api.inventory(this.stockSearch).pipe(takeUntilDestroyed(this.destroy)).subscribe({next:rows=>{this.stock.set(rows);this.searchLoading.set(false);},error:e=>{this.searchLoading.set(false);this.fail(e);}});}
 hasLine(form:GiftForm,row:StockOption){return form.lines.some(l=>l.productId===row.productId&&l.locationId===row.locationId);}
 addLine(form:GiftForm,row:StockOption){if(form.lines.length>=20||this.hasLine(form,row))return;form.lines.push({...row,quantity:1,unitCostEGP:null});}
 removeLine(form:GiftForm,index:number){form.lines.splice(index,1);}
 estimated(form:GiftForm){try{const payload=giftPayload(form);return (payload.shippingMinor+payload.lines.reduce((sum,l)=>sum+l.quantity*l.unitCostMinor,0))/100;}catch{return null;}}
 saveGift(form:GiftForm){const id=this.detail()?.campaign.id;if(id===undefined)return;try{const input=giftPayload(form);this.mutate(this.api.saveGift(id,input,this.editingGift()),'Gift draft saved. Stock is not reserved or issued yet.');}catch(e){this.fail(e);}}
 askGift(gift:Gift,action:'approve'|'dispatch'|'deliver'|'cancel'){this.trackingReference='';this.confirming.set({kind:'gift',gift,action});}
 askStatus(status:CampaignStatus){this.confirming.set({kind:'campaign',status});}
 confirm(){const c=this.confirming();const id=this.detail()?.campaign.id;if(!c||id===undefined)return;
  if(c.kind==='campaign')this.mutate(this.api.status(id,c.status),'Campaign status updated.');
  else this.mutate(this.api.giftAction(id,c.gift.id,c.action,this.trackingReference),c.action==='dispatch'?'Gift dispatched. Warehouse movements recorded.':'Gift status updated.');
 }
 private mutate(request:Observable<CampaignDetail>,notice:string){
  if(this.working())return;this.begin();
  request.pipe(takeUntilDestroyed(this.destroy)).subscribe({next:d=>{this.detail.set(d);this.clearForms();this.working.set(false);this.notice.set(notice);},error:e=>this.fail(e)});
 }
 private begin(){this.working.set(true);this.error.set('');this.notice.set('');}
 private fail(err:unknown){this.working.set(false);const message=(err as {error?:{message?:unknown}})?.error?.message;this.error.set(Array.isArray(message)?message.join(' · '):typeof message==='string'?message:err instanceof Error?err.message:'Could not complete the request.');}
}
