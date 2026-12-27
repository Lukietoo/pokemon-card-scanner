import type { CardMatch, CardPriceQuote, CardVariant, CatalogCard, VariantPrice } from '../src/types';
import { collectorNumberLabel, toCardMatch } from '../src/pricing/fuzzyMatch';
import { normalizeVariantKey } from '../src/pricing/variants';

const POKEMONTCG_BASE = 'https://api.pokemontcg.io/v2';
const TCGDEX_BASE = 'https://api.tcgdex.net/v2/en';

export const UPSTREAM_TIMEOUT_MS = 2500;

export type UpstreamErrorKind = 'timeout' | 'rate-limit' | 'server' | 'http' | 'network';

export class UpstreamError extends Error {
  readonly status?: number;
  readonly kind: UpstreamErrorKind;

  constructor(message: string, kind: UpstreamErrorKind, status?: number) {
    super(message);
    this.name = 'UpstreamError';
    this.kind = kind;
    this.status = status;
  }
}

interface PokemonTcgCard {
  id: string;
  name: string;
  number: string;
  hp?: string;
  rarity?: string;
  images?: { small?: string; large?: string };
  set?: { id?: string; name?: string; printedTotal?: number };
  tcgplayer?: {
    url?: string | null;
    updatedAt?: string | null;
    prices?: Record<string, VariantPrice>;
  };
  cardmarket?: {
    url?: string | null;
    updatedAt?: string | null;
    prices?: Record<string, number | null>;
  };
}

export async function fetchJson<T>(url: string, timeoutMs = UPSTREAM_TIMEOUT_MS): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'User-Agent': 'pokemon-card-scanner-demo/0.1',
      },
    });
    if (response.status === 429) {
      throw new UpstreamError(`HTTP 429 for ${url}`, 'rate-limit', 429);
    }
    if (response.status >= 500) {
      throw new UpstreamError(`HTTP ${response.status} for ${url}`, 'server', response.status);
    }
    if (!response.ok) {
      throw new UpstreamError(`HTTP ${response.status} for ${url}`, 'http', response.status);
    }
    return (await response.json()) as T;
  } catch (error) {
    if (error instanceof UpstreamError) throw error;
    if (isAbortError(error)) {
      throw new UpstreamError(`Timed out after ${timeoutMs}ms for ${url}`, 'timeout');
    }
    throw new UpstreamError(error instanceof Error ? error.message : 'Upstream request failed', 'network');
  } finally {
    clearTimeout(timer);
  }
}

function isAbortError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'name' in error && (error as { name: string }).name === 'AbortError');
}

export function mapPokemonTcgCard(card: PokemonTcgCard, score = 100): CardMatch {
  const catalog: CatalogCard = {
    id: card.id,
    name: card.name,
    number: String(card.number),
    hp: card.hp ?? null,
    rarity: card.rarity ?? null,
    setId: card.set?.id ?? card.id.split('-')[0],
    setName: card.set?.name ?? 'Unknown set',
    printedTotal: card.set?.printedTotal ?? null,
    imageSmall: card.images?.small ?? '',
    imageLarge: card.images?.large ?? card.images?.small ?? '',
  };
  return toCardMatch(catalog, score);
}

export function quoteFromPokemonTcg(card: PokemonTcgCard, source: CardPriceQuote['source']): CardPriceQuote {
  const variants: Partial<Record<CardVariant, VariantPrice>> = {};
  for (const [key, value] of Object.entries(card.tcgplayer?.prices ?? {})) {
    const variant = normalizeVariantKey(key);
    if (variant && value) variants[variant] = value;
  }

  const cm = card.cardmarket?.prices ?? {};
  return {
    cardId: card.id,
    source,
    provider: 'pokemontcg',
    fetchedAt: new Date().toISOString(),
    tcgplayer: {
      url: card.tcgplayer?.url,
      updatedAt: card.tcgplayer?.updatedAt,
      variants,
    },
    cardmarket: {
      url: card.cardmarket?.url,
      updatedAt: card.cardmarket?.updatedAt,
      averageSellPrice: numberOrNull(cm.averageSellPrice),
      lowPrice: numberOrNull(cm.lowPrice),
      trendPrice: numberOrNull(cm.trendPrice),
      reverseHoloSell: numberOrNull(cm.reverseHoloSell),
      reverseHoloLow: numberOrNull(cm.reverseHoloLow),
      reverseHoloTrend: numberOrNull(cm.reverseHoloTrend),
      avg1: numberOrNull(cm.avg1),
      avg7: numberOrNull(cm.avg7),
      avg30: numberOrNull(cm.avg30),
    },
  };
}

export async function searchPokemonTcg(query: string, pageSize = 12): Promise<CardMatch[]> {
  const url = `${POKEMONTCG_BASE}/cards?q=${encodeURIComponent(query)}&pageSize=${pageSize}`;
  const payload = await fetchJson<{ data: PokemonTcgCard[] }>(url);
  return (payload.data ?? []).map((card, index) => mapPokemonTcgCard(card, 100 - index));
}

