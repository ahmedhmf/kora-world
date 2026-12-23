export const scoutCategories = ['football skills','football coaches','football challenges','five-a-side football','equipment reviews','freestyle football','goalkeepers','handball'];
export interface ScoutSettings {
  provider: 'openai' | 'youtube';
  scheduleEnabled: boolean;
  scheduleHour: number;
  category: string;
  minFollowers: number;
  maxFollowers: number;
  candidateLimit: number;
  monthlyRunLimit: number;
  monthlyBudgetCents: number;
}
export interface ScoutCandidate {
  id: number; runId: number; platform: string; username: string; name: string;
  profileUrl: string; sourceUrl: string; country: string | null; followers: number | null;
  category: string; reason: string; aiRelevance: number | null; createdAt: string;
}
export interface ScoutRun {
  id: number; provider: string; trigger: string; status: 'running' | 'completed' | 'failed';
  reservedCents: number; estimatedCents: number | null; discovered: number; saved: number;
  error: string | null; startedAt: string; finishedAt: string | null;
  usage: { requests: number; inputTokens?: number; outputTokens?: number; toolCalls?: number } | null;
}
export interface ScoutSnapshot {
  settings: ScoutSettings; usage: { runs: number; cents: number }; runs: ScoutRun[];
  candidates: ScoutCandidate[]; pending: number; reserveCents: number;
  providers: { enabled: boolean; openai: boolean; youtube: boolean };
}

export function scoutCanRun(snapshot: ScoutSnapshot): boolean {
  return snapshot.providers[snapshot.settings.provider] &&
    !snapshot.runs.some(run => run.status === 'running') &&
    snapshot.usage.runs < snapshot.settings.monthlyRunLimit &&
    (snapshot.settings.provider === 'youtube' || snapshot.usage.cents + snapshot.reserveCents <= snapshot.settings.monthlyBudgetCents);
}
