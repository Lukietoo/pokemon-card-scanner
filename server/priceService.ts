import type {
  CardMatch,
  CardPriceQuote,
  CatalogCard,
  LookupRequest,
  LookupResponse,
  VariantPrice,
} from '../src/types';
import {
  buildSearchQuery,
  isConfidentMatch,
  isNonCardLookup,
  rankCatalogMatches,
  recoverLookupFromRawText,
  scoreCatalogCard,
} from '../src/pricing/fuzzyMatch';
import { catalogCardFromMatch } from './pokemonTcg';
import { lookupCacheKey, nameNumberKey } from '../src/pricing/lookupKey';
import { formatOverlayQuote, type OverlayQuote } from '../src/pricing/overlay';
import {
  getPokemonTcgCard,
  getTcgdexQuote,
  matchFromCatalog,
  quoteFromPokemonTcg,
  searchPokemonTcg,
  UpstreamError,
} from './pokemonTcg';
import { InflightGroup, MemoryCache } from './cache';

export interface FallbackRecord {
  id: string;
  name: string;
  number: string;
  hp?: string | null;
  rarity?: string | null;
  setName?: string;
  printedTotal?: number | null;
  images?: { small?: string; large?: string };
  tcgplayer?: { url?: string | null; updatedAt?: string | null; prices?: Record<string, VariantPrice> };
  cardmarket?: { url?: string | null; updatedAt?: string | null; prices?: Record<string, number | null> };
}

export interface PriceServiceOptions {
  catalog: CatalogCard[];
  fallbackPrices: Record<string, FallbackRecord>;
  searchLive?: (query: string, pageSize?: number) => Promise<CardMatch[]>;
  getLiveCard?: (cardId: string) => Promise<{ match: CardMatch; quote: CardPriceQuote }>;
  getSecondaryQuote?: (cardId: string) => Promise<CardPriceQuote>;
  now?: () => number;
  liveTtlMs?: number;
  fallbackTtlMs?: number;
  searchTtlMs?: number;
  /** Cap on entries per in-memory cache (LRU); defaults to DEFAULT_MAX_CACHE_ENTRIES. */
  maxCacheEntries?: number;
}

type UpstreamProvider = 'pokemontcg' | 'tcgdex';

export class PriceService {
  private readonly catalog: CatalogCard[];
  private readonly matchCatalog: CatalogCard[];
  private readonly fallbackPrices: Record<string, FallbackRecord>;
  private readonly searchLive: (query: string, pageSize?: number) => Promise<CardMatch[]>;
  private readonly getLiveCard: (cardId: string) => Promise<{ match: CardMatch; quote: CardPriceQuote }>;
  private readonly getSecondaryQuote: (cardId: string) => Promise<CardPriceQuote>;
  private readonly now: () => number;
  private readonly liveTtlMs: number;
  private readonly fallbackTtlMs: number;

  private readonly searchCache: MemoryCache<CardMatch[]>;
  private readonly priceCache: MemoryCache<CardPriceQuote>;
  private readonly cardCache: MemoryCache<CardMatch>;
  private readonly overlayCache: MemoryCache<OverlayQuote>;
  private readonly lookupCache: MemoryCache<LookupResponse>;

  private readonly searchInflight = new InflightGroup<CardMatch[]>();
  private readonly priceInflight = new InflightGroup<CardPriceQuote>();
  private readonly cardInflight = new InflightGroup<CardMatch | undefined>();
  private readonly overlayInflight = new InflightGroup<OverlayQuote | null>();
  private readonly lookupInflight = new InflightGroup<LookupResponse>();

  private readonly cooldownUntil: Record<UpstreamProvider, number> = {
    pokemontcg: 0,
    tcgdex: 0,
  };
  private lastUpstreamError: string | null = null;

