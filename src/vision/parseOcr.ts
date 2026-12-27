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
  'put',
  'length',
  'weight',
  'flip',
  'discard',
  'search',
  'attach',
];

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
  const collectorNumber = extractCollectorNumber(`${parts.numberText} ${parts.fullText ?? ''}`);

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
    if (NAME_BLOCKLIST.some((word) => normalized === word || normalized.startsWith(`${word} `))) continue;
    if (/^\d+$/.test(withoutHp)) continue;
    return titleCase(stripOcrNoise(withoutHp));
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
  const normalized = text.replace(/[|\\]/g, '/').replace(/\s+/g, ' ');
  const slash = normalized.match(/\b([A-Za-z]{0,4}\d{1,3}[A-Za-z]?)\s*\/\s*(\d{1,3})\b/);
  if (slash) return `${slash[1]}/${slash[2]}`;
  const compact = normalized.replace(/\s+/g, '');
  const compactSlash = compact.match(/([A-Za-z]{0,4}\d{1,3}[A-Za-z]?)\/(\d{1,3})/);
  if (compactSlash) return `${compactSlash[1]}/${compactSlash[2]}`;
  return undefined;
}

export function needsCandidateRefinement(ocr: OcrExtraction): boolean {
  if (ocr.confidence < 62) return true;
  if (!ocr.name || !ocr.collectorNumber) return true;
  if ((ocr.numberConfidence ?? ocr.confidence) < 55) return true;
  return false;
}

function stripOcrNoise(value: string): string {
  const parts = value.split(' ').filter(Boolean);
  while (parts.length > 1 && parts[0].length <= 4 && !/^(ex|gx|v)$/i.test(parts[0])) {
    parts.shift();
  }
  return parts.join(' ');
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
