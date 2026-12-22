import { describe,expect,it } from 'vitest';
import { assessmentPayload,newDraft } from './qualification.model';

describe('qualification and outreach frontend data',()=>{
  it('preserves unknown metrics, known zeros and false contact',()=>{
    const result=assessmentPayload({relevance:0,egyptAudiencePct:null,engagementPct:0,quality:null,consistency:null,contactAvailable:false,evidenceUrl:' ',reviewNotes:' Evidence '});
    expect(result).toMatchObject({relevance:0,egyptAudiencePct:null,engagementPct:0,contactAvailable:false,evidenceUrl:null,reviewNotes:'Evidence'});
  });
  it('starts with an Arabic manual outreach draft without invented personalization',()=>{
    expect(newDraft()).toEqual({language:'ar',channel:'instagram',purpose:'initial',offer:'both',contentNote:''});
  });
});