  constructor(options: PriceServiceOptions) {
    this.catalog = options.catalog;
    this.fallbackPrices = options.fallbackPrices;
    this.matchCatalog = mergeMatchCatalog(options.catalog, options.fallbackPrices);
    this.searchLive = options.searchLive ?? searchPokemonTcg;
    this.getLiveCard = options.getLiveCard ?? getPokemonTcgCard;
    this.getSecondaryQuote = options.getSecondaryQuote ?? getTcgdexQuote;
    this.now = options.now ?? Date.now;
    this.liveTtlMs = options.liveTtlMs ?? 10 * 60 * 1000;
    this.fallbackTtlMs = options.fallbackTtlMs ?? 45 * 1000;
    const maxEntries = options.maxCacheEntries;
    this.searchCache = new MemoryCache<CardMatch[]>(options.searchTtlMs ?? 10 * 60 * 1000, maxEntries);
    this.priceCache = new MemoryCache<CardPriceQuote>(this.liveTtlMs, maxEntries);
    this.cardCache = new MemoryCache<CardMatch>(30 * 60 * 1000, maxEntries);
    this.overlayCache = new MemoryCache<OverlayQuote>(this.liveTtlMs, maxEntries);
    this.lookupCache = new MemoryCache<LookupResponse>(60 * 1000, maxEntries);
  }

  stats() {
    return {
      catalogSize: this.catalog.length,
      fallbackCards: Object.keys(this.fallbackPrices).length,
      priceCacheSize: this.priceCache.size,
      overlayCacheSize: this.overlayCache.size,
      lookupCacheSize: this.lookupCache.size,
      upstreamCoolingDown: this.upstreamCoolingDown('pokemontcg') || this.upstreamCoolingDown('tcgdex'),
      providersCoolingDown: {
        pokemontcg: this.upstreamCoolingDown('pokemontcg'),
        tcgdex: this.upstreamCoolingDown('tcgdex'),
      },
      lastUpstreamError: this.lastUpstreamError,
    };
  }

  peekOverlay(name?: string, number?: string): OverlayQuote | undefined {
    return this.overlayCache.peek(nameNumberKey(name, number));
  }

  async lookup(query: LookupRequest): Promise<LookupResponse> {
    if (isNonCardLookup(query)) {
      return { query, matches: [], liveApiAvailable: false };
    }
    query = recoverLookupFromRawText(query, this.matchCatalog);
    if (isNonCardLookup(query)) {
      return { query, matches: [], liveApiAvailable: false };
    }
    const cacheKey = lookupCacheKey(query);
    const cached = this.lookupCache.peek(cacheKey);
    if (cached) {
      return {
        ...cached,
        matches: cached.matches.map((match) =>
          match.price
            ? {
                ...match,
                price: {
                  ...match.price,
                  source: match.price.source === 'live' ? 'cached' : match.price.source,
                },
              }
            : match,
        ),
      };
    }

    return this.lookupInflight.run(cacheKey, async () => {
      const raced = this.lookupCache.peek(cacheKey);
      if (raced) return raced;
      const result = await this.lookupUncached(query);
      this.lookupCache.set(cacheKey, result);
      const top = result.matches[0];
      if (top?.price) {
        this.overlayCache.set(nameNumberKey(top.name, top.collectorNumber), formatOverlayQuote(top));
        this.overlayCache.set(nameNumberKey(query.name, query.collectorNumber), formatOverlayQuote(top));
      }
      return result;
    });
  }

  async overlay(name?: string, number?: string): Promise<OverlayQuote | null> {
    if (isNonCardLookup({ name, collectorNumber: number })) return null;
    const key = nameNumberKey(name, number);
    const cached = this.overlayCache.peek(key);
    if (cached) {
      return {
        ...cached,
        cached: true,
        source: cached.source === 'live' ? 'cached' : cached.source,
      };
    }

    return this.overlayInflight.run(key, async () => {
      const raced = this.overlayCache.peek(key);
      if (raced) {
        return {
          ...raced,
          cached: true,
          source: raced.source === 'live' ? 'cached' : raced.source,
        };
      }

      const lookup = await this.lookup({ name, collectorNumber: number });
      const match = lookup.matches[0];
      if (!match) return null;
      const quote = formatOverlayQuote(match);
      this.overlayCache.set(key, quote);
      this.overlayCache.set(nameNumberKey(match.name, match.collectorNumber), quote);
      return quote;
    });
  }

