import type { CardCondition } from '../types';

export const CONDITION_MULTIPLIERS: Record<CardCondition, number> = {
  nearMint: 1,
  lightlyPlayed: 0.85,
  moderatelyPlayed: 0.7,
  heavilyPlayed: 0.5,
  damaged: 0.3,
};

export function applyConditionMultiplier(marketPrice: number, condition: CardCondition): number {
  return roundMoney(marketPrice * CONDITION_MULTIPLIERS[condition]);
}

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export function formatUsd(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value);
}

export function formatEur(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) return '—';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'EUR' }).format(value);
}
