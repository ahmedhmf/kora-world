import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { WarehouseService } from '../../warehouse/warehouse.service';
import { CampaignInput, CampaignQuery, CampaignStatus, GiftDispatchInput, GiftInput, ParticipantInput, ParticipantStatus, ParticipantUpdateInput } from './campaign.dto';
const activeGiftStatuses = "('approved','dispatched','delivered')";
const campaignFields = `c.id,c.name,c.objective,c.start_date::text AS "startDate",c.end_date::text AS "endDate",c.budget_minor AS "budgetMinor",c.status,c.notes,
  c.created_at AS "createdAt",c.updated_at AS "updatedAt",
  (SELECT count(*)::int FROM marketing_campaign_participants p WHERE p.campaign_id=c.id) AS "participantCount",
  (SELECT coalesce(sum(g.total_minor),0)::int FROM marketing_gifts g WHERE g.campaign_id=c.id AND g.status IN ${activeGiftStatuses}) AS "committedMinor",
  (SELECT coalesce(sum(g.total_minor),0)::int FROM marketing_gifts g WHERE g.campaign_id=c.id AND g.status IN ('dispatched','delivered')) AS "dispatchedMinor"`;
const participantFields = `p.id,p.influencer_id AS "influencerId",i.name AS "influencerName",i.status AS "influencerStatus",p.status,p.deliverables,p.content_url AS "contentUrl",p.notes`;
const giftFields = `g.id,g.participant_id AS "participantId",i.name AS "influencerName",g.status,g.shipping_minor AS "shippingMinor",g.total_minor AS "totalMinor",g.notes,
  g.tracking_reference AS "trackingReference",g.created_at AS "createdAt",g.approved_at AS "approvedAt",g.dispatched_at AS "dispatchedAt",g.delivered_at AS "deliveredAt"`;
const text = (value:string|null|undefined) => value?.trim() || null;

export function giftTotal(input:GiftInput):number {
  if (!input.lines?.length || input.lines.length>20) throw new BadRequestException('Choose 1–20 gift items');
  const keys = new Set<string>();
  let total = input.shippingMinor;
  if (!Number.isInteger(total) || total<0) throw new BadRequestException('Invalid shipping cost');
  for (const line of input.lines) {
    const key=line.productId+':'+line.locationId;
    if (keys.has(key)) throw new BadRequestException('Combine duplicate product/location lines');
    keys.add(key);
    if (!Number.isInteger(line.quantity)||line.quantity<1||line.quantity>1000||!Number.isInteger(line.unitCostMinor)||line.unitCostMinor<0)
      throw new BadRequestException('Invalid gift quantity or cost');
    total+=line.quantity*line.unitCostMinor;
  }
  if (!Number.isSafeInteger(total)||total>1000000000) throw new BadRequestException('Gift cost exceeds supported limit');
  return total;
}

const participantTransitions:Record<ParticipantStatus,ParticipantStatus[]> = {
  planned:['accepted','withdrawn'],accepted:['content_published','completed','withdrawn'],
  content_published:['completed','withdrawn'],completed:[],withdrawn:[],
};

@Injectable()
export class CampaignService {
  constructor(private readonly db:DataSource,private readonly warehouse:WarehouseService) {}

  async list(input:CampaignQuery) {
    const params:unknown[]=[];
    const filters:string[]=[];
    if(input.search?.trim()) {params.push('%'+input.search.trim()+'%');filters.push(`(c.name ILIKE $${params.length} OR c.objective ILIKE $${params.length})`);}
    if(input.status){params.push(input.status);filters.push('c.status=$'+params.length);}
    const where=filters.length?' WHERE '+filters.join(' AND '):'';
    const [{total}]=await this.db.query('SELECT count(*)::int AS total FROM marketing_campaigns c'+where,params);
    const items=await this.db.query('SELECT '+campaignFields+' FROM marketing_campaigns c'+where+
      ' ORDER BY c.id DESC LIMIT $'+(params.length+1)+' OFFSET $'+(params.length+2),[...params,input.limit??25,input.offset??0]);
    return {items,total,offset:input.offset??0,limit:input.limit??25};
  }

