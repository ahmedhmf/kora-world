import { BadRequestException, ConflictException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { QualificationService } from './qualification.service';
import { QualificationInput, OutreachCreateInput } from './qualification.dto';
import { buildOutreach } from './outreach-template';
import { InfluencersService } from '../influencers.service';

const input:OutreachCreateInput={language:'ar',channel:'instagram',purpose:'initial',offer:'both',contentNote:'فيديو مهارات التسديد'};

describe('qualification and outreach validation',()=>{
  it('accepts unknown metrics and rejects invalid numerical ratings', async()=>{
    expect(await validate(plainToInstance(QualificationInput,{relevance:null,engagementPct:null,contactAvailable:null}))).toHaveLength(0);
    expect(await validate(plainToInstance(QualificationInput,{relevance:6,egyptAudiencePct:101,quality:1.5,engagementPct:-1}))).toHaveLength(4);
  });
  it('generates Egyptian Arabic personalized draft without claiming that a deal is agreed',()=>{
    const draft=buildOutreach('Ahmed',input);
    expect(draft.subject).toBeNull();
    expect(draft.body).toContain('أهلاً يا Ahmed');
    expect(draft.body).toContain('فيديو مهارات التسديد');
    expect(draft.body).toContain('إمكانية تجربة');
    expect(draft.body).not.toContain('10%');
  });
  it('supports English email and does not fabricate content observations',()=>{
    const draft=buildOutreach('Creator',{...input,language:'en',channel:'email',contentNote:null,purpose:'follow_up',offer:'affiliate'});
    expect(draft.subject).toContain('Following up');
    expect(draft.body).toContain('Hi Creator');
    expect(draft.body).not.toContain('Something that stood out');
    expect(draft.body).toContain('sales-based commission');
  });
});

describe('qualification workflow safeguards',()=>{
  const query=jest.fn();
  const transaction=jest.fn(work=>work({query}));
  const service=new QualificationService({transaction,query} as unknown as DataSource,{} as InfluencersService);
  beforeEach(()=>{query.mockReset();transaction.mockClear();});
  it('requires evidence even when a reviewed criterion is zero or false',async()=>{
    await expect(service.assess(1,{relevance:0},7)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.assess(1,{contactAvailable:false},7)).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('never sends or creates a draft for a rejected creator',async()=>{
    query.mockResolvedValueOnce([{id:1,name:'Creator',status:'rejected'}]);
    await expect(service.createDraft(1,input,7)).rejects.toBeInstanceOf(ConflictException);
    expect(query).toHaveBeenCalledTimes(1);
  });
  it('requires an externally sent message before follow-up',async()=>{
    query.mockResolvedValueOnce([{id:1,name:'Creator',status:'approved'}]).mockResolvedValueOnce([]);
    await expect(service.createDraft(1,{...input,purpose:'follow_up'},7)).rejects.toBeInstanceOf(ConflictException);
    expect(query).toHaveBeenCalledTimes(2);
  });
  it('blocks stale edits and invalid transitions',async()=>{
    query.mockResolvedValueOnce([{id:1,status:'approved'}]).mockResolvedValueOnce([{id:2,status:'draft',revision:2}]);
    await expect(service.action(1,2,{revision:1},'approve',7)).rejects.toBeInstanceOf(ConflictException);
    query.mockResolvedValueOnce([{id:1,status:'approved'}]).mockResolvedValueOnce([{id:2,status:'draft',revision:2}]);
    await expect(service.action(1,2,{revision:2},'sent',7)).rejects.toBeInstanceOf(ConflictException);
  });
  it('records an approved external send and advances only early statuses',async()=>{
    query.mockResolvedValueOnce([{id:1,status:'approved'}]).mockResolvedValueOnce([{id:2,status:'approved',revision:3}])
      .mockResolvedValueOnce([]).mockResolvedValueOnce([]).mockResolvedValueOnce([{id:2,status:'sent',revision:4}]);
    expect(await service.action(1,2,{revision:3},'sent',7)).toMatchObject({status:'sent',revision:4});
    expect(query.mock.calls[2][0]).toContain('sent_by=$4');
    expect(query.mock.calls[3][0]).toContain("status='contacted'");
  });
});
