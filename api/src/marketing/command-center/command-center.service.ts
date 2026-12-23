import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { earnedAffiliateCondition } from '../affiliates/affiliate-earned';
import { OPENAI_RUN_RESERVATION_CENTS, ScoutProviders } from '../scout/scout-provider';
import { Activity, Queues, ScoutOverview, activityTotals, recommendations, safeAmount } from './command-center.model';

const activeCreator="i.status<>'rejected'";
const earnedOrders=`SELECT o.id,p.influencer_id,o.subtotal_minor-o.discount_minor AS revenue_minor,
  a.commission_minor,a.direct_cost_minor,s.delivered_at,
  (SELECT recorded_at FROM commerce_payment_transactions t WHERE t.order_id=o.id AND t.kind='capture' AND t.amount_minor=o.total_minor) AS captured_at
  FROM marketing_affiliate_orders a JOIN marketing_affiliate_codes k ON k.id=a.affiliate_id
  JOIN marketing_campaign_participants p ON p.id=k.participant_id JOIN commerce_orders o ON o.id=a.order_id
  JOIN commerce_shipments s ON s.order_id=o.id WHERE ${earnedAffiliateCondition}`;
const earnedDate="CASE WHEN delivered_at IS NOT NULL AND captured_at IS NOT NULL THEN (greatest(delivered_at,captured_at) AT TIME ZONE 'Africa/Cairo')::date END";
const committedGifts="status IN ('approved','dispatched','delivered')";
const dispatchedGifts="status IN ('dispatched','delivered')";
const followUp=`i.status IN ('contacted','negotiating') AND EXISTS(
  SELECT 1 FROM marketing_outreach_messages m WHERE m.influencer_id=i.id AND m.status='sent'
  GROUP BY m.influencer_id HAVING max(m.sent_at)<=now()-interval '7 days')
  AND NOT EXISTS(SELECT 1 FROM marketing_outreach_messages m WHERE m.influencer_id=i.id AND m.status IN ('draft','approved'))`;
const campaignBudget=`SELECT c.id,c.name,c.status,c.end_date,c.budget_minor,
    coalesce(sum(g.total_minor) FILTER(WHERE g.${committedGifts}),0) AS committed,
    coalesce(sum(g.total_minor) FILTER(WHERE g.${dispatchedGifts}),0) AS dispatched
  FROM marketing_campaigns c LEFT JOIN marketing_gifts g ON g.campaign_id=c.id
  WHERE c.status='active' GROUP BY c.id`;
const amountFields=['newCreators','reviewedCreators','sentMessages','earnedOrders','revenueMinor','commissionMinor','dispatchedGifts','giftMinor'] as const;