  private async detailInTransaction(m:EntityManager,id:number) {
    const [campaign]=await m.query('SELECT '+campaignFields+' FROM marketing_campaigns c WHERE c.id=$1',[id]);
    if(!campaign)throw new NotFoundException('Campaign not found');
    const participants=await m.query('SELECT '+participantFields+' FROM marketing_campaign_participants p JOIN marketing_influencers i ON i.id=p.influencer_id WHERE p.campaign_id=$1 ORDER BY p.id DESC',[id]);
    const gifts=await m.query('SELECT '+giftFields+` FROM marketing_gifts g JOIN marketing_campaign_participants p ON p.id=g.participant_id
      JOIN marketing_influencers i ON i.id=p.influencer_id WHERE g.campaign_id=$1 ORDER BY g.id DESC`,[id]);
    const lines=await m.query(`SELECT l.gift_id AS "giftId",l.id,l.product_id AS "productId",p.name AS "productName",p.article_number AS "articleNumber",
      l.warehouse_id AS "warehouseId",w.name AS "warehouseName",l.location_id AS "locationId",loc.code AS "locationCode",
      l.quantity,l.unit_cost_minor AS "unitCostMinor",l.movement_id::text AS "movementId"
      FROM marketing_gift_lines l JOIN marketing_gifts g ON g.id=l.gift_id JOIN products p ON p.id=l.product_id
      JOIN warehouse_sites w ON w.id=l.warehouse_id JOIN warehouse_locations loc ON loc.id=l.location_id
      WHERE g.campaign_id=$1 ORDER BY l.id`,[id]);
    return {campaign,participants,gifts:gifts.map(g=>({...g,lines:lines.filter(l=>l.giftId===g.id)}))};
  }
  detail(id:number){return this.db.transaction('REPEATABLE READ',m=>this.detailInTransaction(m,id));}

