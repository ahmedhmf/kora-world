import { BadRequestException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { cairoSlot, remainingBudget, ScoutService } from './scout.service';
import { ScoutProviders } from './scout-provider';
import { ScoutSettingsInput } from './scout.dto';
const settings: ScoutSettingsInput = {provider:'openai',scheduleEnabled:false,scheduleHour:8,category:'football skills',
  minFollowers:2000,maxFollowers:30000,candidateLimit:10,monthlyRunLimit:10,monthlyBudgetCents:500};

describe('scout limits and scheduling', () => {
  it('reserves the paid request before execution and blocks exhausted limits', () => {
    expect(remainingBudget(settings,{runs:9,cents:450})).toEqual({reserve:50,allowed:true});
    expect(remainingBudget(settings,{runs:9,cents:451}).allowed).toBe(false);
    expect(remainingBudget(settings,{runs:10,cents:0}).allowed).toBe(false);
    expect(remainingBudget({...settings,monthlyBudgetCents:0},{runs:0,cents:0}).allowed).toBe(false);
    expect(remainingBudget({...settings,provider:'youtube',monthlyBudgetCents:0},{runs:0,cents:0})).toEqual({reserve:0,allowed:true});
  });
  it('computes Cairo local day and hour across UTC midnight and summer', () => {
    expect(cairoSlot(new Date('2026-12-22T22:30:00Z'))).toEqual({day:'2026-12-23',hour:0});
    expect(cairoSlot(new Date('2026-07-01T05:30:00Z'))).toEqual({day:'2026-07-01',hour:8});
  });
  it('does not schedule without provider readiness or accept inverted filters', async () => {
    const db = {query:jest.fn()} as unknown as DataSource;
    const provider = {ready:jest.fn(() => false)} as unknown as ScoutProviders;
    const service = new ScoutService(db,provider);
    await expect(service.updateSettings({...settings,scheduleEnabled:true})).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.updateSettings({...settings,minFollowers:40000})).rejects.toBeInstanceOf(BadRequestException);
    expect(db.query).not.toHaveBeenCalled();
  });
});
