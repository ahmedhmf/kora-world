import { BadRequestException, ConflictException } from '@nestjs/common';
import { EntityManager } from 'typeorm';

export function normalizeAffiliateCode(value:unknown):string|undefined {
  if(value===undefined||value===null||value==='')return undefined;
  if(typeof value!=='string'||value.length>40)throw new BadRequestException('Invalid referral code');
  const code=value.trim().toUpperCase();
  if(!/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(code))throw new BadRequestException('Invalid referral code');
  return code;
}
export function rateAmount(amount:number,bps:number):number{
  return Math.floor((amount*bps+5000)/10000);
}
export type AppliedAffiliate={id:number;code:string;discountBps:number;commissionBps:number;discountMinor:number;commissionMinor:number};
export async function resolveAffiliate(m:EntityManager,code:string|undefined,subtotal:number,lock=false):Promise<AppliedAffiliate|null>{
  if(!code)return null;
  if(lock){
    const [ids]=await m.query(`SELECT a.id,p.id AS participant_id,p.campaign_id,p.influencer_id
      FROM marketing_affiliate_codes a JOIN marketing_campaign_participants p ON p.id=a.participant_id WHERE a.code=$1`,[code]);
    if(!ids)throw new ConflictException('Referral code is unavailable; remove it or review your quote');
    // Match campaign/gift write ordering before taking any product/stock locks.
    await m.query('SELECT id FROM marketing_campaigns WHERE id=$1 FOR SHARE',[ids.campaign_id]);
    await m.query('SELECT id FROM marketing_campaign_participants WHERE id=$1 FOR SHARE',[ids.participant_id]);
    await m.query('SELECT id FROM marketing_influencers WHERE id=$1 FOR SHARE',[ids.influencer_id]);
    await m.query('SELECT id FROM marketing_affiliate_codes WHERE id=$1 FOR SHARE',[ids.id]);
  }
  const [a]=await m.query(`SELECT a.id,a.code,a.discount_bps,a.commission_bps FROM marketing_affiliate_codes a
    JOIN marketing_campaign_participants p ON p.id=a.participant_id JOIN marketing_campaigns c ON c.id=p.campaign_id
    JOIN marketing_influencers i ON i.id=p.influencer_id
    WHERE a.code=$1 AND a.enabled AND c.status='active' AND p.status IN ('accepted','content_published')
    AND i.status<>'rejected' AND (c.start_date IS NULL OR c.start_date<=(now() AT TIME ZONE 'Africa/Cairo')::date)
    AND (c.end_date IS NULL OR c.end_date>=(now() AT TIME ZONE 'Africa/Cairo')::date)`,[code]);
  if(!a)throw new ConflictException('Referral code is unavailable; remove it or review your quote');
  return priceAffiliate({id:a.id,code:a.code,discountBps:a.discount_bps,commissionBps:a.commission_bps},subtotal);
}
export function priceAffiliate(a:Omit<AppliedAffiliate,'discountMinor'|'commissionMinor'>,subtotal:number):AppliedAffiliate{
  const discountMinor=Math.min(subtotal-1,rateAmount(subtotal,a.discountBps));
  return {...a,discountMinor,commissionMinor:rateAmount(subtotal-discountMinor,a.commissionBps)};
}
export async function recordAffiliate(m:EntityManager,orderId:number,a:AppliedAffiliate|null){
  if(a)await m.query(`INSERT INTO marketing_affiliate_orders(order_id,affiliate_id,code,discount_bps,commission_bps,discount_minor,commission_minor)
    VALUES($1,$2,$3,$4,$5,$6,$7)`,[orderId,a.id,a.code,a.discountBps,a.commissionBps,a.discountMinor,a.commissionMinor]);
}