  private validateCampaign(input:CampaignInput){
    if(!input.name.trim()||!input.objective.trim())throw new BadRequestException('Campaign name and objective required');
    if(input.startDate&&input.endDate&&input.startDate>input.endDate)throw new BadRequestException('End date must be on or after start date');
  }
  async create(input:CampaignInput,actor:number){
    this.validateCampaign(input);
    return this.db.transaction(async m=>{
      const [row]=await m.query(`INSERT INTO marketing_campaigns(name,objective,start_date,end_date,budget_minor,notes,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id`,[input.name.trim(),input.objective.trim(),input.startDate||null,input.endDate||null,input.budgetMinor,text(input.notes),actor]);
      return this.detailInTransaction(m,row.id);
    });
  }
  private async lockCampaign(m:EntityManager,id:number){
    const [row]=await m.query('SELECT id,status,budget_minor FROM marketing_campaigns WHERE id=$1 FOR UPDATE',[id]);
    if(!row)throw new NotFoundException('Campaign not found');
    return row;
  }
  private editable(campaign:{status:string}){
    if(!['draft','active'].includes(campaign.status))throw new ConflictException('Campaign is closed');
  }
  private active(campaign:{status:string}){
    if(campaign.status!=='active')throw new ConflictException('Activate the campaign first');
  }
  private async committed(m:EntityManager,id:number){
    const [row]=await m.query('SELECT coalesce(sum(total_minor),0)::int AS total FROM marketing_gifts WHERE campaign_id=$1 AND status IN '+activeGiftStatuses,[id]);
    return Number(row.total);
  }
  async update(id:number,input:CampaignInput){
    this.validateCampaign(input);
    return this.db.transaction(async m=>{
      this.editable(await this.lockCampaign(m,id));
      if(input.budgetMinor<await this.committed(m,id))throw new ConflictException('Budget cannot be lower than committed gift costs');
      await m.query('UPDATE marketing_campaigns SET name=$2,objective=$3,start_date=$4,end_date=$5,budget_minor=$6,notes=$7,updated_at=now() WHERE id=$1',
        [id,input.name.trim(),input.objective.trim(),input.startDate||null,input.endDate||null,input.budgetMinor,text(input.notes)]);
      return this.detailInTransaction(m,id);
    });
  }
  async transition(id:number,target:CampaignStatus){
    return this.db.transaction(async m=>{
      const campaign=await this.lockCampaign(m,id);
      if(campaign.status===target)return this.detailInTransaction(m,id);
      this.editable(campaign);
      const allowed=campaign.status==='draft'?['active','cancelled']:['completed','cancelled'];
      if(!allowed.includes(target))throw new ConflictException('Invalid campaign transition');
      if(target==='completed'||target==='cancelled'){
        const [pending]=await m.query("SELECT id FROM marketing_gifts WHERE campaign_id=$1 AND status IN ('draft','approved','dispatched') LIMIT 1",[id]);
        if(pending)throw new ConflictException('Resolve or cancel outstanding gifts before closing the campaign');
        if(target==='completed'){
          const [open]=await m.query("SELECT id FROM marketing_campaign_participants WHERE campaign_id=$1 AND status NOT IN ('completed','withdrawn') LIMIT 1",[id]);
          if(open)throw new ConflictException('Complete or withdraw remaining participants');
        }else{
          const [sent]=await m.query("SELECT id FROM marketing_gifts WHERE campaign_id=$1 AND status='delivered' LIMIT 1",[id]);
          if(sent)throw new ConflictException('Campaign has delivered gifts; complete it instead');
        }
      }
      await m.query('UPDATE marketing_campaigns SET status=$2,updated_at=now() WHERE id=$1',[id,target]);
      return this.detailInTransaction(m,id);
    });
  }

  private async lockParticipant(m:EntityManager,id:number,pid:number){
    const [person]=await m.query('SELECT * FROM marketing_campaign_participants WHERE campaign_id=$1 AND id=$2 FOR UPDATE',[id,pid]);
    if(!person)throw new NotFoundException('Campaign participant not found');
    return person;
  }
  private async creatorEligible(m:EntityManager,creatorId:number){
    const [creator]=await m.query('SELECT id,status FROM marketing_influencers WHERE id=$1 FOR NO KEY UPDATE',[creatorId]);
    if(!creator)throw new NotFoundException('Creator not found');
    if(creator.status==='rejected')throw new ConflictException('Rejected creator cannot receive campaign gifts');
  }
  async addParticipant(id:number,input:ParticipantInput){
    return this.db.transaction(async m=>{
      this.editable(await this.lockCampaign(m,id));
      await this.creatorEligible(m,input.influencerId);
      const rows=await m.query(`INSERT INTO marketing_campaign_participants(campaign_id,influencer_id,deliverables,notes)
        VALUES($1,$2,$3,$4) ON CONFLICT(campaign_id,influencer_id) DO NOTHING RETURNING id`,[id,input.influencerId,text(input.deliverables),text(input.notes)]);
      if(!rows.length)throw new ConflictException('Creator is already in this campaign');
      return this.detailInTransaction(m,id);
    });
  }
  async updateParticipant(id:number,pid:number,input:ParticipantUpdateInput){
    return this.db.transaction(async m=>{
      this.editable(await this.lockCampaign(m,id));
      const person=await this.lockParticipant(m,id,pid);
      if(person.status!==input.status&&!participantTransitions[person.status as ParticipantStatus].includes(input.status))throw new ConflictException('Invalid participant status transition');
      if(input.status==='content_published'&&!text(input.contentUrl))throw new BadRequestException('Provide the public content URL');
      if(input.status==='completed'||input.status==='withdrawn'){
        const [pending]=await m.query("SELECT id FROM marketing_gifts WHERE participant_id=$1 AND status IN ('draft','approved','dispatched') LIMIT 1",[pid]);
        if(pending)throw new ConflictException('Resolve outstanding gifts before closing this participant');
      }
      await m.query('UPDATE marketing_campaign_participants SET status=$3,deliverables=$4,content_url=$5,notes=$6,updated_at=now() WHERE campaign_id=$1 AND id=$2',
        [id,pid,input.status,text(input.deliverables),text(input.contentUrl),text(input.notes)]);
      return this.detailInTransaction(m,id);
    });
  }

