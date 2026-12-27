import type { LookupRequest } from '../types';
import { normalizeName, parseCollectorNumber } from './fuzzyMatch';

export function nameNumberKey(name?: string | null, number?: string | null): string {
  const parsed = parseCollectorNumber(number);
  const normalizedName = normalizeName(name ?? '');
  const collector = parsed.number ?? '';
  const printedTotal = parsed.printedTotal != null ? String(parsed.printedTotal) : '';
  return `${normalizedName}|${collector}|${printedTotal}`;
}

export function lookupCacheKey(query: LookupRequest): string {
  if (query.name || query.collectorNumber) {
    return nameNumberKey(query.name, query.collectorNumber);
  }
  const raw = normalizeName(query.rawText ?? '');
  const hp = (query.hp ?? '').replace(/\D/g, '');
  return `raw:${raw}|hp:${hp}`;
}
