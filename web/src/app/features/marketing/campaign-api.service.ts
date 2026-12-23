import { HttpClient } from '@angular/common/http';
import { inject,Injectable } from '@angular/core';
import { CampaignDetail,CampaignInput,CampaignPage,CampaignStatus,GiftInput,ParticipantUpdate,StockOption } from './campaign.model';
@Injectable({providedIn:'root'})
export class CampaignApiService{
  private readonly http=inject(HttpClient);
  private get url(){return (['localhost','127.0.0.1'].includes(window.location.hostname)?'http://localhost:3000':'/api')+'/marketing/campaigns';}
  list(params:Record<string,string>){return this.http.get<CampaignPage>(this.url,{params});}
  detail(id:number){return this.http.get<CampaignDetail>(this.url+'/'+id);}
  save(input:CampaignInput,id?:number){return id===undefined?this.http.post<CampaignDetail>(this.url,input):this.http.put<CampaignDetail>(this.url+'/'+id,input);}
  status(id:number,status:CampaignStatus){return this.http.put<CampaignDetail>(this.url+'/'+id+'/status',{status});}
  addParticipant(id:number,input:{influencerId:number;deliverables:string|null;notes:string|null}){return this.http.post<CampaignDetail>(this.url+'/'+id+'/participants',input);}
  updateParticipant(id:number,pid:number,input:ParticipantUpdate){return this.http.put<CampaignDetail>(this.url+'/'+id+'/participants/'+pid,input);}
  inventory(search:string){return this.http.get<StockOption[]>(this.url+'/inventory',{params:{search}});}
  saveGift(id:number,input:GiftInput,gid?:number){return gid===undefined?this.http.post<CampaignDetail>(this.url+'/'+id+'/gifts',input):this.http.put<CampaignDetail>(this.url+'/'+id+'/gifts/'+gid,input);}
  giftAction(id:number,gid:number,action:'approve'|'dispatch'|'deliver'|'cancel',trackingReference?:string){
    return this.http.post<CampaignDetail>(this.url+'/'+id+'/gifts/'+gid+'/'+action,action==='dispatch'?{trackingReference:trackingReference?.trim()||null}:{});
  }
}