  async inventory(search?:string){
    const pattern='%'+(search?.trim()||'')+'%';
    return this.db.query(`SELECT s.product_id AS "productId",p.name AS "productName",p.article_number AS "articleNumber",
      l.id AS "locationId",l.code AS "locationCode",w.id AS "warehouseId",w.name AS "warehouseName",s.quantity,
      GREATEST(s.quantity-warehouse_reserved_peak(s.location_id,s.product_id,NULL,statement_timestamp(),'infinity'::timestamptz,NULL)
        -commerce_reserved_quantity(s.location_id,s.product_id),0)::int AS "locationFree"
      FROM warehouse_stock s JOIN products p ON p.id=s.product_id AND p.is_active
      JOIN warehouse_locations l ON l.id=s.location_id AND l.is_active JOIN warehouse_sites w ON w.id=l.warehouse_id AND w.is_active
      WHERE s.quantity>0 AND (p.name ILIKE $1 OR p.article_number ILIKE $1 OR w.name ILIKE $1 OR l.code ILIKE $1)
      ORDER BY p.name,w.name,l.code LIMIT 100`,[pattern]);
  }
  private async checkLines(m:EntityManager,input:GiftInput){
    for(const line of input.lines){
      const [found]=await m.query(`SELECT p.id FROM products p JOIN warehouse_stock s ON s.product_id=p.id
        JOIN warehouse_locations l ON l.id=s.location_id JOIN warehouse_sites w ON w.id=l.warehouse_id
        WHERE p.id=$1 AND l.id=$2 AND w.id=$3 AND p.is_active AND l.is_active AND w.is_active`,[line.productId,line.locationId,line.warehouseId]);
      if(!found)throw new BadRequestException('Select an active product and warehouse stock location');
    }
  }
  private async insertLines(m:EntityManager,giftId:number,input:GiftInput){
    for(const line of input.lines){
      await m.query(`INSERT INTO marketing_gift_lines(gift_id,product_id,warehouse_id,location_id,quantity,unit_cost_minor) VALUES($1,$2,$3,$4,$5,$6)`,
        [giftId,line.productId,line.warehouseId,line.locationId,line.quantity,line.unitCostMinor]);
    }
  }
  async saveGift(id:number,input:GiftInput,actor:number,giftId?:number){
    const total=giftTotal(input);
    return this.db.transaction(async m=>{
      this.editable(await this.lockCampaign(m,id));
      const person=await this.lockParticipant(m,id,input.participantId);
      if(!['planned','accepted','content_published'].includes(person.status))throw new ConflictException('Participant is closed');
      await this.creatorEligible(m,person.influencer_id);
      await this.checkLines(m,input);
      let gid=giftId;
      if(gid===undefined){
        const [g]=await m.query(`INSERT INTO marketing_gifts(campaign_id,participant_id,shipping_minor,total_minor,notes,created_by)
          VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[id,input.participantId,input.shippingMinor,total,text(input.notes),actor]);
        gid=g.id;
      }else{
        const gift=await this.lockGift(m,id,gid);
        if(gift.status!=='draft')throw new ConflictException('Only draft gifts can be edited');
        await m.query('UPDATE marketing_gifts SET participant_id=$3,shipping_minor=$4,total_minor=$5,notes=$6,updated_at=now() WHERE campaign_id=$1 AND id=$2',[id,gid,input.participantId,input.shippingMinor,total,text(input.notes)]);
        await m.query('DELETE FROM marketing_gift_lines WHERE gift_id=$1',[gid]);
      }
      await this.insertLines(m,gid!,input);
      return this.detailInTransaction(m,id);
    });
  }
  private async lockGift(m:EntityManager,id:number,gid:number){
    const [gift]=await m.query('SELECT * FROM marketing_gifts WHERE campaign_id=$1 AND id=$2 FOR UPDATE',[id,gid]);
    if(!gift)throw new NotFoundException('Gift not found');
    return gift;
  }
  async giftAction(id:number,gid:number,action:'approve'|'dispatch'|'deliver'|'cancel',actor:number,input:GiftDispatchInput={}){
    return this.db.transaction(async m=>{
      const campaign=await this.lockCampaign(m,id);
      const gift=await this.lockGift(m,id,gid);
      const target=({approve:'approved',dispatch:'dispatched',deliver:'delivered',cancel:'cancelled'})[action];
      if(gift.status===target || action==='dispatch'&&gift.status==='delivered')return this.detailInTransaction(m,id);
      this.editable(campaign);
      if(action==='cancel'){
        if(!['draft','approved'].includes(gift.status))throw new ConflictException('Dispatched gifts cannot be cancelled');
        await m.query("UPDATE marketing_gifts SET status='cancelled',updated_at=now() WHERE id=$1",[gid]);
      }else if(action==='approve'){
        this.active(campaign);
        if(gift.status!=='draft')throw new ConflictException('Only draft gifts can be approved');
        const person=await this.lockParticipant(m,id,gift.participant_id);
        if(!['accepted','content_published'].includes(person.status))throw new ConflictException('Participant must accept collaboration before gift approval');
        await this.creatorEligible(m,person.influencer_id);
        if(Number(gift.total_minor)+await this.committed(m,id)>campaign.budget_minor)throw new ConflictException('Gift exceeds remaining campaign budget');
        await m.query("UPDATE marketing_gifts SET status='approved',approved_at=now(),approved_by=$2,updated_at=now() WHERE id=$1",[gid,actor]);
      }else if(action==='dispatch'){
        this.active(campaign);
        if(gift.status!=='approved')throw new ConflictException('Approve the gift before dispatch');
        const person=await this.lockParticipant(m,id,gift.participant_id);
        if(!['accepted','content_published'].includes(person.status))throw new ConflictException('Participant must remain accepted');
        await this.creatorEligible(m,person.influencer_id);
        const lines=await m.query(`SELECT product_id AS "productId",warehouse_id AS "warehouseId",location_id AS "locationId",quantity
          FROM marketing_gift_lines WHERE gift_id=$1 ORDER BY product_id,location_id`,[gid]);
        if(!lines.length)throw new ConflictException('Gift contains no items');
        const movements=await this.warehouse.issueMarketingGiftInTransaction(m,lines,'MKT-GIFT-'+gid,actor);
        for(const movement of movements)await m.query('UPDATE marketing_gift_lines SET movement_id=$4 WHERE gift_id=$1 AND product_id=$2 AND location_id=$3',
          [gid,movement.productId,movement.locationId,movement.movementId]);
        await m.query("UPDATE marketing_gifts SET status='dispatched',dispatched_at=now(),dispatched_by=$2,tracking_reference=$3,updated_at=now() WHERE id=$1",[gid,actor,text(input.trackingReference)]);
      }else{
        if(gift.status!=='dispatched')throw new ConflictException('Dispatch the gift before recording delivery');
        await m.query("UPDATE marketing_gifts SET status='delivered',delivered_at=now(),delivered_by=$2,updated_at=now() WHERE id=$1",[gid,actor]);
      }
      return this.detailInTransaction(m,id);
    });
  }
}
