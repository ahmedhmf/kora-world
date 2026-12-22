import { describe, expect, it } from 'vitest';
import { buildInfluencerPayload, newInfluencer, toInfluencerInput, type Influencer } from './influencer.model';

describe('marketing creator form', () => {
  it('defaults to Egypt and discovered, without inventing social data', () => {
    expect(newInfluencer()).toMatchObject({ country: 'EG', status: 'discovered', profiles: [] });
  });

  it('normalizes payload while keeping unknown and zero follower counts distinct', () => {
    const input = newInfluencer();
    input.name = ' Creator ';
    input.country = 'eg';
    input.businessEmail = ' ';
    input.profiles = [
      { platform: 'instagram', username: ' @CREATOR ', profileUrl: 'https://instagram.com/creator', sourceUrl: null, verified: false, followers: null },
      { platform: 'tiktok', username: 'creator', profileUrl: 'https://tiktok.com/@creator', sourceUrl: null, verified: false, followers: 0 },
    ];
    const payload = buildInfluencerPayload(input);
    expect(payload).toMatchObject({ name: 'Creator', country: 'EG', businessEmail: null });
    expect(payload.profiles[0]).toMatchObject({ username: 'creator', followers: null });
    expect(payload.profiles[1].followers).toBe(0);
  });

  it('copies profile data for editing without mutating server results', () => {
    const creator: Influencer = { ...newInfluencer(), id: 1, createdAt: '', updatedAt: '',
      profiles: [{ id: 2, platform: 'instagram', username: 'creator', followers: 100,
        sourceUrl: 'https://instagram.com/creator', profileUrl: 'https://instagram.com/creator', verifiedAt: '2025-01-01' }] };
    const edit = toInfluencerInput(creator);
    expect(edit.profiles[0].verified).toBe(true);
    edit.profiles[0].followers = 200;
    expect(creator.profiles[0].followers).toBe(100);
  });
});
