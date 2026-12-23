import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Influencer, InfluencerProfile } from './influencer.entity';
import { InfluencerInput, InfluencerProfileInput, InfluencerQuery } from './influencer.dto';

export function profileKey(profile: Pick<InfluencerProfileInput, 'platform' | 'username'>): string {
  return `${profile.platform}:${profile.username.trim().replace(/^@/, '').toLowerCase()}`;
}

export function verificationDate(input: InfluencerProfileInput, existing?: InfluencerProfile): Date | null {
  if (!input.verified) return null;
  if (!input.sourceUrl) throw new BadRequestException('Verified profiles require a source URL');
  if (existing?.verifiedAt && existing.profileUrl === input.profileUrl &&
      existing.sourceUrl === input.sourceUrl && existing.followers === (input.followers ?? null)) {
    return existing.verifiedAt;
  }
  return new Date();
}

@Injectable()
export class InfluencersService {
  constructor(private readonly db: DataSource) {}

  async findAll(query: InfluencerQuery) {
    const { search, status, country, platform, verification, minFollowers, maxFollowers, offset = 0, limit = 25 } = query;
    if (minFollowers !== undefined && maxFollowers !== undefined && minFollowers > maxFollowers) {
      throw new BadRequestException('Minimum followers must not exceed maximum followers');
    }
    const qb = this.db.getRepository(Influencer).createQueryBuilder('i');
    if (status) qb.andWhere('i.status = :status', { status });
    if (country) qb.andWhere('i.country = :country', { country });
    if (search) qb.andWhere(`(i.name ILIKE :search OR i.city ILIKE :search OR i.category ILIKE :search OR
      EXISTS (SELECT 1 FROM marketing_influencer_profiles s WHERE s.influencer_id = i.id AND s.username ILIKE :search))`,
      { search: '%' + search + '%' });
    const constraints = ['p.influencer_id = i.id'];
    if (platform) { constraints.push('p.platform = :platform'); qb.setParameter('platform', platform); }
    if (verification) constraints.push(verification === 'verified' ? 'p.verified_at IS NOT NULL' : 'p.verified_at IS NULL');
    if (minFollowers !== undefined) { constraints.push('p.followers >= :minFollowers'); qb.setParameter('minFollowers', minFollowers); }
    if (maxFollowers !== undefined) { constraints.push('p.followers <= :maxFollowers'); qb.setParameter('maxFollowers', maxFollowers); }
    if (constraints.length > 1) qb.andWhere(`EXISTS (SELECT 1 FROM marketing_influencer_profiles p WHERE ${constraints.join(' AND ')})`);
    const [items, total] = await qb.leftJoinAndSelect('i.profiles', 'profile')
      .orderBy('i.updatedAt', 'DESC').addOrderBy('i.id', 'DESC')
      .skip(offset).take(limit).getManyAndCount();
    return { items, total, offset, limit };
  }

  async findOne(id: number) {
    const influencer = await this.db.getRepository(Influencer).findOne({ where: { id }, relations: { profiles: true } });
    if (!influencer) throw new NotFoundException('Influencer not found');
    return influencer;
  }

  async save(dto: InfluencerInput, id?: number) {
    const keys = new Set<string>();
    for (const profile of dto.profiles) {
      const key = profileKey(profile);
      if (keys.has(key)) throw new BadRequestException('Duplicate platform and username');
      keys.add(key);
      if (profile.verified && !profile.sourceUrl) throw new BadRequestException('Verified profiles require a source URL');
    }
    try {
      return await this.db.transaction(async manager => {
        const influencers = manager.getRepository(Influencer);
        const profiles = manager.getRepository(InfluencerProfile);
        const influencer = id === undefined ? influencers.create() :
          await influencers.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
        if (!influencer) throw new NotFoundException('Influencer not found');
        Object.assign(influencer, {
          name: dto.name, country: dto.country, status: dto.status,
          city: dto.city || null, category: dto.category || null,
          businessEmail: dto.businessEmail || null, notes: dto.notes || null, updatedAt: new Date(),
        });
        const saved = await influencers.save(influencer);
        const existing = await profiles.findBy({ influencerId: saved.id });
        const previous = new Map(existing.map(profile => [profileKey(profile), profile]));
        const removed = existing.filter(profile => !keys.has(profileKey(profile)));
        if (removed.length) await profiles.remove(removed);
        const next = dto.profiles.map(input => {
          const prior = previous.get(profileKey(input));
          return profiles.create({
            id: prior?.id, influencerId: saved.id, platform: input.platform,
            username: input.username.trim().replace(/^@/, '').toLowerCase(),
            profileUrl: input.profileUrl, followers: input.followers ?? null,
            sourceUrl: input.sourceUrl || null, verifiedAt: verificationDate(input, prior),
          });
        });
        saved.profiles = next.length ? await profiles.save(next) : [];
        return saved;
      });
    } catch (error) {
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException('A creator with this platform and username already exists');
      }
      throw error;
    }
  }

  async remove(id: number): Promise<void> {
    try {
      const result = await this.db.getRepository(Influencer).delete(id);
      if (!result.affected) throw new NotFoundException('Influencer not found');
    } catch (error) {
      if ((error as {code?:string}).code === '23503') throw new ConflictException('Creator is linked to a campaign and cannot be deleted');
      throw error;
    }
  }
}
