import type { CardMatch, CardPriceQuote, CardVariant, LookupResponse, PriceSource } from '../types';
import { isNonCardLookup } from './fuzzyMatch';
import { nameNumberKey } from './lookupKey';
import { InflightGroup, TtlCache } from './ttlCache';
import { marketPriceForVariant, pickDefaultVariant } from './variants';

export interface OverlayQuote {
  displayName: string;
  setName: string;
  number: string;
  marketPrice: number | null;
  lowPrice: number | null;
  highPrice: number | null;
  variant: CardVariant;
  source: PriceSource;
  fetchedAt: string;
  cardId?: string;
  cached?: boolean;
}

export interface OverlayLookupInput {
  name?: string;
  number?: string;
  collectorNumber?: string;
}

const OVERLAY_TTL_MS = 90_000;
const overlayCache = new TtlCache<OverlayQuote>(OVERLAY_TTL_MS);
const overlayInflight = new InflightGroup<OverlayQuote | null>();

export function formatOverlayQuote(
  match: Pick<CardMatch, 'id' | 'name' | 'setName' | 'number' | 'collectorNumber' | 'price'>,
  quote: CardPriceQuote | undefined = match.price,
): OverlayQuote {
  const variant = pickDefaultVariant(quote);
  const block = quote?.tcgplayer?.variants[variant];
  const market = firstFinite(block?.market, block?.mid, marketPriceForVariant(quote, variant) || null);

  return {
    displayName: match.name,
    setName: match.setName,
    number: match.collectorNumber || match.number,
    marketPrice: market,
    lowPrice: firstFinite(block?.low),
    highPrice: firstFinite(block?.high),
    variant,
    source: quote?.source ?? 'fallback',
    fetchedAt: quote?.fetchedAt ?? new Date().toISOString(),
    cardId: match.id,
    cached: quote?.source === 'cached',
  };
}

export function peekOverlayQuote(name: string, number?: string): OverlayQuote | undefined {
  return overlayCache.peek(nameNumberKey(name, number));
}

export function rememberOverlayQuote(name: string, number: string | undefined, quote: OverlayQuote): void {
  overlayCache.set(nameNumberKey(name, number), quote);
}

export function clearOverlayCache(): void {
  overlayCache.clear();
  overlayInflight.clear();
}

export async function lookupOverlayQuote(input: OverlayLookupInput): Promise<OverlayQuote | null> {
  const number = input.collectorNumber ?? input.number;
  if (isNonCardLookup({ name: input.name, collectorNumber: number })) return null;
  const key = nameNumberKey(input.name, number);
  const cached = overlayCache.peek(key);
  if (cached) return { ...cached, cached: true };

  return overlayInflight.run(key, async () => {
    const raced = overlayCache.peek(key);
    if (raced) return { ...raced, cached: true };

    const overlay = await fetchOverlayQuote(input.name, number);
    if (overlay) {
      overlayCache.set(key, overlay);
      return overlay;
    }

    const lookup = await fetchLookupFallback(input.name, number);
    const match = lookup?.matches[0];
    if (!match) return null;
    const formatted = formatOverlayQuote(match);
    overlayCache.set(key, formatted);
    overlayCache.set(nameNumberKey(match.name, match.collectorNumber), formatted);
    return formatted;
  });
}

async function fetchLookupFallback(name?: string, number?: string): Promise<LookupResponse | null> {
  try {
    const response = await fetch('/api/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, collectorNumber: number }),
    });
    if (!response.ok) return null;
    return (await response.json()) as LookupResponse;
  } catch {
    return null;
  }
}

async function fetchOverlayQuote(name?: string, number?: string): Promise<OverlayQuote | null> {
  const params = new URLSearchParams();
  if (name) params.set('name', name);
  if (number) params.set('number', number);
  if (![...params.keys()].length) return null;

  try {
    const response = await fetch(`/api/overlay?${params.toString()}`);
    if (response.status === 404) return null;
    if (!response.ok) return null;
    return (await response.json()) as OverlayQuote;
  } catch {
    return null;
  }
}

function firstFinite(...values: Array<number | null | undefined>): number | null {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
  }
  return null;
}
