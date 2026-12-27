import type { OcrExtraction } from '../types';
import { annotateOcrCardGate, type CardOcrExtraction } from './cardGate';

const NAME_BLOCKLIST = [
  'basic',
  'stage',
  'stage1',
  'stage2',
  'pokemon',
  'pokémon',
  'trainer',
  'energy',
  'evolves',
  'put',
  'weakness',
  'resistance',
  'retreat',
  'illus',
  'nintendo',
  'length',
  'weight',
  'flip',
  'discard',
  'search',
  'attach',
];

const DIGIT_CLASS = '0-9OoIl|SsBbZzGg';
const PREFIX_PATTERNS: Array<{ canonical: string; pattern: string }> = [
  { canonical: 'SWSH', pattern: '[S5]W[S5]H' },
  { canonical: 'SVP', pattern: '[S5]VP' },
  { canonical: 'HGSS', pattern: 'HG[S5][S5]' },
  { canonical: 'SM', pattern: '[S5]M' },
  { canonical: 'XY', pattern: 'XY' },
  { canonical: 'BW', pattern: '[B8]W' },
  { canonical: 'TG', pattern: 'T[G6]' },
  { canonical: 'GG', pattern: '[G6][G6]' },
  { canonical: 'SV', pattern: '[S5]V' },
  { canonical: 'RC', pattern: 'RC' },
  { canonical: 'SH', pattern: '[S5]H' },
  { canonical: 'DP', pattern: 'DP' },
  { canonical: 'SL', pattern: '[S5]L' },
  { canonical: 'PR', pattern: 'PR' },
  { canonical: 'H', pattern: 'H' },
];

const PREFIX_ALT = PREFIX_PATTERNS.map((entry) => entry.pattern).join('|');
const WORD_NUMBERS = ['ONE', 'TWO', 'THREE', 'FOUR'] as const;

const KNOWN_PRINTED_TOTALS = new Set([
  62, 64, 82, 102, 105, 111, 132, 144, 147, 165, 182, 186, 75, 66, 53, 90, 91, 92, 95, 97, 98, 99, 100, 101, 103, 106, 107,
  108, 109, 113, 114, 115, 116, 119, 122, 123, 124, 127, 130, 131, 135, 145, 146, 149, 156, 160, 162, 163, 167, 168, 172,
  181, 185, 189, 191, 192, 193, 195, 196, 197, 198, 202, 203, 214, 226, 236, 25, 30, 32, 70, 122,
]);

export function parseOcrText(parts: {
  titleText: string;
  hpText: string;
  numberText: string;
  fullText?: string;
  confidence: number;
  nameConfidence?: number;
  numberConfidence?: number;
}): CardOcrExtraction {
  const rawText = [parts.titleText, parts.hpText, parts.numberText, parts.fullText].filter(Boolean).join('\n');
  const name = extractName(parts.titleText) ?? extractName(parts.fullText ?? '');
  const hp = extractHp(`${parts.hpText} ${parts.titleText} ${parts.fullText ?? ''}`);
  const collectorNumber =
    extractCollectorNumber(parts.numberText) ??
    recoverGluedCollectorNumber(parts.numberText) ??
    extractCollectorNumber(`${parts.numberText} ${parts.fullText ?? ''}`);

  const parsed: OcrExtraction = {
    rawText,
    name,
    collectorNumber,
    hp,
    confidence: parts.confidence,
    nameConfidence: parts.nameConfidence,
    numberConfidence: parts.numberConfidence,
  };
  return annotateOcrCardGate(parsed);
}

