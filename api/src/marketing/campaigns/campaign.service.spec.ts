import { DataSource } from 'typeorm';
import { WarehouseService } from '../../warehouse/warehouse.service';
import { CampaignService, giftTotal } from './campaign.service';

const line = { productId:1,locationId:1,warehouseId:1,quantity:2,unitCostMinor:5000 };
const gift = {participantId:1,shippingMinor:1000,lines:[line]};

describe('Marketing campaign gift safeguards',()=>{
  it('calculates integer minor-unit cost including shipping',()=>expect(giftTotal(gift)).toBe(11000));
  it.each([
    {...gift,lines:[]},{...gift,lines:[line,line]},{...gift,shippingMinor:-1},
    {...gift,lines:[{...line,quantity:0}]},{...gift,lines:[{...line,unitCostMinor:1.5}]},
    {...gift,lines:[{...line,unitCostMinor:1000000000}]},
  ])('rejects invalid gifts %j',input=>expect(()=>giftTotal(input)).toThrow());
  function setup(status='draft',budget=20000,committed=0){
    const query=jest.fn(async(sql:string)=>{
      if(sql.includes('FROM marketing_campaigns WHERE'))return [{id:1,status:'active',budget_minor:budget}];
      if(sql.includes('FROM marketing_gifts WHERE')&&sql.includes('FOR UPDATE'))return [{id:2,status,participant_id:1,total_minor:11000}];
      if(sql.includes('FROM marketing_campaign_participants WHERE'))return [{id:1,status:'accepted',influencer_id:1}];
      if(sql.includes('FROM marketing_influencers WHERE'))return [{id:1,status:'approved'}];
      if(sql.includes('sum(total_minor)'))return [{total:committed}];
      if(sql.includes('FROM marketing_gift_lines WHERE'))return [{productId:1,warehouseId:1,locationId:1,quantity:2}];
      if(sql.includes('FROM marketing_campaigns c WHERE'))return [{id:1}];
      return [];
    });
    const issue=jest.fn(async()=>[{productId:1,locationId:1,movementId:'42'}]);
    const manager={query};
    const db={transaction:jest.fn(async(fn)=>fn(manager))} as unknown as DataSource;
    const service=new CampaignService(db,{issueMarketingGiftInTransaction:issue} as unknown as WarehouseService);
    return {service,query,issue,manager};
  }
  it('rejects approval when combined committed budget would exceed cap',async()=>{
    const {service,query,issue}=setup('draft',20000,10000);
    await expect(service.giftAction(1,2,'approve',1)).rejects.toThrow('remaining campaign budget');
    expect(query.mock.calls.some(([sql])=>sql.startsWith('UPDATE'))).toBe(false);
    expect(issue).not.toHaveBeenCalled();
  });
  it('approval only commits budget and does not issue stock',async()=>{
    const {service,query,issue}=setup();
    await service.giftAction(1,2,'approve',1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("status='approved'"),[2,1]);
    expect(issue).not.toHaveBeenCalled();
  });
  it('requires approval before dispatch',async()=>{
    const {service,issue}=setup();
    await expect(service.giftAction(1,2,'dispatch',1)).rejects.toThrow('Approve the gift');
    expect(issue).not.toHaveBeenCalled();
  });
  it('dispatch links warehouse movement in the same transaction',async()=>{
    const {service,query,issue,manager}=setup('approved');
    await service.giftAction(1,2,'dispatch',1,{trackingReference:'KORA-1'});
    expect(issue).toHaveBeenCalledWith(manager,[{productId:1,warehouseId:1,locationId:1,quantity:2}],'MKT-GIFT-2',1);
    expect(query).toHaveBeenCalledWith(expect.stringContaining('SET movement_id'),[2,1,1,'42']);
    expect(query).toHaveBeenCalledWith(expect.stringContaining("status='dispatched'"),[2,1,'KORA-1']);
  });
  it.each(['dispatched','delivered'])('does not reissue an already %s gift',async status=>{
    const {service,issue}=setup(status);
    await service.giftAction(1,2,'dispatch',1);
    expect(issue).not.toHaveBeenCalled();
  });
  it('does not cancel dispatched gifts',async()=>{
    const {service}=setup('dispatched');
    await expect(service.giftAction(1,2,'cancel',1)).rejects.toThrow('cannot be cancelled');
  });
});
