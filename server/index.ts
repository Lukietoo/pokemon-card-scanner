import cors from 'cors';
import express from 'express';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CardMatch, CardPriceQuote, CatalogCard, LookupRequest, LookupResponse, VariantPrice } from '../src/types';
import { buildSearchQuery, rankCatalogMatches, scoreCatalogCard } from '../src/pricing/fuzzyMatch';
import {
  catalogCardFromMatch,
  getPokemonTcgCard,
  getTcgdexQuote,
  matchFromCatalog,
  quoteFromPokemonTcg,
  searchPokemonTcg,
} from './pokemonTcg';
import { MemoryCache } from './cache';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT ?? (process.env.NODE_ENV === 'production' ? 3000 : 3001));

interface FallbackRecord {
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

const catalog = JSON.parse(await readFile(path.join(__dirname, 'data/catalog.json'), 'utf8')) as CatalogCard[];
const fallbackPrices = JSON.parse(
  await readFile(path.join(__dirname, 'data/fallback-prices.json'), 'utf8'),
) as Record<string, FallbackRecord>;

const searchCache = new MemoryCache<CardMatch[]>(10 * 60 * 1000);
const priceCache = new MemoryCache<CardPriceQuote>(15 * 60 * 1000);
const cardCache = new MemoryCache<CardMatch>(30 * 60 * 1000);

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    catalogSize: catalog.length,
    fallbackCards: Object.keys(fallbackPrices).length,
  });
});

app.post('/api/lookup', async (req, res) => {
  try {
    const query = (req.body ?? {}) as LookupRequest;
    res.json(await lookup(query));
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Lookup failed' });
  }
});

app.get('/api/cards/search', async (req, res) => {
  try {
    const query: LookupRequest = {
      name: stringParam(req.query.name),
      collectorNumber: stringParam(req.query.number) ?? stringParam(req.query.collectorNumber),
      hp: stringParam(req.query.hp),
      rawText: stringParam(req.query.q),
    };
    res.json(await lookup(query));
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Search failed' });
  }
});

app.get('/api/cards/:id', async (req, res) => {
  try {
    const match = await resolveCard(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Card not found' });
      return;
    }
    const price = await resolvePrice(req.params.id);
    res.json({ ...match, price });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Card fetch failed' });
  }
});

app.get('/api/prices/:id', async (req, res) => {
  try {
    res.json(await resolvePrice(req.params.id));
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Price fetch failed' });
  }
});

