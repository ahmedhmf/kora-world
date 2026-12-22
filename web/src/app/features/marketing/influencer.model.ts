export const collaborationStatuses = [
  'discovered', 'approved', 'contacted', 'negotiating', 'accepted',
  'product_sent', 'content_published', 'active_partner', 'rejected',
] as const;
export type CollaborationStatus = typeof collaborationStatuses[number];

export const socialPlatforms = ['instagram', 'tiktok', 'youtube', 'facebook', 'other'] as const;
export type SocialPlatform = typeof socialPlatforms[number];

export interface ProfileInput {
  platform: SocialPlatform;
  username: string;
  profileUrl: string;
  followers: number | null;
  sourceUrl: string | null;
  verified: boolean;
}

export interface InfluencerInput {
  name: string;
  country: string;
  city: string | null;
  category: string | null;
  businessEmail: string | null;
  notes: string | null;
  status: CollaborationStatus;
  profiles: ProfileInput[];
}

export interface InfluencerProfile extends Omit<ProfileInput, 'verified'> {
  id: number;
  verifiedAt: string | null;
}

export interface Influencer extends Omit<InfluencerInput, 'profiles'> {
  id: number;
  profiles: InfluencerProfile[];
  createdAt: string;
  updatedAt: string;
}

export interface InfluencerPage {
  items: Influencer[];
  total: number;
  offset: number;
  limit: number;
}

export const statusLabel = (status: CollaborationStatus) => ({
  discovered: 'Discovered', approved: 'Approved', contacted: 'Contacted',
  negotiating: 'Negotiating', accepted: 'Collaboration accepted', product_sent: 'Product sent',
  content_published: 'Content published', active_partner: 'Active partner', rejected: 'Rejected',
})[status];

export function newInfluencer(): InfluencerInput {
  return { name: '', country: 'EG', city: null, category: null, businessEmail: null, notes: null,
    status: 'discovered', profiles: [] };
}

export function toInfluencerInput(creator: Influencer): InfluencerInput {
  const { name, country, city, category, businessEmail, notes, status } = creator;
  return { name, country, city, category, businessEmail, notes, status,
    profiles: creator.profiles.map(({ platform, username, profileUrl, followers, sourceUrl, verifiedAt }) =>
      ({ platform, username, profileUrl, followers, sourceUrl, verified: !!verifiedAt })) };
}

export function buildInfluencerPayload(draft: InfluencerInput): InfluencerInput {
  return {
    ...draft, name: draft.name.trim(), country: draft.country.trim().toUpperCase(),
    city: draft.city?.trim() || null, category: draft.category?.trim() || null,
    businessEmail: draft.businessEmail?.trim() || null, notes: draft.notes?.trim() || null,
    profiles: draft.profiles.map(profile => ({
      ...profile, username: profile.username.trim().replace(/^@/, '').toLowerCase(),
      profileUrl: profile.profileUrl.trim(), sourceUrl: profile.sourceUrl?.trim() || null,
    })),
  };
}
