import { IsBoolean, IsIn, IsInt, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
export const categories = ['football skills','football coaches','football challenges','five-a-side football','equipment reviews','freestyle football','goalkeepers','handball'] as const;
export type ScoutProvider = 'openai' | 'youtube';

export class ScoutSettingsInput {
  @IsIn(['openai', 'youtube']) provider: ScoutProvider;
  @IsBoolean() scheduleEnabled: boolean;
  @IsInt() @Min(0) @Max(23) scheduleHour: number;
  @IsIn(categories) category: string;
  @IsInt() @Min(0) @Max(10000000) minFollowers: number;
  @IsInt() @Min(0) @Max(10000000) maxFollowers: number;
  @IsInt() @Min(1) @Max(20) candidateLimit: number;
  @IsInt() @Min(1) @Max(100) monthlyRunLimit: number;
  @IsInt() @Min(0) @Max(10000) monthlyBudgetCents: number;
}
export class ScoutImportInput {
  @IsString() @Matches(/^[A-Z]{2}$/) country: string;
  @IsString() @MaxLength(150) name: string;
}
