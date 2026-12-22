import { describe, expect, it } from 'vitest';
import { scoutCanRun, ScoutSnapshot } from './scout.model';

const snapshot: ScoutSnapshot = {
  settings:{provider:'openai',scheduleEnabled:false,scheduleHour:8,category:'football skills',minFollowers:2000,
    maxFollowers:30000,candidateLimit:10,monthlyRunLimit:10,monthlyBudgetCents:500},
  usage:{runs:0,cents:0}, runs:[], candidates:[], pending:0,reserveCents:50,
  providers:{enabled:true,openai:true,youtube:false}
};

describe('scout run availability', () => {
  it('only enables configured providers with remaining run and budget capacity', () => {
    expect(scoutCanRun(snapshot)).toBe(true);
    expect(scoutCanRun({...snapshot,providers:{enabled:false,openai:false,youtube:false}})).toBe(false);
    expect(scoutCanRun({...snapshot,usage:{runs:10,cents:0}})).toBe(false);
    expect(scoutCanRun({...snapshot,usage:{runs:9,cents:451}})).toBe(false);
    expect(scoutCanRun({...snapshot,usage:{runs:9,cents:450}})).toBe(true);
  });
  it('blocks duplicate runs and treats YouTube as quota-only', () => {
    expect(scoutCanRun({...snapshot,runs:[{status:'running'} as ScoutSnapshot['runs'][number]]})).toBe(false);
    expect(scoutCanRun({...snapshot,settings:{...snapshot.settings,provider:'youtube',monthlyBudgetCents:0},
      providers:{enabled:true,openai:false,youtube:true}})).toBe(true);
  });
});
