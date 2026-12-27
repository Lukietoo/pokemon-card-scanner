import type { CatalogCard, CardMatch, LookupRequest } from '../types';

const PROMO_PREFIXES = new Set(['SWSH', 'SVP', 'SM', 'XY', 'BW', 'HGSS', 'DP', 'MEP', 'PR']);
const NAME_ONLY_MIN_SIMILARITY = 0.78;
const NAME_AND_NUMBER_MIN_SIMILARITY = 0.55;

const NON_CARD_PATTERNS: RegExp[] = [
  /\biphone\b/i,
  /\bipad\b/i,
  /\bandroid\b/i,
  /\bstarbucks\b/i,
  /\breceipt\b/i,
  /\bhello\s+world\b/i,
  /\bexit\s+only\b/i,
  /\bchapter\s+\d+\b/i,
  /\$\s*\d+(?:\.\d{1,2})?/,
  /\b(?:sub)?total\b/i,
  /\bthank you\b/i,
  /\bvisa\b/i,
  /\bmastercard\b/i,
];

export function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .replace(/pok[eé]mon/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseCollectorNumber(value?: string | null): { number?: string; printedTotal?: number } {
  if (!value) return {};
  const cleaned = value.replace(/\s+/g, '').replace(/[:#]/g, '');

  const dualPrefixed = cleaned.match(/([A-Za-z]{1,4})(\d{1,3})([A-Za-z]?)\/([A-Za-z]{1,4})(\d{1,3})/);
  if (dualPrefixed) {
    return {
      number: normalizeCollectorToken(`${dualPrefixed[1]}${dualPrefixed[2]}${dualPrefixed[3]}`),
      printedTotal: Number(dualPrefixed[5]),
    };
  }

  const slash = cleaned.match(/([A-Za-z]{0,4}\d{1,3}[A-Za-z]?)\/(\d{1,3})/);
  if (slash) {
    return { number: normalizeCollectorToken(slash[1]), printedTotal: Number(slash[2]) };
  }

  const bare = cleaned.match(/([A-Za-z]{0,4}\d{1,3}[A-Za-z]?)/);
  if (bare) return { number: normalizeCollectorToken(bare[1]) };
  return {};
}

export function normalizeCollectorToken(value: string): string {
  return stripLeadingZeros(value.replace(/\s+/g, '').toUpperCase());
}

export function collectorNumbersMatch(
  cardNumber: string,
  queryNumber: string,
  setId?: string | null,
): boolean {
  const card = normalizeCollectorToken(cardNumber);
  const query = normalizeCollectorToken(queryNumber);
  if (!card || !query) return false;
  if (card === query) return true;

  const cardParts = splitCollectorToken(card);
  const queryParts = splitCollectorToken(query);
  if (!cardParts.digits || cardParts.digits !== queryParts.digits) return false;

  const cardPromo = Boolean(cardParts.prefix && PROMO_PREFIXES.has(cardParts.prefix));
  const queryPromo = Boolean(queryParts.prefix && PROMO_PREFIXES.has(queryParts.prefix));
  const promoSet = Boolean(setId && /p$/i.test(setId));

  if (cardPromo && !queryParts.prefix) return true;
  if (queryPromo && !cardParts.prefix) return promoSet;
  if (queryPromo && cardPromo) return cardParts.prefix === queryParts.prefix;
  return false;
}

export function collectorSearchNumbers(value?: string | null): string[] {
  const parsed = parseCollectorNumber(value);
  if (!parsed.number) return [];
  const variants = new Set<string>([parsed.number]);
  const parts = splitCollectorToken(parsed.number);
  if (parts.prefix && parts.digits) {
    variants.add(`${parts.prefix}${parts.digits.padStart(2, '0')}`);
    variants.add(`${parts.prefix}${parts.digits.padStart(3, '0')}`);
    if (PROMO_PREFIXES.has(parts.prefix)) variants.add(parts.digits);
  } else if (/^\d+$/.test(parsed.number)) {
    variants.add(parsed.number.padStart(2, '0'));
    variants.add(parsed.number.padStart(3, '0'));
  }
  const rawLeft = (value ?? '').replace(/\s+/g, '').split('/')[0];
  if (rawLeft) variants.add(normalizeCollectorToken(rawLeft));
  return [...variants].filter(Boolean);
}

function stripLeadingZeros(value: string): string {
  const match = value.match(/^([A-Za-z]*)(0*)(\d+)([A-Za-z]*)$/);
  if (!match) return value;
  return `${match[1]}${match[3]}${match[4]}`;
}

function splitCollectorToken(value: string): { prefix: string; digits: string; suffix: string } {
  const match = value.match(/^([A-Za-z]*)(\d+)([A-Za-z]*)$/);
  if (!match) return { prefix: '', digits: '', suffix: '' };
  return { prefix: match[1], digits: match[2], suffix: match[3] };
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

export function isNonCardLookup(query: Pick<LookupRequest, 'name' | 'collectorNumber' | 'rawText' | 'hp'>): boolean {
  const text = [query.name, query.rawText].filter(Boolean).join(' ').trim();
  if (!text) return false;
  if (NON_CARD_PATTERNS.some((pattern) => pattern.test(text))) return true;

  const parsed = parseCollectorNumber(query.collectorNumber);
  if (parsed.number) return false;

  const tokens = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (!tokens.length) return true;

  const gibberish = tokens.every((token) => {
    const letters = token.replace(/[^a-z]/g, '');
    const mixed = /[a-z]/.test(token) && /\d/.test(token);
    const vowelless = letters.length >= 3 && !/[aeiouy]/.test(letters);
    return mixed || vowelless || token.length <= 2;
  });
  return gibberish;
}

export function isConfidentMatch(card: CatalogCard, query: LookupRequest): boolean {
  if (isNonCardLookup(query)) return false;

  const parsed = parseCollectorNumber(query.collectorNumber);
  const queryName = query.name ? normalizeName(query.name) : '';
  const similarity = queryName ? nameSimilarity(queryName, card.name) : 0;
  const numberMatch = parsed.number
    ? collectorNumbersMatch(card.number, parsed.number, card.setId)
    : false;
  const totalMatch = parsed.printedTotal != null && card.printedTotal === parsed.printedTotal;
  const totalMismatch =
    parsed.printedTotal != null && card.printedTotal != null && card.printedTotal !== parsed.printedTotal;

  const prefixedNumber = Boolean(parsed.number && /^[A-Z]/.test(parsed.number));

  if (queryName && parsed.number) {
    if (!numberMatch || similarity < NAME_AND_NUMBER_MIN_SIMILARITY) return false;
    if (totalMismatch && !prefixedNumber) return false;
    return true;
  }

  if (queryName) {
    return similarity >= NAME_ONLY_MIN_SIMILARITY;
  }

  if (parsed.number) {
    if (!numberMatch) return false;
    if (parsed.printedTotal != null) return totalMatch || card.printedTotal == null || prefixedNumber;
    return true;
  }

  if (query.rawText) {
    const haystack = normalizeName(query.rawText);
    const cardName = normalizeName(card.name);
    return cardName.length >= 4 && haystack.includes(cardName);
  }

  return false;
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
    if (collectorNumbersMatch(card.number, parsed.number, card.setId)) score += 28;
    else score -= 8;
  }

  if (parsed.printedTotal && card.printedTotal === parsed.printedTotal) {
    score += 32;
  } else if (
    parsed.printedTotal &&
    card.printedTotal &&
    card.printedTotal !== parsed.printedTotal &&
    !(parsed.number && /^[A-Z]/.test(parsed.number))
  ) {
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
  if (isNonCardLookup(query)) return [];
  const scored = catalog
    .map((card) => ({ card, score: scoreCatalogCard(card, query) }))
    .filter((row) => isConfidentMatch(row.card, query))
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
  if (isNonCardLookup(query)) return '';
  const parts: string[] = [];
  if (query.name) {
    const cleaned = query.name.replace(/["\\]/g, '').trim();
    if (cleaned) parts.push(`name:"${cleaned}"`);
  }
  const numbers = collectorSearchNumbers(query.collectorNumber);
  if (numbers.length === 1) parts.push(`number:${numbers[0]}`);
  else if (numbers.length > 1) parts.push(`(${numbers.map((number) => `number:${number}`).join(' OR ')})`);
  const parsed = parseCollectorNumber(query.collectorNumber);
  if (parsed.printedTotal) parts.push(`set.printedTotal:${parsed.printedTotal}`);
  if (query.hp) {
    const hp = query.hp.replace(/\D/g, '');
    if (hp) parts.push(`hp:${hp}`);
  }
  return parts.join(' ');
}

export function recoverLookupFromRawText(query: LookupRequest, catalog: CatalogCard[]): LookupRequest {
  const raw = query.rawText ?? '';
  if (!raw || isNonCardLookup(query)) return query;

  const recovered: LookupRequest = { ...query };
  if (!recovered.collectorNumber) {
    const slash = raw
      .replace(/[|\\]/g, '/')
      .match(/\b([A-Za-z]{0,4}\d{1,3}[A-Za-z]?)\s*\/\s*([A-Za-z]{0,4}\d{1,3})\b/);
    if (slash) recovered.collectorNumber = `${slash[1]}/${slash[2]}`;
    else {
      const promo = raw.match(/\b(SWSH|SVP|SM|XY|BW|HGSS|DP|TG|GG|SV|RC|SH|SL)\s*-?\s*(\d{1,3})\b/i);
      if (promo) recovered.collectorNumber = `${promo[1].toUpperCase()}${promo[2]}`;
    }
  }
  if (!recovered.hp) {
    const hp = raw.match(/\bHP\s*[:\-]?\s*(\d{2,3})\b/i) ?? raw.match(/\b(\d{2,3})\s*HP\b/i);
    if (hp) recovered.hp = hp[1];
  }
  if (!recovered.name) {
    const haystack = raw.toLowerCase();
    const names = [...new Set(catalog.map((card) => card.name))].sort((a, b) => b.length - a.length);
    const exact = names.find((name) => haystack.includes(name.toLowerCase()));
    if (exact) recovered.name = exact;
    else {
      const tokens = normalizeName(raw).split(' ').filter((token) => token.length >= 4);
      const fuzzy = names.find((name) => tokens.some((token) => nameSimilarity(token, name) >= 0.86));
      if (fuzzy) recovered.name = fuzzy;
    }
  }
  return recovered;
}
