import type { CatalogCard, CardMatch, LookupRequest } from '../types';

export function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/pok[eé]mon/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseCollectorNumber(value?: string | null): { number?: string; printedTotal?: number } {
  if (!value) return {};
  const cleaned = value.replace(/\s+/g, '');
  const slash = cleaned.match(/([A-Za-z]*\d+[A-Za-z]?)\/(\d{1,3})/);
  if (slash) {
    return { number: stripLeadingZeros(slash[1]), printedTotal: Number(slash[2]) };
  }
  const bare = cleaned.match(/([A-Za-z]*\d+[A-Za-z]?)/);
  if (bare) return { number: stripLeadingZeros(bare[1]) };
  return {};
}

function stripLeadingZeros(value: string): string {
  const match = value.match(/^([A-Za-z]*)(0*)(\d+)([A-Za-z]*)$/);
  if (!match) return value;
  return `${match[1]}${match[3]}${match[4]}`;
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i += 1) {
    let last = i;
    prev[0] = i + 1;
    for (let j = 0; j < b.length; j += 1) {
      const next = a[i] === b[j] ? last : Math.min(last, prev[j], prev[j + 1]) + 1;
      last = prev[j + 1];
      prev[j + 1] = next;
    }
  }
  return prev[b.length];
}

export function nameSimilarity(a: string, b: string): number {
  const left = normalizeName(a);
  const right = normalizeName(b);
  if (!left || !right) return 0;
  if (left === right) return 1;
  if (left.includes(right) || right.includes(left)) return 0.9;
  const distance = levenshtein(left, right);
  return Math.max(0, 1 - distance / Math.max(left.length, right.length));
}

export function collectorNumberLabel(card: Pick<CatalogCard, 'number' | 'printedTotal'>): string {
  return card.printedTotal ? `${card.number}/${card.printedTotal}` : card.number;
}

export function scoreCatalogCard(card: CatalogCard, query: LookupRequest): number {
  let score = 0;
  const parsed = parseCollectorNumber(query.collectorNumber);
  const queryName = query.name ? normalizeName(query.name) : '';

  if (queryName) {
    const similarity = nameSimilarity(queryName, card.name);
    score += similarity * 70;
    if (similarity < 0.45) score -= 25;
  }

  if (parsed.number) {
    if (stripLeadingZeros(card.number) === parsed.number) score += 28;
    else score -= 8;
  }

  if (parsed.printedTotal && card.printedTotal === parsed.printedTotal) {
    score += 32;
  } else if (parsed.printedTotal && card.printedTotal && card.printedTotal !== parsed.printedTotal) {
    score -= 20;
  }

  if (query.hp && card.hp && String(card.hp) === String(query.hp).replace(/\D/g, '')) {
    score += 8;
  }

  if (query.rawText) {
    const haystack = normalizeName(query.rawText);
    if (haystack.includes(normalizeName(card.name))) score += 36;
  }

  return score;
}

export function rankCatalogMatches(catalog: CatalogCard[], query: LookupRequest, limit = 8): CardMatch[] {
  const scored = catalog
    .map((card) => ({ card, score: scoreCatalogCard(card, query) }))
    .filter((row) => row.score >= 28)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);

  return scored.map(({ card, score }) => toCardMatch(card, score));
}

export function toCardMatch(card: CatalogCard, score: number): CardMatch {
  return {
    id: card.id,
    name: card.name,
    number: card.number,
    printedTotal: card.printedTotal,
    collectorNumber: collectorNumberLabel(card),
    hp: card.hp,
    rarity: card.rarity,
    setId: card.setId,
    setName: card.setName,
    imageSmall: card.imageSmall,
    imageLarge: card.imageLarge,
    score: Math.round(score * 10) / 10,
  };
}

export function buildSearchQuery(query: LookupRequest): string {
  const parts: string[] = [];
  if (query.name) {
    const cleaned = query.name.replace(/["\\]/g, '').trim();
    if (cleaned) parts.push(`name:"${cleaned}"`);
  }
  const parsed = parseCollectorNumber(query.collectorNumber);
  if (parsed.number) parts.push(`number:${parsed.number}`);
  if (parsed.printedTotal) parts.push(`set.printedTotal:${parsed.printedTotal}`);
  if (query.hp) {
    const hp = query.hp.replace(/\D/g, '');
    if (hp) parts.push(`hp:${hp}`);
  }
  return parts.join(' ');
}