if (process.env.NODE_ENV === 'production') {
  const dist = path.join(ROOT, 'dist');
  app.use(express.static(dist));
  app.get(/.*/, (_req, res) => {
    res.sendFile(path.join(dist, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Pokémon card scanner API listening on http://localhost:${PORT}`);
});

async function lookup(query: LookupRequest): Promise<LookupResponse> {
  query = recoverQueryFromRawText(query);
  const cacheKey = JSON.stringify(query);
  const cached = searchCache.get(cacheKey);
  if (cached?.fresh) {
    const matches = await attachPrices(cached.value);
    return { query, matches, liveApiAvailable: matches.some((match) => match.price?.source === 'live') };
  }

  let liveApiAvailable = false;
  let matches: CardMatch[] = [];
  const lucene = buildSearchQuery(query);

  if (lucene) {
    try {
      matches = await searchPokemonTcg(lucene, 10);
      liveApiAvailable = matches.length > 0;
    } catch {
      liveApiAvailable = false;
    }
  }

  if (!matches.length) {
    matches = rankCatalogMatches(catalog, query, 8);
  } else {
    matches = rerankMatches(mergeMatches(matches, rankCatalogMatches(catalog, query, 8)), query);
  }

  searchCache.set(cacheKey, matches);
  const priced = await attachPrices(matches);
  return {
    query,
    matches: priced,
    liveApiAvailable:
      liveApiAvailable || priced.some((match) => match.price?.provider === 'pokemontcg' && match.price.source === 'live'),
  };
}

async function attachPrices(matches: CardMatch[]): Promise<CardMatch[]> {
  const priced: CardMatch[] = [];
  for (const match of matches.slice(0, 6)) {
    try {
      priced.push({ ...match, price: await resolvePrice(match.id) });
    } catch {
      priced.push(match);
    }
  }
  return priced.concat(matches.slice(6));
}

async function resolveCard(cardId: string): Promise<CardMatch | undefined> {
  const cached = cardCache.get(cardId);
  if (cached?.fresh) return cached.value;

  try {
    const live = await getPokemonTcgCard(cardId);
    cardCache.set(cardId, live.match);
    priceCache.set(cardId, live.quote);
    return live.match;
  } catch {
    const local = catalog.find((card) => card.id === cardId);
    if (!local) return undefined;
    const match = matchFromCatalog(local);
    cardCache.set(cardId, match);
    return match;
  }
}

async function resolvePrice(cardId: string): Promise<CardPriceQuote> {
  const cached = priceCache.get(cardId);
  if (cached?.fresh) {
    return {
      ...cached.value,
      source: cached.value.source === 'live' ? 'cached' : cached.value.source,
      note: cached.value.note ?? 'Served from in-memory cache.',
    };
  }

  try {
    const live = await getPokemonTcgCard(cardId);
    priceCache.set(cardId, live.quote);
    cardCache.set(cardId, live.match);
    return live.quote;
  } catch {
    // Continue to secondary live source, then bundled fallback.
  }

  try {
    const tcgdex = await getTcgdexQuote(cardId);
    if (Object.keys(tcgdex.tcgplayer?.variants ?? {}).length) {
      priceCache.set(cardId, tcgdex);
      return tcgdex;
    }
  } catch {
    // Fall through to cached iconic prices.
  }

  if (cached) {
    return {
      ...cached.value,
      source: 'cached',
      note: 'Upstream APIs were unavailable; returning the last cached quote.',
    };
  }

  const fallback = fallbackPrices[cardId];
  if (fallback) {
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

  return {
    cardId,
    source: 'fallback',
    provider: 'local-fallback',
    fetchedAt: new Date().toISOString(),
    note: 'No live or cached market price is available for this printing yet.',
    tcgplayer: { variants: {} },
  };
}

function mergeMatches(primary: CardMatch[], secondary: CardMatch[]): CardMatch[] {
  const seen = new Set(primary.map((match) => match.id));
  return [...primary, ...secondary.filter((match) => !seen.has(match.id))].slice(0, 8);
}

function rerankMatches(matches: CardMatch[], query: LookupRequest): CardMatch[] {
  return matches
    .map((match) => ({
      ...match,
      score: Math.round(scoreCatalogCard(catalogCardFromMatch(match), query) * 10) / 10,
    }))
    .sort((a, b) => b.score - a.score);
}

function stringParam(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function recoverQueryFromRawText(query: LookupRequest): LookupRequest {
  const raw = query.rawText ?? '';
  if (!raw) return query;

  const recovered: LookupRequest = { ...query };
  if (!recovered.collectorNumber) {
    const slash = raw.replace(/[|\\]/g, '/').match(/\b([A-Za-z]{0,4}\d{1,3}[A-Za-z]?)\s*\/\s*(\d{1,3})\b/);
    if (slash) recovered.collectorNumber = `${slash[1]}/${slash[2]}`;
  }
  if (!recovered.hp) {
    const hp = raw.match(/\bHP\s*[:\-]?\s*(\d{2,3})\b/i) ?? raw.match(/\b(\d{2,3})\s*HP\b/i);
    if (hp) recovered.hp = hp[1];
  }
  if (!recovered.name) {
    const haystack = raw.toLowerCase();
    const names = [...new Set(catalog.map((card) => card.name))].sort((a, b) => b.length - a.length);
    const hit = names.find((name) => haystack.includes(name.toLowerCase()));
    if (hit) recovered.name = hit;
  }
  return recovered;
}