  async resolveCard(cardId: string): Promise<CardMatch | undefined> {
    const cached = this.cardCache.peek(cardId);
    if (cached) return cached;

    return this.cardInflight.run(cardId, async () => {
      const raced = this.cardCache.peek(cardId);
      if (raced) return raced;

      if (!this.upstreamCoolingDown('pokemontcg')) {
        try {
          const live = await this.getLiveCard(cardId);
          this.cardCache.set(cardId, live.match);
          this.rememberPrice(cardId, live.quote, this.liveTtlMs);
          return live.match;
        } catch (error) {
          this.noteUpstreamFailure('pokemontcg', error);
        }
      }

      const local = this.matchCatalog.find((card) => card.id === cardId);
      if (!local) return undefined;
      const match = matchFromCatalog(local);
      this.cardCache.set(cardId, match);
      return match;
    });
  }

  async resolvePrice(cardId: string): Promise<CardPriceQuote> {
    const cached = this.priceCache.get(cardId);
    if (cached?.fresh) {
      return decorateCachedQuote(cached.value);
    }

    return this.priceInflight.run(cardId, async () => {
      const raced = this.priceCache.get(cardId);
      if (raced?.fresh) return decorateCachedQuote(raced.value);
      return this.resolvePriceUncached(cardId, raced?.value);
    });
  }

  private async lookupUncached(query: LookupRequest): Promise<LookupResponse> {
    let liveApiAvailable = false;
    let matches: CardMatch[] = [];
    const lucene = buildSearchQuery(query);
    const searchKey = lucene || lookupCacheKey(query);

    const cachedSearch = this.searchCache.peek(searchKey);
    if (cachedSearch) {
      matches = cachedSearch;
      liveApiAvailable = matches.length > 0;
    } else if (lucene && !this.upstreamCoolingDown('pokemontcg')) {
      try {
        matches = await this.searchInflight.run(searchKey, () => this.searchLive(lucene, 10));
        liveApiAvailable = matches.length > 0;
        if (matches.length) this.searchCache.set(searchKey, matches);
      } catch (error) {
        this.noteUpstreamFailure('pokemontcg', error);
        liveApiAvailable = false;
      }
    }

    const localMatches = rankCatalogMatches(this.matchCatalog, query, 8);
    if (!matches.length) {
      matches = localMatches;
    } else {
      matches = rerankMatches(mergeMatches(matches, localMatches), query, this.matchCatalog).filter((match) =>
        isConfidentMatch(catalogCardFromMatch(match), query),
      );
      if (!matches.length) matches = localMatches;
    }

    const priced = await this.attachPrices(matches);
    return {
      query,
      matches: priced,
      liveApiAvailable:
        liveApiAvailable || priced.some((match) => match.price?.provider === 'pokemontcg' && match.price.source === 'live'),
    };
  }

  private async attachPrices(matches: CardMatch[]): Promise<CardMatch[]> {
    const head = matches.slice(0, 6);
    const pricedHead = await Promise.all(
      head.map(async (match) => {
        try {
          return { ...match, price: await this.resolvePrice(match.id) };
        } catch {
          return match;
        }
      }),
    );
    return pricedHead.concat(matches.slice(6));
  }

  private async resolvePriceUncached(cardId: string, stale?: CardPriceQuote): Promise<CardPriceQuote> {
    if (!this.upstreamCoolingDown('pokemontcg')) {
      try {
        const live = await this.getLiveCard(cardId);
        this.cardCache.set(cardId, live.match);
        this.rememberPrice(cardId, live.quote, this.liveTtlMs);
        return live.quote;
      } catch (error) {
        this.noteUpstreamFailure('pokemontcg', error);
      }
    }

    // A primary outage must not prevent the independent secondary provider from serving prices.
    if (!this.upstreamCoolingDown('tcgdex')) {
      try {
        const tcgdex = await this.getSecondaryQuote(cardId);
        if (Object.keys(tcgdex.tcgplayer?.variants ?? {}).length) {
          this.rememberPrice(cardId, tcgdex, this.liveTtlMs);
          return tcgdex;
        }
      } catch (error) {
        this.noteUpstreamFailure('tcgdex', error);
      }
    }

    if (stale) {
      const cached = {
        ...stale,
        source: 'cached' as const,
        note: 'Upstream APIs were unavailable; returning the last cached quote.',
      };
      this.rememberPrice(cardId, cached, this.fallbackTtlMs);
      return cached;
    }

    const fallback = this.fallbackPrices[cardId];
    if (fallback) {
      const quote = quoteFromFallback(fallback);
      this.rememberPrice(cardId, quote, this.fallbackTtlMs);
      return quote;
    }

    const empty: CardPriceQuote = {
      cardId,
      source: 'fallback',
      provider: 'local-fallback',
      fetchedAt: new Date(this.now()).toISOString(),
      note: 'No live or cached market price is available for this printing yet.',
      tcgplayer: { variants: {} },
    };
    this.rememberPrice(cardId, empty, this.fallbackTtlMs);
    return empty;
  }