export async function getPokemonTcgCard(
  cardId: string,
): Promise<{ match: CardMatch; quote: CardPriceQuote; raw: PokemonTcgCard }> {
  const payload = await fetchJson<{ data: PokemonTcgCard }>(`${POKEMONTCG_BASE}/cards/${encodeURIComponent(cardId)}`);
  return {
    match: mapPokemonTcgCard(payload.data),
    quote: quoteFromPokemonTcg(payload.data, 'live'),
    raw: payload.data,
  };
}

interface TcgdexCard {
  id: string;
  name: string;
  localId: string | number;
  hp?: number;
  rarity?: string;
  image?: string;
  set?: { id?: string; name?: string; cardCount?: { official?: number } };
  pricing?: {
    tcgplayer?: Record<string, unknown>;
    cardmarket?: Record<string, unknown>;
  };
}

export function tcgdexIdFromPokemonTcg(cardId: string): string {
  const mapped = cardId
    .replace(/^sv3pt5-/, 'sv03.5-')
    .replace(/^sv4pt5-/, 'sv04.5-')
    .replace(/^sv6pt5-/, 'sv06.5-')
    .replace(/^sv8pt5-/, 'sv08.5-')
    .replace(/^sv9-/, 'sv09-')
    .replace(/^sv8-/, 'sv08-')
    .replace(/^sv7-/, 'sv07-')
    .replace(/^sv6-/, 'sv06-')
    .replace(/^sv5-/, 'sv05-')
    .replace(/^sv4-/, 'sv04-')
    .replace(/^sv3-/, 'sv03-')
    .replace(/^sv2-/, 'sv02-')
    .replace(/^sv1-/, 'sv01-')
    .replace(/^swsh45-/, 'swsh4.5-')
    .replace(/^swsh12pt5gg-/, 'swsh12.5gg-')
    .replace(/^swsh12pt5-/, 'swsh12.5-')
    .replace(/^zsv10pt5-/, 'sv10.5b-')
    .replace(/^rsv10pt5-/, 'sv10.5w-')
    .replace(/^me2pt5-/, 'me02.5-')
    .replace(/^me1-/, 'me01-')
    .replace(/^me2-/, 'me02-')
    .replace(/^me3-/, 'me03-')
    .replace(/^me4-/, 'me04-')
    .replace(/^me5-/, 'me05-')
    .replace(/^me6-/, 'me06-');

  const svp = mapped.match(/^svp-(\d+)$/);
  if (svp) return `svp-${svp[1].padStart(3, '0')}`;
  const mega = mapped.match(/^(me0\d(?:\.\d)?)-(\d+)$/);
  if (mega) return `${mega[1]}-${mega[2].padStart(3, '0')}`;
  return mapped;
}

export async function getTcgdexQuote(cardId: string): Promise<CardPriceQuote> {
  const tcgdexId = tcgdexIdFromPokemonTcg(cardId);
  const card = await fetchJson<TcgdexCard>(`${TCGDEX_BASE}/cards/${encodeURIComponent(tcgdexId)}`);
  const tcg = card.pricing?.tcgplayer ?? {};
  const variants: Partial<Record<CardVariant, VariantPrice>> = {};

  for (const [key, value] of Object.entries(tcg)) {
    if (!value || typeof value !== 'object') continue;
    const variant = normalizeVariantKey(key === 'reverse' ? 'reverseHolofoil' : key);
    if (!variant) continue;
    const block = value as Record<string, number | null>;
    variants[variant] = {
      low: numberOrNull(block.lowPrice),
      mid: numberOrNull(block.midPrice),
      high: numberOrNull(block.highPrice),
      market: numberOrNull(block.marketPrice),
      directLow: numberOrNull(block.directLowPrice),
    };
  }

  const cm = card.pricing?.cardmarket ?? {};
  return {
    cardId,
    source: 'live',
    provider: 'tcgdex',
    fetchedAt: new Date().toISOString(),
    note: 'Pokémon TCG API was unavailable; live market prices loaded from TCGdex.',
    tcgplayer: {
      updatedAt: typeof tcg.updated === 'string' ? tcg.updated : null,
      variants,
    },
    cardmarket: {
      updatedAt: typeof cm.updated === 'string' ? cm.updated : null,
      averageSellPrice: numberOrNull(cm.avg),
      lowPrice: numberOrNull(cm.low),
      trendPrice: numberOrNull(cm.trend),
      avg1: numberOrNull(cm.avg1),
      avg7: numberOrNull(cm.avg7),
      avg30: numberOrNull(cm.avg30),
    },
  };
}

export function catalogCardFromMatch(match: CardMatch): CatalogCard {
  return {
    id: match.id,
    name: match.name,
    number: match.number,
    hp: match.hp,
    rarity: match.rarity,
    setId: match.setId,
    setName: match.setName,
    printedTotal: match.printedTotal,
    imageSmall: match.imageSmall,
    imageLarge: match.imageLarge,
  };
}

export function matchFromCatalog(card: CatalogCard, score = 80): CardMatch {
  return {
    ...toCardMatch(card, score),
    collectorNumber: collectorNumberLabel(card),
  };
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
