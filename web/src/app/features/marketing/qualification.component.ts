import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { collaborationStatuses, statusLabel } from './influencer.model';
import { AssessmentInput, assessmentFrom, assessmentPayload, channels, DraftInput, newDraft, OutreachMessage, Qualification, QualificationDetail, QualificationPage } from './qualification.model';
import { QualificationApiService } from './qualification-api.service';

@Component({
  selector:'app-qualification',standalone:true,imports:[CommonModule,FormsModule,RouterLink],
  templateUrl:'./qualification.component.html',
  styles:[`
    .field {display:flex;flex-direction:column;gap:.375rem;font-size:.875rem;color:#d4d4d8}
    .control {width:100%;min-width:0;background:#18181b;border:1px solid #3f3f46;color:#fafafa;border-radius:.5rem;padding:.625rem .75rem;font-size:.875rem}
    .control:focus {outline:2px solid #a1a1aa;outline-offset:1px}
    .secondary {border:1px solid #3f3f46;color:#e4e4e7;border-radius:.5rem;padding:.5rem .875rem;font-size:.875rem}
    .secondary:hover {background:#27272a}
    button:disabled {opacity:.5;cursor:not-allowed}
  `],
})
export class QualificationComponent implements OnInit {
  private readonly api=inject(QualificationApiService);
  private readonly destroy=inject(DestroyRef);
  readonly page=signal<QualificationPage|null>(null);
  readonly detail=signal<QualificationDetail|null>(null);
  readonly assessment=signal<AssessmentInput|null>(null);
  readonly editing=signal<OutreachMessage|null>(null);
  readonly confirming=signal<{message:OutreachMessage;action:'sent'|'discard'}|null>(null);
  readonly loading=signal(false);
  readonly detailLoading=signal(false);
  readonly working=signal(false);
  readonly error=signal('');
  readonly notice=signal('');
  readonly statuses=collaborationStatuses;
  readonly statusLabel=statusLabel;
  readonly channels=channels;
  readonly levels=[0,1,2,3,4,5];
  filters={search:'',status:''};
  applied={...this.filters};
  draft=newDraft();

  ngOnInit() {this.load();}
  apply() {this.applied={...this.filters};this.load();}
  load(offset=0) {
    if(this.loading())return;
    this.loading.set(true);
    const params:Record<string,string>={offset:String(offset),limit:'25'};
    if(this.applied.search.trim())params['search']=this.applied.search.trim();
    if(this.applied.status)params['status']=this.applied.status;
    this.api.list(params).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:page=>{this.page.set(page);this.loading.set(false);},
      error:err=>{this.loading.set(false);this.fail(err);}
    });
  }
  select(item:Qualification) {
    if(this.detailLoading()||this.working())return;
    this.error.set('');this.notice.set('');this.detailLoading.set(true);
    this.api.detail(item.id).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:value=>{this.setDetail(value);this.draft=newDraft();this.detailLoading.set(false);},
      error:err=>{this.detailLoading.set(false);this.fail(err);}
    });
  }
  close() {
    this.detail.set(null);this.assessment.set(null);this.editing.set(null);this.confirming.set(null);
  }
  private setDetail(value:QualificationDetail) {
    this.detail.set(value);this.assessment.set(assessmentFrom(value.qualification));
    this.editing.set(null);this.confirming.set(null);
  }
  saveAssessment(value:AssessmentInput) {
    const id=this.detail()?.creator.id;
    if(id===undefined||this.working())return;
    this.begin();
    this.api.assess(id,assessmentPayload(value)).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:response=>{this.setDetail(response);this.done('Qualification saved.');this.load(this.page()?.offset||0);},
      error:err=>this.fail(err)
    });
  }
  createDraft(input:DraftInput) {
    const id=this.detail()?.creator.id;
    if(id===undefined||this.working())return;
    this.begin();
    this.api.create(id,{...input,contentNote:input.contentNote.trim()}).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:message=>{this.replaceMessage(message);this.editing.set({...message});this.done('Draft created. Review and edit before approving.');},
      error:err=>this.fail(err)
    });
  }
  edit(message:OutreachMessage) {this.editing.set({...message});this.confirming.set(null);}
  saveDraft(message:OutreachMessage) {
    const id=this.detail()?.creator.id;
    if(id===undefined||this.working())return;
    this.begin();
    this.api.edit(id,message).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:result=>{this.replaceMessage(result);this.editing.set(null);this.done('Draft saved.');},
      error:err=>this.fail(err)
    });
  }
  action(message:OutreachMessage,action:'approve'|'sent'|'discard') {
    const id=this.detail()?.creator.id;
    if(id===undefined||this.working())return;
    this.begin();
    this.api.action(id,message,action).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next:result=>{
        this.replaceMessage(result);this.editing.set(null);this.confirming.set(null);
        this.done(action==='sent'?'Recorded as sent externally. No message was sent by Kora World.':action==='approve'?'Draft approved. Copy it and send it manually.':'Draft discarded.');
        if(action==='sent'){
          const detail=this.detail();
          if(detail&&['discovered','approved'].includes(detail.creator.status)){
            this.detail.set({...detail,creator:{...detail.creator,status:'contacted'},qualification:{...detail.qualification,status:'contacted'}});
          }
          this.load(this.page()?.offset||0);
        }
      },error:err=>this.fail(err)
    });
  }
  async copy(message:OutreachMessage) {
    try {
      await navigator.clipboard.writeText((message.subject?message.subject+'\n\n':'')+message.body);
      this.notice.set('Message copied. Send it manually using the selected channel.');
    }catch{this.error.set('Clipboard unavailable. Select and copy the message text manually.');}
  }
  private replaceMessage(message:OutreachMessage) {
    const value=this.detail();if(!value)return;
    const items=value.messages.filter(item=>item.id!==message.id);
    this.detail.set({...value,messages:[message,...items].sort((a,b)=>b.id-a.id)});
  }
  private begin(){this.working.set(true);this.error.set('');this.notice.set('');}
  private done(message:string){this.working.set(false);this.notice.set(message);}
  private fail(err:unknown){
    this.working.set(false);
    const msg=(err as {error?:{message?:unknown}})?.error?.message;
    this.error.set(Array.isArray(msg)?msg.join(' · '):typeof msg==='string'?msg:'Could not complete the request. Please try again.');
  }
}
