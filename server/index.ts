import cors from 'cors';
import express from 'express';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CatalogCard, LookupRequest } from '../src/types';
import { PriceService, type FallbackRecord } from './priceService';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT ?? (process.env.NODE_ENV === 'production' ? 3000 : 3001));

const catalog = JSON.parse(await readFile(path.join(__dirname, 'data/catalog.json'), 'utf8')) as CatalogCard[];
const fallbackPrices = JSON.parse(
  await readFile(path.join(__dirname, 'data/fallback-prices.json'), 'utf8'),
) as Record<string, FallbackRecord>;

const pricing = new PriceService({ catalog, fallbackPrices });

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    ...pricing.stats(),
  });
});

app.post('/api/lookup', async (req, res) => {
  try {
    const query = (req.body ?? {}) as LookupRequest;
    res.json(await pricing.lookup(query));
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
    res.json(await pricing.lookup(query));
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Search failed' });
  }
});

app.get('/api/overlay', async (req, res) => {
  try {
    const name = stringParam(req.query.name);
    const number = stringParam(req.query.number) ?? stringParam(req.query.collectorNumber);
    const quote = await pricing.overlay(name, number);
    if (!quote) {
      res.status(404).json({ error: 'No overlay quote for that name and number' });
      return;
    }
    res.json(quote);
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Overlay lookup failed' });
  }
});

app.get('/api/cards/:id', async (req, res) => {
  try {
    const match = await pricing.resolveCard(req.params.id);
    if (!match) {
      res.status(404).json({ error: 'Card not found' });
      return;
    }
    const price = await pricing.resolvePrice(req.params.id);
    res.json({ ...match, price });
  } catch (error) {
    res.status(500).json({ error: error instanceof Error ? error.message : 'Card fetch failed' });
  }
});

app.get('/api/prices/:id', async (req, res) => {
  try {
    res.json(await pricing.resolvePrice(req.params.id));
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

function stringParam(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}
