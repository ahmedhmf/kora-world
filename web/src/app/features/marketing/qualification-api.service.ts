import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { AssessmentInput, DraftInput, OutreachMessage, QualificationDetail, QualificationPage } from './qualification.model';

@Injectable({providedIn:'root'})
export class QualificationApiService {
  private readonly http=inject(HttpClient);
  private get url() { return (['localhost','127.0.0.1'].includes(window.location.hostname)?'http://localhost:3000':'/api') + '/marketing/qualification'; }
  list(params:Record<string,string>) { return this.http.get<QualificationPage>(this.url,{params}); }
  detail(id:number) { return this.http.get<QualificationDetail>(this.url+'/'+id); }
  assess(id:number,input:AssessmentInput) { return this.http.put<QualificationDetail>(this.url+'/'+id,input); }
  create(id:number,input:DraftInput) { return this.http.post<OutreachMessage>(this.url+'/'+id+'/outreach',input); }
  edit(id:number,message:OutreachMessage) {
    return this.http.put<OutreachMessage>(this.url+'/'+id+'/outreach/'+message.id,
      {revision:message.revision,subject:message.subject,body:message.body});
  }
  action(id:number,message:OutreachMessage,action:'approve'|'sent'|'discard') {
    return this.http.post<OutreachMessage>(this.url+'/'+id+'/outreach/'+message.id+'/'+action,{revision:message.revision});
  }
}
