import type { OcrExtraction } from '../types';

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
  { canonical: 'PR', pattern: 'PR' },
  { canonical: 'H', pattern: 'H' },
];

const PREFIX_ALT = PREFIX_PATTERNS.map((entry) => entry.pattern).join('|');

export function parseOcrText(parts: {
  titleText: string;
  hpText: string;
  numberText: string;
  fullText?: string;
  confidence: number;
  nameConfidence?: number;
  numberConfidence?: number;
}): OcrExtraction {
  const rawText = [parts.titleText, parts.hpText, parts.numberText, parts.fullText].filter(Boolean).join('\n');
  const name = extractName(parts.titleText) ?? extractName(parts.fullText ?? '');
  const hp = extractHp(`${parts.hpText} ${parts.titleText} ${parts.fullText ?? ''}`);
  const collectorNumber =
    extractCollectorNumber(parts.numberText) ??
    recoverGluedCollectorNumber(parts.numberText) ??
    extractCollectorNumber(`${parts.numberText} ${parts.fullText ?? ''}`);

  return {
    rawText,
    name,
    collectorNumber,
    hp,
    confidence: parts.confidence,
    nameConfidence: parts.nameConfidence,
    numberConfidence: parts.numberConfidence,
  };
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
    new RegExp(`\\b(${PREFIX_ALT})\\s*[-:]?\\s*([${DIGIT_CLASS}]{1,3})\\s*\\/\\s*(${PREFIX_ALT})\\s*[-:]?\\s*([${DIGIT_CLASS}]{1,3})\\b`, 'i'),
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

  const standard = prepared.match(
    new RegExp(`\\b([${DIGIT_CLASS}]{1,3}[A-Za-z]?)\\s*\\/\\s*([${DIGIT_CLASS}]{1,3})\\b`),
  );
  if (standard) {
    const left = normalizeStandardLeft(standard[1]);
    const right = normalizeNumericSegment(standard[2]);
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
    return `${normalizeNumericSegment(compactSlash[1])}/${normalizeNumericSegment(compactSlash[2])}`;
  }

  const svp = prepared.match(new RegExp(`\\b([S5]VP)\\s*[-:]?\\s*([${DIGIT_CLASS}]{1,3})\\b`, 'i'));
  if (svp) return `SVP${normalizeNumericSegment(svp[2]).padStart(3, '0')}`;

  const promo = prepared.match(
    new RegExp(`\\b(SWSH|[S5]W[S5]H|SM|[S5]M|XY|BW|[B8]W|SH|[S5]H)\\s*[-:]?\\s*([${DIGIT_CLASS}]{1,3})\\b`, 'i'),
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
    const right = digits.slice(digits.length - totalLen);
    if (left.length >= 1 && left.length <= 3 && Number(right) >= 10) return `${left}/${right}`;
  }
  if (digits.length === 3 && Number(digits.slice(1)) >= 10) return `${digits[0]}/${digits.slice(1)}`;
  return undefined;
}

export function normalizeNumericSegment(value: string): string {
  return value
    .replace(/[Oo]/g, '0')
    .replace(/[Il|]/g, '1')
    .replace(/[Ss]/g, '5')
    .replace(/B/g, '8')
    .replace(/[Zz]/g, '2')
    .replace(/[Gg]/g, '6')
    .replace(/[^0-9]/g, '');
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