  private rememberPrice(cardId: string, quote: CardPriceQuote, ttlMs: number): void {
    this.priceCache.set(cardId, quote, ttlMs);
  }

  private upstreamCoolingDown(provider: UpstreamProvider): boolean {
    return this.now() < this.cooldownUntil[provider];
  }

  private noteUpstreamFailure(provider: UpstreamProvider, error: unknown): void {
    const kind = error instanceof UpstreamError ? error.kind : 'network';
    this.lastUpstreamError = error instanceof Error ? error.message : 'Upstream request failed';
    // A provider can legitimately lack one printing or reject one query; that is not an outage.
    if (error instanceof UpstreamError && kind === 'http' && (error.status === 400 || error.status === 404)) return;
    const cooldownMs = kind === 'rate-limit' ? 45_000 : 20_000;
    this.cooldownUntil[provider] = Math.max(this.cooldownUntil[provider], this.now() + cooldownMs);
  }
}

export function quoteFromFallback(fallback: FallbackRecord): CardPriceQuote {
  const quote = quoteFromPokemonTcg(
    {
      id: fallback.id,
      name: fallback.name,
      number: fallback.number,
      hp: fallback.hp ?? undefined,
      rarity: fallback.rarity ?? undefined,
      images: fallback.images,
      set: { name: fallback.setName, printedTotal: fallback.printedTotal ?? undefined },
      tcgplayer: fallback.tcgplayer,
      cardmarket: fallback.cardmarket,
    },
    'fallback',
  );
  quote.provider = 'local-fallback';
  quote.note = 'Live price APIs were slow or rate-limited. Showing bundled cached pricing for this iconic card.';
  return quote;
}

function decorateCachedQuote(quote: CardPriceQuote): CardPriceQuote {
  return {
    ...quote,
    source: quote.source === 'live' ? 'cached' : quote.source,
    note: quote.note ?? 'Served from in-memory cache.',
  };
}

function mergeMatchCatalog(catalog: CatalogCard[], fallbackPrices: Record<string, FallbackRecord>): CatalogCard[] {
  const seen = new Set(catalog.map((card) => card.id));
  const extra = Object.values(fallbackPrices)
    .filter((record) => !seen.has(record.id))
    .map(catalogFromFallback);
  return extra.length ? [...catalog, ...extra] : catalog;
}

function catalogFromFallback(record: FallbackRecord): CatalogCard {
  const setId = record.id.split('-')[0] ?? record.id;
  return {
    id: record.id,
    name: record.name,
    number: record.number,
    hp: record.hp ?? null,
    rarity: record.rarity ?? null,
    setId,
    setName: record.setName ?? 'Unknown set',
    printedTotal: record.printedTotal ?? null,
    imageSmall: record.images?.small ?? '',
    imageLarge: record.images?.large ?? record.images?.small ?? '',
  };
}

function mergeMatches(primary: CardMatch[], secondary: CardMatch[]): CardMatch[] {
  const seen = new Set(primary.map((match) => match.id));
  return [...primary, ...secondary.filter((match) => !seen.has(match.id))].slice(0, 8);
}

function rerankMatches(matches: CardMatch[], query: LookupRequest, catalog: CatalogCard[]): CardMatch[] {
  return matches
    .map((match) => ({
      ...match,
      score: Math.round(scoreCatalogCard(catalogCardFromMatch(match), query) * 10) / 10,
    }))
    .sort((a, b) => b.score - a.score)
    .map((match) => {
      const local = catalog.find((card) => card.id === match.id);
      return local ? { ...match, score: Math.round(scoreCatalogCard(local, query) * 10) / 10 } : match;
    });
}

