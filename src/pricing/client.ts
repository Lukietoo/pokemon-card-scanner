import type { CardMatch, CardPriceQuote, LookupRequest, LookupResponse } from '../types';
import { lookupCacheKey } from './lookupKey';
import { formatOverlayQuote, rememberOverlayQuote } from './overlay';
import { InflightGroup, TtlCache } from './ttlCache';

const LOOKUP_TTL_MS = 60_000;
const PRICE_TTL_MS = 60_000;

const lookupCache = new TtlCache<LookupResponse>(LOOKUP_TTL_MS);
const priceCache = new TtlCache<CardPriceQuote>(PRICE_TTL_MS);
const matchCache = new TtlCache<CardMatch>(PRICE_TTL_MS);
const lookupInflight = new InflightGroup<LookupResponse>();
const priceInflight = new InflightGroup<CardPriceQuote>();
const matchInflight = new InflightGroup<CardMatch>();

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export function peekLookup(query: LookupRequest): LookupResponse | undefined {
  return lookupCache.peek(lookupCacheKey(query));
}

export function peekCardPrice(cardId: string): CardPriceQuote | undefined {
  return priceCache.peek(cardId);
}

export function clearPricingClientCache(): void {
  lookupCache.clear();
  priceCache.clear();
  matchCache.clear();
  lookupInflight.clear();
  priceInflight.clear();
  matchInflight.clear();
}

export async function lookupCards(query: LookupRequest): Promise<LookupResponse> {
  const key = lookupCacheKey(query);
  const cached = lookupCache.peek(key);
  if (cached) return cached;

  return lookupInflight.run(key, async () => {
    const raced = lookupCache.peek(key);
    if (raced) return raced;

    const response = await fetch('/api/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(query),
    });
    const result = await readJson<LookupResponse>(response);
    lookupCache.set(key, result);
    const top = result.matches[0];
    if (top?.price) {
      rememberOverlayQuote(top.name, top.collectorNumber, formatOverlayQuote(top));
      rememberOverlayQuote(query.name ?? top.name, query.collectorNumber ?? top.collectorNumber, formatOverlayQuote(top));
      priceCache.set(top.id, top.price);
    }
    return result;
  });
}

export async function fetchCardPrice(cardId: string): Promise<CardPriceQuote> {
  const cached = priceCache.peek(cardId);
  if (cached) {
    return {
      ...cached,
      source: cached.source === 'live' ? 'cached' : cached.source,
    };
  }

  return priceInflight.run(cardId, async () => {
    const raced = priceCache.peek(cardId);
    if (raced) {
      return {
        ...raced,
        source: raced.source === 'live' ? 'cached' : raced.source,
      };
    }
    const response = await fetch(`/api/prices/${encodeURIComponent(cardId)}`);
    const quote = await readJson<CardPriceQuote>(response);
    priceCache.set(cardId, quote);
    return quote;
  });
}

export async function fetchCardMatch(cardId: string): Promise<CardMatch> {
  const cached = matchCache.peek(cardId);
  if (cached) return cached;

  return matchInflight.run(cardId, async () => {
    const raced = matchCache.peek(cardId);
    if (raced) return raced;
    const response = await fetch(`/api/cards/${encodeURIComponent(cardId)}`);
    const match = await readJson<CardMatch>(response);
    matchCache.set(cardId, match);
    if (match.price) {
      priceCache.set(cardId, match.price);
      rememberOverlayQuote(match.name, match.collectorNumber, formatOverlayQuote(match));
    }
    return match;
  });
}

export async function refineCandidates(query: LookupRequest): Promise<CardMatch[]> {
  const result = await lookupCards(query);
  return result.matches;
}
