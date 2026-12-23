import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { normalizeAffiliateCode } from './affiliate-pricing';

const earned="o.payment_status='paid' AND o.state='fulfilled' AND s.status='delivered' AND EXISTS(SELECT 1 FROM commerce_payment_transactions t WHERE t.order_id=o.id AND t.kind='capture' AND t.amount_minor=o.total_minor)";
const num=(v:unknown,min:number,max:number)=>{if(typeof v!=='number'||!Number.isInteger(v)||v<min||v>max)throw new BadRequestException('Invalid integer amount or rate');return v;};
type CodeInput={participantId:number;code:string;discountBps:number;commissionBps:number;enabled:boolean;revision?:number};

@Injectable()
export class AffiliateService{
  constructor(private readonly db:DataSource){}
  async summary(campaignId:number){
    const rows=await this.db.query(`WITH sales AS (
      SELECT a.affiliate_id,count(*)::int AS orders, count(*) FILTER(WHERE ${earned})::int AS earned,
        coalesce(sum(o.subtotal_minor-o.discount_minor) FILTER(WHERE ${earned}),0)::text AS revenue,
        coalesce(sum(o.discount_minor) FILTER(WHERE ${earned}),0)::text AS discount,
        coalesce(sum(a.commission_minor) FILTER(WHERE ${earned}),0)::text AS commission,
        coalesce(sum(a.direct_cost_minor) FILTER(WHERE ${earned}),0)::text AS direct_cost,
        count(*) FILTER(WHERE ${earned} AND a.direct_cost_minor IS NULL)::int AS missing
      FROM marketing_affiliate_orders a JOIN commerce_orders o ON o.id=a.order_id LEFT JOIN commerce_shipments s ON s.order_id=o.id
      GROUP BY a.affiliate_id
    ), gifts AS (
      SELECT participant_id,coalesce(sum(total_minor),0)::text AS cost FROM marketing_gifts WHERE status IN ('dispatched','delivered') GROUP BY participant_id
    )
    SELECT p.id AS "participantId",i.name AS "creatorName",p.status AS "participantStatus",a.id,a.code,a.discount_bps AS "discountBps",
      a.commission_bps AS "commissionBps",a.enabled,a.revision,coalesce(s.orders,0) AS orders,coalesce(s.earned,0) AS "earnedOrders",
      coalesce(s.revenue,'0') AS "revenueMinor",coalesce(s.discount,'0') AS "discountMinor",coalesce(s.commission,'0') AS "commissionMinor",
      coalesce(s.direct_cost,'0') AS "directCostMinor",coalesce(s.missing,0) AS "missingCosts",coalesce(g.cost,'0') AS "giftMinor"
    FROM marketing_campaign_participants p JOIN marketing_influencers i ON i.id=p.influencer_id
    LEFT JOIN marketing_affiliate_codes a ON a.participant_id=p.id LEFT JOIN sales s ON s.affiliate_id=a.id
    LEFT JOIN gifts g ON g.participant_id=p.id WHERE p.campaign_id=$1
    ORDER BY coalesce(s.revenue,'0')::numeric DESC,i.name,p.id`,[campaignId]);
    return rows;
  }
  async save(campaignId:number,input:CodeInput,actor:number){
    const code=normalizeAffiliateCode(input?.code);
    if(!code||typeof input.enabled!=='boolean')throw new BadRequestException('Code and enabled flag required');
    const pid=num(input.participantId,1,2147483647),discount=num(input.discountBps,0,5000),commission=num(input.commissionBps,0,5000);
    if(discount+commission>6000)throw new BadRequestException('Combined rates cannot exceed 60%');
    try{await this.db.transaction(async m=>{
      const [c]=await m.query('SELECT status FROM marketing_campaigns WHERE id=$1 FOR UPDATE',[campaignId]);
      if(!c)throw new NotFoundException('Campaign not found');
      const [p]=await m.query('SELECT status FROM marketing_campaign_participants WHERE id=$1 AND campaign_id=$2 FOR UPDATE',[pid,campaignId]);
      if(!p)throw new NotFoundException('Participant not found');
      const [old]=await m.query('SELECT * FROM marketing_affiliate_codes WHERE participant_id=$1 FOR UPDATE',[pid]);
      if(input.enabled&&(!['draft','active'].includes(c.status)||!['planned','accepted','content_published'].includes(p.status)))throw new ConflictException('Campaign or participant is closed');
      if(old){
        if(code!==old.code)throw new ConflictException('Existing referral codes cannot be renamed');
        if(input.revision!==old.revision)throw new ConflictException('Code changed; reload before editing');
        await m.query('UPDATE marketing_affiliate_codes SET discount_bps=$2,commission_bps=$3,enabled=$4,revision=revision+1,updated_at=now() WHERE id=$1',[old.id,discount,commission,input.enabled]);
      }else{
        if(input.revision!==undefined)throw new ConflictException('Code does not exist');
        await m.query('INSERT INTO marketing_affiliate_codes(participant_id,code,discount_bps,commission_bps,enabled,created_by) VALUES($1,$2,$3,$4,$5,$6)',[pid,code,discount,commission,input.enabled,actor]);
      }
    });}catch(e){if((e as {code?:string})?.code==='23505')throw new ConflictException('Referral code already exists');throw e;}
    return this.summary(campaignId);
  }
  async orders(campaignId:number,affiliateId:number,before?:number){
    if(before!==undefined)num(before,1,2147483647);
    const rows=await this.db.query(`SELECT o.id,'KORA-'||lpad(o.id::text,GREATEST(7,length(o.id::text)),'0') AS "orderNumber",
      o.created_at AS "createdAt",o.state,o.payment_status AS "paymentStatus",s.status AS "shipmentStatus",
      o.subtotal_minor-o.discount_minor AS "revenueMinor",o.discount_minor AS "discountMinor",a.commission_minor AS "commissionMinor",
      a.direct_cost_minor AS "directCostMinor",(${earned}) IS TRUE AS earned
      FROM marketing_affiliate_orders a JOIN marketing_affiliate_codes k ON k.id=a.affiliate_id
      JOIN marketing_campaign_participants p ON p.id=k.participant_id JOIN commerce_orders o ON o.id=a.order_id
      LEFT JOIN commerce_shipments s ON s.order_id=o.id
      WHERE p.campaign_id=$1 AND k.id=$2 AND ($3::int IS NULL OR o.id<$3) ORDER BY o.id DESC LIMIT 51`,[campaignId,affiliateId,before??null]);
    return {items:rows.slice(0,50),nextBefore:rows.length>50?rows[49].id:null};
  }
  async cost(campaignId:number,orderId:number,value:unknown,actor:number){
    const cost=value===null?null:num(value,0,2147483647);
    const rows=await this.db.query(`UPDATE marketing_affiliate_orders a SET direct_cost_minor=$3,cost_updated_by=$4,cost_updated_at=now()
      FROM marketing_affiliate_codes k JOIN marketing_campaign_participants p ON p.id=k.participant_id
      WHERE a.order_id=$2 AND a.affiliate_id=k.id AND p.campaign_id=$1 RETURNING a.order_id`,[campaignId,orderId,cost,actor]);
    // TypeORM PostgreSQL UPDATE may return [rows, count].
    if(!(Array.isArray(rows[0])?rows[0].length:rows.length))throw new NotFoundException('Attributed order not found');
    return this.summary(campaignId);
  }
}
