import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { CreateWarehouseFoundation1795550000000 } from '../../migrations/1795550000000-CreateWarehouseFoundation';
import { CommerceOnlineOrders1797500002000 } from '../../migrations/1797500002000-CommerceOnlineOrders';
import { CommerceShipping1797500003000 } from '../../migrations/1797500003000-CommerceShipping';
import { CommercePayments1797600000000 } from '../../migrations/1797600000000-CommercePayments';
import { MarketingInfluencers1797800000000 } from '../../migrations/1797800000000-MarketingInfluencers';
import { MarketingScout1797800001000 } from '../../migrations/1797800001000-MarketingScout';
import { MarketingQualificationOutreach1797800002000 } from '../../migrations/1797800002000-MarketingQualificationOutreach';
import { MarketingCampaigns1797800003000 } from '../../migrations/1797800003000-MarketingCampaigns';
import { MarketingAffiliates1797800004000 } from '../../migrations/1797800004000-MarketingAffiliates';
import { AffiliateService } from '../affiliates/affiliate.service';
import { ScoutProviders } from '../scout/scout-provider';
import { CommandCenterService } from './command-center.service';

const enabled=process.env.MARKETING_COMMAND_CENTER_INTEGRATION_TEST==='1';
(enabled?describe:describe.skip)('Command Center local PostgreSQL integration',()=>{
  let db:DataSource;
  let created=false;
  const schema='marketing_center_test_'+randomUUID().replace(/-/g,'');
  let service:CommandCenterService;
  beforeAll(async()=>{
    const host=process.env.DATABASE_HOST;
    if(process.env.DATABASE_NAME!=='kora_test'||!host||!['localhost','127.0.0.1','::1'].includes(host)||
      !process.env.DATABASE_USER||!process.env.DATABASE_PASSWORD)throw new Error('Explicit local kora_test connection required');
    db=new DataSource({type:'postgres',host,port:Number(process.env.DATABASE_PORT??5432),database:'kora_test',
      username:process.env.DATABASE_USER,password:process.env.DATABASE_PASSWORD,entities:[],synchronize:false,migrationsRun:false,
      extra:{max:1,options:'-c search_path='+schema}});
    await db.initialize();
    const [target]=await db.query('SELECT current_database() AS db');
    if(target.db!=='kora_test')throw new Error('Unsafe database target');
    await db.query('CREATE SCHEMA '+schema);created=true;
    // Explicitly set the path on the single pooled connection; startup options also
    // cover reconnections on PostgreSQL.
    await db.query('SET search_path TO '+schema);
    const [current]=await db.query('SELECT current_schema() AS schema');
    if(current.schema!==schema)throw new Error('Isolated test schema unavailable');
    await db.query('CREATE TABLE users(id integer PRIMARY KEY)');
    await db.query('CREATE TABLE products(id integer PRIMARY KEY)');
    // Minimal reservation dependency; the command center never writes inventory.
    await db.query('CREATE TABLE commerce_stock_reservations(reference varchar(100) PRIMARY KEY)');
    const runner=db.createQueryRunner();
    await runner.connect();
    try{
      for(const migration of [
        new CreateWarehouseFoundation1795550000000(),new CommerceOnlineOrders1797500002000(),new CommerceShipping1797500003000(),
        new CommercePayments1797600000000(),new MarketingInfluencers1797800000000(),new MarketingScout1797800001000(),
        new MarketingQualificationOutreach1797800002000(),new MarketingCampaigns1797800003000(),new MarketingAffiliates1797800004000()
      ])await migration.up(runner);
    }finally{await runner.release();}
    service=new CommandCenterService(db,{enabled:()=>true,ready:()=>true} as unknown as ScoutProviders);
  },30000);
  afterAll(async()=>{
    if(db?.isInitialized){try{if(created)await db.query('DROP SCHEMA '+schema+' CASCADE');}
    finally{await db.destroy();}}
  });
  async function order(day:number,kind:'earned'|'returned'|'pending'|'refunded',cost:number|null){
    const ref=randomUUID(),state=kind==='pending'?'confirmed':'fulfilled',pay=kind==='pending'?'pending':kind==='refunded'?'refunded':'paid';
    await db.query('INSERT INTO commerce_stock_reservations(reference) VALUES($1)',[ref]);
    const [o]=await db.query(`INSERT INTO commerce_orders(request_key,request_hash,reservation_reference,customer_name,customer_phone,shipping_address,shipping_city,shipping_governorate,
      subtotal_minor,discount_minor,shipping_minor,total_minor,state,payment_status,payment_reference,refund_reference,payment_method)
      VALUES($1,repeat('a',64),$2,'Fixture','01000000000','Fixture address','Cairo','Cairo',100000,10000,5000,95000,$3,$4,$5,$6,'cod') RETURNING id`,
      [ref,ref,state,pay,kind==='pending'?null:ref,kind==='refunded'?ref+'refund':null]);
    await db.query("INSERT INTO marketing_affiliate_orders(order_id,affiliate_id,code,discount_bps,commission_bps,discount_minor,commission_minor,direct_cost_minor) VALUES($1,1,'DERBY-10',1000,500,10000,4500,$2)",[o.id,cost]);
    if(kind!=='pending'){
      await db.query(`INSERT INTO commerce_shipments(order_id,status,delivered_at) VALUES($1,$2,
        (((now() AT TIME ZONE 'Africa/Cairo')::date-$3::int)+time '11:00') AT TIME ZONE 'Africa/Cairo')`,[o.id,kind==='returned'?'returned':'delivered',day]);
      await db.query(`INSERT INTO commerce_payment_transactions(order_id,kind,provider,external_reference,amount_minor,currency,source,recorded_at)
        VALUES($1,'capture','cod',$2,95000,'EGP','staff',(((now() AT TIME ZONE 'Africa/Cairo')::date-$3::int)+time '12:00') AT TIME ZONE 'Africa/Cairo')`,[o.id,ref,day]);
    }
  }
  it('handles an empty database, compares complete weeks, reconciles earned sales, and redacts Scout',async()=>{
    const initial=await service.overview(false);
    expect(initial.week.days).toHaveLength(7);
    expect(initial.week.current.earnedOrders).toBe(0);
    expect(initial.scout).toBeNull();
    await db.query("INSERT INTO marketing_influencers(name,country,status) VALUES('Creator','EG','accepted'),('Followup','EG','contacted'),('Rejected','EG','rejected')");
    await db.query("INSERT INTO marketing_campaigns(name,objective,budget_minor,status,end_date) VALUES('Trial','Test',100000,'active',(now() AT TIME ZONE 'Africa/Cairo')::date-1)");
    await db.query("INSERT INTO marketing_campaign_participants(campaign_id,influencer_id,status) VALUES(1,1,'accepted')");
    await db.query("INSERT INTO marketing_affiliate_codes(participant_id,code,discount_bps,commission_bps,enabled) VALUES(1,'DERBY-10',1000,500,true)");
    await db.query("INSERT INTO marketing_gifts(campaign_id,participant_id,status,shipping_minor,total_minor,dispatched_at,delivered_at) VALUES(1,1,'delivered',0,80000,now()-interval '10 days',now()-interval '8 days')");
    await db.query("INSERT INTO marketing_outreach_messages(influencer_id,language,channel,purpose,offer,body,status,sent_at) VALUES(2,'en','email','initial','affiliate','fixture','sent',now()-interval '9 days'),(3,'en','email','initial','affiliate','fixture','approved',NULL)");
    await db.query("INSERT INTO marketing_scout_runs(provider,trigger,status,config,reserved_cents,estimated_cents) VALUES('openai','manual','completed','{}',10,7)");
    await db.query("INSERT INTO marketing_scout_candidates(run_id,platform,username,name,profile_url,source_url,category,reason) VALUES(1,'instagram','fixture','Fixture','https://example.com/fixture','https://example.com/fixture','football','fixture')");
    await order(2,'earned',45000);await order(9,'earned',null);await order(0,'earned',45000);
    await order(2,'returned',45000);await order(2,'pending',45000);await order(2,'refunded',45000);
    const s=await service.overview(true);
    expect(s.week.current).toMatchObject({earnedOrders:1,revenueMinor:90000,commissionMinor:4500});
    expect(s.week.previous.earnedOrders).toBe(1);
    expect(s.lifetime).toMatchObject({earnedOrders:3,attributedOrders:6,revenueMinor:270000,missingOrderCosts:1,contributionMinor:null,roi:null});
    expect(s.budget.committedMinor).toBe(80000);
    expect(s.queues).toMatchObject({budgetRisk:1,overdueCampaigns:1,followUp:1,readyToSend:0,contentReview:1});
    expect(s.creators[0]).toMatchObject({name:'Creator',revenueMinor:90000});
    expect(s.scout).toMatchObject({pending:1,cents:10});
    expect((await new AffiliateService(db).summary(1))[0].revenueMinor).toBe(String(s.lifetime.revenueMinor));
    const employee=await service.overview(false);
    expect(employee.scout).toBeNull();
    expect(employee.recommendations.every(r=>r.destination!=='scout')).toBe(true);
    expect(employee.week.current).toEqual(s.week.current);
  });
});
