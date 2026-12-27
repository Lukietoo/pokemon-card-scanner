import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SETS = [
  'base1', 'base2', 'base3', 'base4', 'base5', 'base6',
  'gym1', 'gym2',
  'neo1', 'neo2', 'neo3', 'neo4',
  'ecard1', 'ecard2', 'ecard3',
  'ex1', 'ex8',
  'dp1',
  'bw1', 'bw11',
  'xy1', 'xy12',
  'sm1', 'sm115',
  'swsh1', 'swsh7', 'swsh9', 'swsh12', 'swsh45',
  'cel25', 'pgo',
  'sv1', 'sv2', 'sv3', 'sv3pt5', 'sv4', 'sv4pt5', 'sv5', 'sv6', 'sv6pt5', 'sv7', 'sv8', 'sv8pt5', 'sv9',
];

const BASE = 'https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/cards/en';
const SETS_URL = 'https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/sets/en.json';

async function fetchSetMeta() {
  const res = await fetch(SETS_URL);
  if (!res.ok) throw new Error(`Failed to load set metadata: HTTP ${res.status}`);
  const sets = await res.json();
  return new Map(sets.map((set) => [set.id, set]));
}

async function fetchSet(setId, setMeta) {
  const url = `${BASE}/${setId}.json`;
  const res = await fetch(url);
  if (!res.ok) {
    console.warn(`skip ${setId}: HTTP ${res.status}`);
    return [];
  }
  const cards = await res.json();
  const meta = setMeta.get(setId);
  return cards.map((card) => ({
    id: card.id,
    name: card.name,
    number: String(card.number),
    hp: card.hp ?? null,
    rarity: card.rarity ?? null,
    subtypes: card.subtypes ?? [],
    supertype: card.supertype ?? null,
    setId: card.set?.id ?? setId,
    setName: card.set?.name ?? meta?.name ?? setId,
    printedTotal: card.set?.printedTotal ?? meta?.printedTotal ?? null,
    imageSmall: card.images?.small ?? `https://images.pokemontcg.io/${setId}/${card.number}.png`,
    imageLarge: card.images?.large ?? `https://images.pokemontcg.io/${setId}/${card.number}_hires.png`,
  }));
}

const setMeta = await fetchSetMeta();
const catalog = [];
for (const setId of SETS) {
  const cards = await fetchSet(setId, setMeta);
  catalog.push(...cards);
  console.log(`${setId}: ${cards.length} cards`);
}

const outDir = path.resolve('server/data');
await mkdir(outDir, { recursive: true });
const outFile = path.join(outDir, 'catalog.json');
await writeFile(outFile, JSON.stringify(catalog));
console.log(`Wrote ${catalog.length} cards to ${outFile}`);
