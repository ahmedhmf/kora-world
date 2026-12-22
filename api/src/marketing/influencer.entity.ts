import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export enum CollaborationStatus {
  Discovered = 'discovered',
  Approved = 'approved',
  Contacted = 'contacted',
  Negotiating = 'negotiating',
  Accepted = 'accepted',
  ProductSent = 'product_sent',
  ContentPublished = 'content_published',
  ActivePartner = 'active_partner',
  Rejected = 'rejected',
}

export enum SocialPlatform {
  Instagram = 'instagram',
  TikTok = 'tiktok',
  YouTube = 'youtube',
  Facebook = 'facebook',
  Other = 'other',
}

@Entity('marketing_influencers')
@Index('IDX_marketing_influencers_status', ['status'])
@Index('IDX_marketing_influencers_country', ['country'])
export class Influencer {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ length: 150 })
  name: string;

  @Column({ length: 2 })
  country: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  city: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  category: string | null;

  @Column({ type: 'varchar', name: 'business_email', length: 254, nullable: true })
  businessEmail: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'varchar', length: 32, default: CollaborationStatus.Discovered })
  status: CollaborationStatus;

  @OneToMany(() => InfluencerProfile, profile => profile.influencer)
  profiles: InfluencerProfile[];

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}

@Entity('marketing_influencer_profiles')
@Index('UQ_marketing_platform_username', ['platform', 'username'], { unique: true })
@Index('IDX_marketing_profiles_influencer', ['influencerId'])
export class InfluencerProfile {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ name: 'influencer_id' })
  influencerId: number;

  @ManyToOne(() => Influencer, influencer => influencer.profiles, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'influencer_id' })
  influencer: Influencer;

  @Column({ type: 'varchar', length: 20 })
  platform: SocialPlatform;

  @Column({ length: 150 })
  username: string;

  @Column({ name: 'profile_url', length: 2048 })
  profileUrl: string;

  @Column({ type: 'integer', nullable: true })
  followers: number | null;

  @Column({ type: 'varchar', name: 'source_url', length: 2048, nullable: true })
  sourceUrl: string | null;

  @Column({ type: 'timestamptz', name: 'verified_at', nullable: true })
  verifiedAt: Date | null;
}
