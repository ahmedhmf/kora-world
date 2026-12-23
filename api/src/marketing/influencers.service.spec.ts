import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DataSource } from 'typeorm';
import { InfluencerInput, InfluencerProfileInput, InfluencerQuery } from './influencer.dto';
import { CollaborationStatus, InfluencerProfile, SocialPlatform } from './influencer.entity';
import { InfluencersService, profileKey, verificationDate } from './influencers.service';

const profile = (overrides: Partial<InfluencerProfileInput> = {}): InfluencerProfileInput => ({
  platform: SocialPlatform.Instagram, username: 'creator', profileUrl: 'https://instagram.com/creator',
  followers: null, sourceUrl: null, verified: false, ...overrides,
});
const dto = (profiles: InfluencerProfileInput[] = []): InfluencerInput => ({
  name: 'Creator', country: 'EG', status: CollaborationStatus.Discovered, profiles,
});

describe('marketing influencer validation', () => {
  it('normalizes country and handles and leaves unknown followers null', async () => {
    const input = plainToInstance(InfluencerInput, { ...dto(), name: ' Creator ', country: 'eg',
      profiles: [profile({ username: ' @Creator ' })] });
    expect(await validate(input)).toHaveLength(0);
    expect(input.name).toBe('Creator');
    expect(input.country).toBe('EG');
    expect(input.profiles[0].username).toBe('creator');
    expect(input.profiles[0].followers).toBeNull();
    expect(profileKey(profile({ username: '@CREATOR' }))).toBe('instagram:creator');
  });

  it.each([
    { username: 'bad/handle' }, { followers: -1 }, { followers: 1.5 },
    { profileUrl: 'javascript:alert(1)' }, { sourceUrl: 'file:///tmp/x' },
    { verified: 'true' }, { platform: 'unknown' },
  ])('rejects invalid profile data %j', async patch => {
    const input = plainToInstance(InfluencerInput, { ...dto(), profiles: [{ ...profile(), ...patch }] });
    expect(await validate(input)).not.toHaveLength(0);
  });

  it('rejects null nested profile entries and missing profiles', async () => {
    expect(await validate(plainToInstance(InfluencerInput, { ...dto(), profiles: [null] }))).not.toHaveLength(0);
    expect(await validate(plainToInstance(InfluencerInput, { ...dto(), profiles: undefined }))).not.toHaveLength(0);
  });

  it('validates pagination and verification filters', async () => {
    expect(await validate(plainToInstance(InfluencerQuery, { limit: '100', verification: 'verified' }))).toHaveLength(0);
    expect(await validate(plainToInstance(InfluencerQuery, { limit: '101', verification: 'maybe' }))).not.toHaveLength(0);
  });

  it('requires source evidence and never invents verification dates', () => {
    expect(verificationDate(profile())).toBeNull();
    expect(() => verificationDate(profile({ verified: true }))).toThrow(BadRequestException);
    const input = profile({ verified: true, sourceUrl: 'https://instagram.com/creator' });
    const date = new Date('2025-01-01');
    const previous = { ...input, verifiedAt: date } as InfluencerProfile;
    expect(verificationDate(input, previous)).toBe(date);
    expect(verificationDate({ ...input, followers: 100 }, previous)).not.toBe(date);
    expect(verificationDate({ ...input, verified: false }, previous)).toBeNull();
  });
});

describe('InfluencersService', () => {
  const transaction = jest.fn();
  const repo = { findOne: jest.fn(), delete: jest.fn() };
  const db = { transaction, getRepository: jest.fn(() => repo) } as unknown as DataSource;
  const service = new InfluencersService(db);
  beforeEach(() => jest.clearAllMocks());

  it('rejects duplicate handles in the same request before opening a transaction', async () => {
    await expect(service.save(dto([profile(), profile({ username: '@CREATOR' })]))).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('requires source evidence before saving', async () => {
    await expect(service.save(dto([profile({ verified: true })]))).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });

  it('maps database uniqueness conflicts', async () => {
    transaction.mockRejectedValueOnce({ code: '23505' });
    await expect(service.save(dto())).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects inverted follower ranges', async () => {
    await expect(service.findAll({ minFollowers: 100, maxFollowers: 50, offset: 0, limit: 25 })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns not found for missing creators and deletes', async () => {
    repo.findOne.mockResolvedValueOnce(null);
    repo.delete.mockResolvedValueOnce({ affected: 0 });
    await expect(service.findOne(44)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.remove(44)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('writes the creator and its profiles inside the same transaction', async () => {
    const creators = { create: () => ({}), save: jest.fn(async value => ({ ...value, id: 12 })) };
    const profiles = { findBy: jest.fn(async () => []), create: (value: object) => value, save: jest.fn(async value => value) };
    transaction.mockImplementationOnce(work => work({ getRepository: (entity: unknown) =>
      entity === InfluencerProfile ? profiles : creators }));
    const saved = await service.save(dto([profile()]));
    expect(saved.id).toBe(12);
    expect(saved.profiles[0]).toMatchObject({ influencerId: 12, username: 'creator', followers: null, verifiedAt: null });
    expect(creators.save).toHaveBeenCalledTimes(1);
    expect(profiles.save).toHaveBeenCalledTimes(1);
  });
});