@Injectable()
export class CommandCenterService{
  constructor(private readonly db:DataSource,private readonly providers:ScoutProviders){}
  async overview(admin:boolean){
    // All sections agree on one database snapshot and one clock. Do not call Scout.snapshot(),
    // which performs cleanup writes; this endpoint is intentionally read-only.
    return this.db.transaction('REPEATABLE READ',async m=>{
      await m.query('SET TRANSACTION READ ONLY');
      const [window]=await m.query(`SELECT now() AS "asOf",
        (now() AT TIME ZONE 'Africa/Cairo')::date::text AS today,
        ((now() AT TIME ZONE 'Africa/Cairo')::date-7)::text AS "currentFrom",
        ((now() AT TIME ZONE 'Africa/Cairo')::date-1)::text AS "currentTo",
        ((now() AT TIME ZONE 'Africa/Cairo')::date-14)::text AS "previousFrom",
        ((now() AT TIME ZONE 'Africa/Cairo')::date-8)::text AS "previousTo"`);
      const [pipeline]=await m.query(`SELECT count(*)::int AS total,
        count(*) FILTER(WHERE i.status='discovered')::int AS discovered,
        count(*) FILTER(WHERE i.status='approved')::int AS approved,
        count(*) FILTER(WHERE i.status IN ('contacted','negotiating'))::int AS conversations,
        count(*) FILTER(WHERE i.status IN ('accepted','product_sent','content_published','active_partner'))::int AS partners,
        count(*) FILTER(WHERE i.status='rejected')::int AS rejected,
        count(*) FILTER(WHERE ${activeCreator} AND q.reviewed_at IS NOT NULL)::int AS reviewed,
        count(*) FILTER(WHERE ${activeCreator} AND EXISTS(SELECT 1 FROM marketing_influencer_profiles p WHERE p.influencer_id=i.id AND p.verified_at IS NOT NULL))::int AS verified
        FROM marketing_influencers i LEFT JOIN marketing_influencer_qualifications q ON q.influencer_id=i.id`);
      const [queueRow]=await m.query(`SELECT
        (SELECT count(*) FROM marketing_influencers i LEFT JOIN marketing_influencer_qualifications q ON q.influencer_id=i.id WHERE ${activeCreator} AND q.reviewed_at IS NULL)::int AS "needsReview",
        (SELECT count(*) FROM marketing_influencers i WHERE ${activeCreator} AND NOT EXISTS(SELECT 1 FROM marketing_influencer_profiles p WHERE p.influencer_id=i.id AND p.verified_at IS NOT NULL))::int AS "needsVerification",
        (SELECT count(*) FROM marketing_outreach_messages m JOIN marketing_influencers i ON i.id=m.influencer_id WHERE ${activeCreator} AND m.status='draft')::int AS "draftMessages",
        (SELECT count(*) FROM marketing_outreach_messages m JOIN marketing_influencers i ON i.id=m.influencer_id WHERE ${activeCreator} AND m.status='approved')::int AS "readyToSend",
        (SELECT count(*) FROM marketing_influencers i WHERE ${followUp})::int AS "followUp",
        (SELECT count(*) FROM marketing_gifts g JOIN marketing_campaigns c ON c.id=g.campaign_id WHERE c.status IN ('draft','active') AND g.status='draft')::int AS "draftGifts",
        (SELECT count(*) FROM marketing_gifts g JOIN marketing_campaigns c ON c.id=g.campaign_id WHERE c.status='active' AND g.status='approved')::int AS "approvedGifts",
        (SELECT count(*) FROM marketing_gifts WHERE status='dispatched' AND dispatched_at<=now()-interval '7 days')::int AS "deliveryReview",
        (SELECT count(*) FROM marketing_campaign_participants p JOIN marketing_campaigns c ON c.id=p.campaign_id JOIN marketing_influencers i ON i.id=p.influencer_id
          WHERE c.status='active' AND p.status='accepted' AND ${activeCreator} AND nullif(trim(p.content_url),'') IS NULL
          AND EXISTS(SELECT 1 FROM marketing_gifts g WHERE g.participant_id=p.id AND g.status='delivered' AND g.delivered_at<=now()-interval '7 days'))::int AS "contentReview"`);
      const [budget]=await m.query(`WITH active AS (${campaignBudget})
        SELECT count(*)::int AS "activeCampaigns",
        (SELECT count(*)::int FROM marketing_campaigns WHERE status='draft') AS "draftCampaigns",
        coalesce(sum(budget_minor),0)::text AS "budgetMinor",coalesce(sum(committed),0)::text AS "committedMinor",
        count(*) FILTER(WHERE budget_minor>0 AND committed*5>=budget_minor::bigint*4)::int AS "budgetRisk",
        count(*) FILTER(WHERE end_date<$1::date)::int AS "overdueCampaigns" FROM active`,[window.today]);
      const campaigns=await m.query(`WITH active AS (${campaignBudget}) SELECT id,name,end_date::text AS "endDate",
        budget_minor AS "budgetMinor",committed::text AS "committedMinor",dispatched::text AS "dispatchedMinor"
        FROM active ORDER BY (end_date<$1::date) DESC NULLS LAST,
        (budget_minor>0 AND committed*5>=budget_minor::bigint*4) DESC,end_date ASC NULLS LAST,id DESC LIMIT 8`,[window.today]);
      const [lifetime]=await m.query(`WITH earned AS (${earnedOrders})
        SELECT count(*)::int AS "earnedOrders",(SELECT count(*)::int FROM marketing_affiliate_orders) AS "attributedOrders",coalesce(sum(revenue_minor),0)::text AS "revenueMinor",
        coalesce(sum(commission_minor),0)::text AS "commissionMinor",coalesce(sum(direct_cost_minor),0)::text AS "directCostMinor",
        count(*) FILTER(WHERE direct_cost_minor IS NULL)::int AS "missingOrderCosts",
        count(*) FILTER(WHERE delivered_at IS NULL OR captured_at IS NULL)::int AS "unknownRecognitionDates",
        (SELECT coalesce(sum(total_minor),0)::text FROM marketing_gifts WHERE ${dispatchedGifts}) AS "giftMinor"
        FROM earned`);
      // Two complete seven-day Cairo windows, including zero-volume dates. Revenue is recognized on
      // the later of delivery and matching payment capture; later returns/refunds remove it retroactively.
      const rows=await m.query(`WITH days AS (SELECT ($1::date+n)::date AS day FROM generate_series(0,13) n),
        earned AS (${earnedOrders}), events AS (
          SELECT (created_at AT TIME ZONE 'Africa/Cairo')::date AS day,1 AS new_creators,0 AS reviewed,0 AS sent,0 AS orders,0 AS revenue,0 AS commission,0 AS gifts,0 AS gift_cost FROM marketing_influencers
          UNION ALL SELECT (reviewed_at AT TIME ZONE 'Africa/Cairo')::date,0,1,0,0,0,0,0,0 FROM marketing_influencer_qualifications WHERE reviewed_at IS NOT NULL
          UNION ALL SELECT (sent_at AT TIME ZONE 'Africa/Cairo')::date,0,0,1,0,0,0,0,0 FROM marketing_outreach_messages WHERE status='sent' AND sent_at IS NOT NULL
          UNION ALL SELECT ${earnedDate},0,0,0,1,revenue_minor,commission_minor,0,0 FROM earned
          UNION ALL SELECT (dispatched_at AT TIME ZONE 'Africa/Cairo')::date,0,0,0,0,0,0,1,total_minor FROM marketing_gifts WHERE ${dispatchedGifts} AND dispatched_at IS NOT NULL
        )
        SELECT d.day::text AS day,coalesce(sum(e.new_creators),0)::int AS "newCreators",coalesce(sum(e.reviewed),0)::int AS "reviewedCreators",
        coalesce(sum(e.sent),0)::int AS "sentMessages",coalesce(sum(e.orders),0)::int AS "earnedOrders",
        coalesce(sum(e.revenue),0)::text AS "revenueMinor",coalesce(sum(e.commission),0)::text AS "commissionMinor",
        coalesce(sum(e.gifts),0)::int AS "dispatchedGifts",coalesce(sum(e.gift_cost),0)::text AS "giftMinor"
        FROM days d LEFT JOIN events e ON e.day=d.day GROUP BY d.day ORDER BY d.day`,[window.previousFrom]);
      const days=rows.map(row=>({day:row.day,...Object.fromEntries(amountFields.map(key=>[key,safeAmount(row[key])])) as unknown as Activity}));
      const previous=activityTotals(days.slice(0,7)),current=activityTotals(days.slice(7));
      const creators=await m.query(`WITH earned AS (${earnedOrders}), weekly AS (
        SELECT influencer_id,count(*)::int AS "earnedOrders",sum(revenue_minor)::text AS "revenueMinor",sum(commission_minor)::text AS "commissionMinor"
        FROM earned WHERE ${earnedDate} BETWEEN $1::date AND $2::date GROUP BY influencer_id)
        SELECT i.id,i.name,w."earnedOrders",w."revenueMinor",w."commissionMinor"
        FROM weekly w JOIN marketing_influencers i ON i.id=w.influencer_id
        ORDER BY w."revenueMinor"::numeric DESC,i.id LIMIT 5`,[window.currentFrom,window.currentTo]);
      let scout:ScoutOverview|null=null;
      if(admin){
        const [settings]=await m.query(`SELECT provider,schedule_enabled AS "scheduleEnabled",monthly_run_limit AS "monthlyRunLimit",monthly_budget_cents AS "monthlyBudgetCents"
          FROM marketing_scout_settings WHERE id=1`);
        const [usage]=await m.query(`SELECT count(*)::int AS runs,coalesce(sum(greatest(reserved_cents,coalesce(estimated_cents,0))),0)::int AS cents
          FROM marketing_scout_runs WHERE started_at>=date_trunc('month',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`);
        const [pending]=await m.query("SELECT count(*)::int AS pending FROM marketing_scout_candidates WHERE status='pending'");
        const [latest]=await m.query('SELECT status,started_at AS "startedAt" FROM marketing_scout_runs ORDER BY id DESC LIMIT 1');
        if(settings)scout={...settings,...usage,...pending,enabled:this.providers.enabled(),ready:this.providers.ready(settings.provider),
          latestStatus:latest?.status??null,latestStartedAt:latest?.startedAt??null,
          canRunWithinLimits:usage.runs<settings.monthlyRunLimit&&(settings.provider!=='openai'||usage.cents+OPENAI_RUN_RESERVATION_CENTS<=settings.monthlyBudgetCents)};
      }
      const queues:Queues={...queueRow,missingOrderCosts:lifetime.missingOrderCosts,budgetRisk:budget.budgetRisk,overdueCampaigns:budget.overdueCampaigns};
      const earnedRevenue=safeAmount(lifetime.revenueMinor),commission=safeAmount(lifetime.commissionMinor),gift=safeAmount(lifetime.giftMinor);
      const direct=safeAmount(lifetime.directCostMinor),investment=safeAmount(commission+gift);
      const contribution=lifetime.missingOrderCosts===0?earnedRevenue-direct-investment:null;
      return {window,pipeline,queues,week:{current,previous,days:days.slice(7)},
        budget:{activeCampaigns:budget.activeCampaigns,draftCampaigns:budget.draftCampaigns,budgetMinor:safeAmount(budget.budgetMinor),committedMinor:safeAmount(budget.committedMinor)},
        campaigns:campaigns.map(c=>({...c,committedMinor:safeAmount(c.committedMinor),dispatchedMinor:safeAmount(c.dispatchedMinor)})),
        lifetime:{...lifetime,revenueMinor:earnedRevenue,commissionMinor:commission,giftMinor:gift,directCostMinor:direct,contributionMinor:contribution,roi:contribution!==null&&investment>0?contribution/investment*100:null},
        creators:creators.map(c=>({...c,revenueMinor:safeAmount(c.revenueMinor),commissionMinor:safeAmount(c.commissionMinor)})),
        scout,recommendations:recommendations(queues,scout,current)};
    });
  }
}