export function extractName(text: string): string | undefined {
  const lines = text
    .split(/\n+/)
    .map((line) => line.replace(/[^A-Za-z0-9éÉ.'\-\s]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  for (const line of lines) {
    const withoutHp = line.replace(/\bHP\b.*$/i, '').replace(/\b\d{2,3}\b$/, '').trim();
    const normalized = withoutHp.toLowerCase();
    if (withoutHp.length < 3) continue;
    if (!/[A-Za-z]{3,}/.test(withoutHp)) continue;
    if (NAME_BLOCKLIST.some((word) => normalized === word || normalized.startsWith(`${word} `))) continue;
    if (/^\d+$/.test(withoutHp)) continue;
    return titleCase(stripTrailingOcrJunk(stripOcrNoise(withoutHp)));
  }
  return undefined;
}

export function extractHp(text: string): string | undefined {
  const labeled = text.match(/\bHP\s*[:\-]?\s*(\d{2,3})\b/i) ?? text.match(/\b(\d{2,3})\s*HP\b/i);
  if (labeled) return labeled[1];
  const nearby = text.match(/\b(\d{2,3})\b/);
  if (nearby && Number(nearby[1]) >= 30 && Number(nearby[1]) <= 400) return nearby[1];
  return undefined;
}

export function extractCollectorNumber(text: string): string | undefined {
  if (!text) return undefined;
  const prepared = prepareCollectorText(text);

  const dual = prepared.match(
    new RegExp(
      `\\b(${PREFIX_ALT})\\s*[-:]?\\s*([${DIGIT_CLASS}]{1,3})\\s*\\/\\s*(${PREFIX_ALT})\\s*[-:]?\\s*([${DIGIT_CLASS}]{1,3})\\b`,
      'i',
    ),
  );
  if (dual) {
    const leftPrefix = canonicalPrefix(dual[1]);
    const rightPrefix = canonicalPrefix(dual[3]);
    if (leftPrefix && rightPrefix) {
      return `${leftPrefix}${normalizeNumericSegment(dual[2])}/${rightPrefix}${normalizeNumericSegment(dual[4])}`;
    }
  }

  const prefixedSlash = prepared.match(
    new RegExp(`\\b(${PREFIX_ALT})\\s*[-:]?\\s*([${DIGIT_CLASS}]{1,3}[A-Za-z]?)\\s*\\/\\s*([${DIGIT_CLASS}]{1,3})\\b`, 'i'),
  );
  if (prefixedSlash) {
    const prefix = canonicalPrefix(prefixedSlash[1]);
    if (prefix) {
      return `${prefix}${normalizeNumericSegment(prefixedSlash[2].replace(/[A-Za-z]$/, ''))}${prefixedSlash[2].slice(-1).match(/[A-Za-z]/) ? prefixedSlash[2].slice(-1).toUpperCase() : ''}/${normalizeNumericSegment(prefixedSlash[3])}`;
    }
  }

  const standard = prepared.match(new RegExp(`\\b([${DIGIT_CLASS}]{1,3}[A-Za-z]?)\\s*\\/\\s*([${DIGIT_CLASS}]{1,3})\\b`));
  if (standard) {
    const left = normalizeStandardLeft(standard[1]);
    const right = repairPrintedTotal(normalizeNumericSegment(standard[2]), left);
    if (left && right) return `${left}/${right}`;
  }

  const compact = prepared.replace(/\s+/g, '');
  const compactDual = compact.match(
    new RegExp(`(${PREFIX_ALT})([${DIGIT_CLASS}]{1,3})\\/(${PREFIX_ALT})([${DIGIT_CLASS}]{1,3})`, 'i'),
  );
  if (compactDual) {
    const leftPrefix = canonicalPrefix(compactDual[1]);
    const rightPrefix = canonicalPrefix(compactDual[3]);
    if (leftPrefix && rightPrefix) {
      return `${leftPrefix}${normalizeNumericSegment(compactDual[2])}/${rightPrefix}${normalizeNumericSegment(compactDual[4])}`;
    }
  }

  const compactSlash = compact.match(new RegExp(`([${DIGIT_CLASS}]{1,3})\\/([${DIGIT_CLASS}]{1,3})`));
  if (compactSlash) {
    const left = normalizeNumericSegment(compactSlash[1]);
    return `${left}/${repairPrintedTotal(normalizeNumericSegment(compactSlash[2]), left)}`;
  }

  const wordNumber = prepared.match(new RegExp(`\\b(${WORD_NUMBERS.join('|')})\\b`, 'i'));
  if (wordNumber) return wordNumber[1].toUpperCase();

  const alph = prepared.match(/\bALPH\b/i);
  if (alph) return 'ALPH';

  const shinyLegend = prepared.match(new RegExp(`\\b([S5]L)\\s*[-:]?\\s*([${DIGIT_CLASS}]{1,2})\\b`, 'i'));
  if (shinyLegend) return `SL${normalizeNumericSegment(shinyLegend[2])}`;

  const svp = prepared.match(new RegExp(`\\b([S5]VP)\\s*[-:]?\\s*([${DIGIT_CLASS}]{1,3})\\b`, 'i'));
  if (svp) return `SVP${normalizeNumericSegment(svp[2]).padStart(3, '0')}`;

  const subset = prepared.match(new RegExp(`\\b(TG|GG|SV|RC|SH|SL)\\s*[-:]?\\s*([${DIGIT_CLASS}]{1,3})\\b`, 'i'));
  if (subset) return `${subset[1].toUpperCase()}${normalizeNumericSegment(subset[2])}`;

  const promo = prepared.match(
    new RegExp(
      `\\b(SWSH|[S5]W[S5]H|HGSS|HG[S5][S5]|SM|[S5]M|XY|BW|[B8]W|DP|SH|[S5]H)\\s*[-:]?\\s*([${DIGIT_CLASS}]{1,3})\\b`,
      'i',
    ),
  );
  if (promo) {
    const prefix = canonicalPrefix(promo[1]) ?? promo[1].toUpperCase();
    return `${prefix}${normalizeNumericSegment(promo[2])}`;
  }

  const prCode = prepared.match(/\bPR\s*[-:]?\s*([A-Z]{2,4})\b/i);
  if (prCode) return `PR-${prCode[1].toUpperCase()}`;

  return undefined;
}

export function needsCandidateRefinement(ocr: OcrExtraction): boolean {
  if (ocr.confidence < 62) return true;
  if (!ocr.name || !ocr.collectorNumber) return true;
  if ((ocr.numberConfidence ?? ocr.confidence) < 55) return true;
  return false;
}

export function recoverGluedCollectorNumber(text: string): string | undefined {
  const digits = normalizeNumericSegment(text.replace(/[^0-9OoIl|SsBbZzGg]/g, ''));
  if (digits.length < 3 || digits.length > 6) return undefined;
  for (const totalLen of [3, 2]) {
    if (digits.length <= totalLen) continue;
    const left = digits.slice(0, digits.length - totalLen);
    const right = repairPrintedTotal(digits.slice(digits.length - totalLen), left);
    if (left.length >= 1 && left.length <= 3 && Number(right) >= 10) return `${left}/${right}`;
  }
  if (digits.length === 3 && Number(digits.slice(1)) >= 10) {
    return `${digits[0]}/${repairPrintedTotal(digits.slice(1), digits[0])}`;
  }
  return undefined;
}

export function normalizeNumericSegment(value: string): string {
  return value
    .replace(/[Oo]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/[Ss]/g, '5')
    .replace(/B/g, '8')
    .replace(/b/g, '8')
    .replace(/[Zz]/g, '2')
    .replace(/[Gg]/g, '6')
    .replace(/[^0-9]/g, '');
}

export function repairPrintedTotal(total: string, left?: string): string {
  if (!total) return total;
  if (/^0\d{2}$/.test(total)) return total;
  if (total === '0') return '6';
  const numeric = Number(total);
  const leftNumber = left ? Number(left.replace(/[A-Za-z]/g, '')) : NaN;
  const secretRareLikely = Number.isFinite(leftNumber) && Number.isFinite(numeric) && leftNumber > numeric + 40;

  if (KNOWN_PRINTED_TOTALS.has(numeric) && !secretRareLikely && !/^0\d$/.test(total)) {
    return total;
  }

  if (/^0\d$/.test(total)) {
    for (const lead of ['6', '8', '9', '1', '7']) {
      const candidate = `${lead}${total[1]}`;
      if (KNOWN_PRINTED_TOTALS.has(Number(candidate))) return candidate;
    }
  }

  const suspicious = total.length < 2 || /^0\d$/.test(total) || secretRareLikely || !KNOWN_PRINTED_TOTALS.has(numeric);
  if (!suspicious) return total;
  const repaired = uniqueKnownRepair(total);
  if (repaired) return repaired;
  return total;
}

function uniqueKnownRepair(total: string): string | undefined {
  const swaps: Array<[string, string]> = [
    ['0', '6'],
    ['0', '8'],
    ['6', '0'],
    ['8', '0'],
    ['1', '7'],
    ['3', '8'],
  ];
  const hits = new Set<string>();
  for (let i = 0; i < total.length; i += 1) {
    for (const [from, to] of swaps) {
      if (total[i] !== from) continue;
      const candidate = `${total.slice(0, i)}${to}${total.slice(i + 1)}`;
      if (KNOWN_PRINTED_TOTALS.has(Number(candidate))) hits.add(candidate);
    }
  }
  if (hits.size === 1) return [...hits][0];
  if (hits.has(`6${total.slice(1)}`) && total.startsWith('0')) return `6${total.slice(1)}`;
  return undefined;
}

function prepareCollectorText(text: string): string {
  return text
    .replace(/[|\\]/g, '/')
    .replace(/[⁄∕]/g, '/')
    .replace(/No\.?/gi, ' ')
    .replace(/#/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function canonicalPrefix(value: string): string | undefined {
  const upper = value.toUpperCase();
  for (const entry of PREFIX_PATTERNS) {
    if (new RegExp(`^${entry.pattern}$`, 'i').test(upper)) return entry.canonical;
  }
  return undefined;
}

function normalizeStandardLeft(value: string): string | undefined {
  const suffix = value.match(/[A-Za-z]$/)?.[0]?.toUpperCase() ?? '';
  const digits = normalizeNumericSegment(suffix ? value.slice(0, -1) : value);
  if (!digits) return undefined;
  return `${digits}${suffix && !/[OISBZG]/i.test(suffix) ? suffix : ''}`;
}

function stripOcrNoise(value: string): string {
  const parts = value.split(' ').filter(Boolean);
  while (parts.length > 1 && parts[0].length <= 4 && !/^(ex|gx|v)$/i.test(parts[0])) {
    parts.shift();
  }
  return parts.join(' ');
}

function stripTrailingOcrJunk(value: string): string {
  return value.replace(/\s+[0-9A-Za-z]{1,2}$/g, '').trim();
}

function titleCase(value: string): string {
  return value
    .split(' ')
    .map((part) => {
      if (/^(ex|gx|v|vmax|vstar)$/i.test(part)) return part.toLowerCase() === 'ex' ? 'ex' : part.toUpperCase();
      return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
    })
    .join(' ');
}
