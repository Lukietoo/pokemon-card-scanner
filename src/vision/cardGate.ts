import type { OcrExtraction } from '../types';
import { luminanceAt, type CropRegion, type RasterImage } from './imageOps';

export const POKEMON_CARD_ASPECT = 63 / 88;

export interface CardOcrExtraction extends OcrExtraction {
  isPokemonCard: boolean;
  cardConfidence: number;
}

export interface CardAppearanceScore {
  isCardLike: boolean;
  cardConfidence: number;
  aspect: number;
  hasBorder: boolean;
  hasInternalStructure: boolean;
  blank: boolean;
  skinRatio: number;
}

export interface PokemonCardTextScore {
  isPokemonCard: boolean;
  cardConfidence: number;
  rejectedAsNonCard: boolean;
}

const HP_PATTERN = /\b(?:\d{2,3}\s*HP|HP\s*[:\-]?\s*\d{2,3})\b/i;
const STAGE_PATTERN =
  /\b(?:Basic|Stage\s*[12]|ex|EX|GX|VMAX|VSTAR|Lv\.?\s*X|Prime|Trainer|Energy|Supporter|Item|Stadium)\b/i;
const RULE_PATTERN = /\b(?:Weakness|Resistance|Retreat|Pokémon|Pokemon|Illus\.?)\b/i;
const NON_CARD_PATTERN =
  /\b(?:ISBN|Chapter|Paperback|Hardcover|Table of Contents|iPhone|Android|Wi-?Fi|Bluetooth|Settings|Volume|http|www\.|Monitor|DisplayPort|HDMI)\b/i;

const POKEMON_NAMES = new Set(
  [
    'bulbasaur',
    'ivysaur',
    'venusaur',
    'charmander',
    'charmeleon',
    'charizard',
    'squirtle',
    'wartortle',
    'blastoise',
    'caterpie',
    'metapod',
    'butterfree',
    'weedle',
    'kakuna',
    'beedrill',
    'pidgey',
    'pidgeotto',
    'pidgeot',
    'rattata',
    'raticate',
    'spearow',
    'fearow',
    'ekans',
    'arbok',
    'pikachu',
    'raichu',
    'sandshrew',
    'sandslash',
    'nidoran',
    'nidorina',
    'nidoqueen',
    'nidorino',
    'nidoking',
    'clefairy',
    'clefable',
    'vulpix',
    'ninetales',
    'jigglypuff',
    'wigglytuff',
    'zubat',
    'golbat',
    'oddish',
    'gloom',
    'vileplume',
    'paras',
    'parasect',
    'venonat',
    'venomoth',
    'diglett',
    'dugtrio',
    'meowth',
    'persian',
    'psyduck',
    'golduck',
    'mankey',
    'primeape',
    'growlithe',
    'arcanine',
    'poliwag',
    'poliwhirl',
    'poliwrath',
    'abra',
    'kadabra',
    'alakazam',
    'machop',
    'machoke',
    'machamp',
    'bellsprout',
    'weepinbell',
    'victreebel',
    'tentacool',
    'tentacruel',
    'geodude',
    'graveler',
    'golem',
    'ponyta',
    'rapidash',
    'slowpoke',
    'slowbro',
    'magnemite',
    'magneton',
    'farfetchd',
    'doduo',
    'dodrio',
    'seel',
    'dewgong',
    'grimer',
    'muk',
    'shellder',
    'cloyster',
    'gastly',
    'haunter',
    'gengar',
    'onix',
    'drowzee',
    'hypno',
    'krabby',
    'kingler',
    'voltorb',
    'electrode',
    'exeggcute',
    'exeggutor',
    'cubone',
    'marowak',
    'hitmonlee',
    'hitmonchan',
    'lickitung',
    'koffing',
    'weezing',
    'rhyhorn',
    'rhydon',
    'chansey',
    'tangela',
    'kangaskhan',
    'horsea',
    'seadra',
    'goldeen',
    'seaking',
    'staryu',
    'starmie',
    'mr mime',
    'scyther',
    'jynx',
    'electabuzz',
    'magmar',
    'pinsir',
    'tauros',
    'magikarp',
    'gyarados',
    'lapras',
    'ditto',
    'eevee',
    'vaporeon',
    'jolteon',
    'flareon',
    'porygon',
    'omanyte',
    'omastar',
    'kabuto',
    'kabutops',
    'aerodactyl',
    'snorlax',
    'articuno',
    'zapdos',
    'moltres',
    'dratini',
    'dragonair',
    'dragonite',
    'mewtwo',
    'mew',
    'chikorita',
    'cyndaquil',
    'totodile',
    'typhlosion',
    'feraligatr',
    'meganium',
    'espeon',
    'umbreon',
    'tyranitar',
    'lugia',
    'ho oh',
    'celebi',
    'treecko',
    'torchic',
    'mudkip',
    'blaziken',
    'sceptile',
    'swampert',
    'gardevoir',
    'flygon',
    'salamence',
    'metagross',
    'rayquaza',
    'jirachi',
    'deoxys',
    'turtwig',
    'chimchar',
    'piplup',
    'lucario',
    'garchomp',
    'dialga',
    'palkia',
    'giratina',
    'darkrai',
    'arceus',
    'snivy',
    'tepig',
    'oshawott',
    'zoroark',
    'zekrom',
    'reshiram',
    'kyurem',
    'greninja',
    'sylveon',
    'xerneas',
    'yveltal',
    'rowlet',
    'litten',
    'popplio',
    'mimikyu',
    'solgaleo',
    'lunala',
    'grookey',
    'scorbunny',
    'sobble',
    'zacian',
    'zamazenta',
    'eternatus',
    'sprigatito',
    'fuecoco',
    'quaxly',
    'miraidon',
    'koraidon',
    'gardevoir',
    'meowscarada',
    'skeledirge',
    'quaquaval',
  ].map((name) => name.toLowerCase()),
);

export function aspectLooksLikePokemonCard(width: number, height: number): boolean {
  const aspect = width / Math.max(1, height);
  const portraitDelta = Math.abs(aspect - POKEMON_CARD_ASPECT);
  const landscapeDelta = Math.abs(aspect - 1 / POKEMON_CARD_ASPECT);
  return portraitDelta <= 0.15 || landscapeDelta <= 0.18;
}

export function scoreCardAppearance(source: RasterImage, bbox: CropRegion): CardAppearanceScore {
  const region = clampBox(bbox, source.width, source.height);
  const aspect = region.width / Math.max(1, region.height);
  if (region.width < 10 || region.height < 12) {
    return emptyAppearance(aspect);
  }

  const stats = sampleRegion(source, region);
  const hasBorder = stats.borderDistance >= 28 || (stats.borderDistance >= 18 && stats.borderSat + 8 < stats.innerSat);
  const hasInternalStructure =
    stats.artVariance >= 18 ||
    stats.titleEdge >= 8 ||
    stats.bottomEdge >= 8 ||
    (stats.topInnerDistance >= 16 && stats.bottomInnerDistance >= 12);
  const blank = stats.lumaStd < 11 && stats.innerVariance < 10 && stats.borderDistance < 16;
  const skinRatio = stats.skinRatio;
  const aspectOk = aspectLooksLikePokemonCard(region.width, region.height);
  const monitorLike = aspect > 1.15 && stats.lumaMean < 48 && stats.innerVariance > 24 && !hasBorder;
  const faceLike = skinRatio >= 0.42 && !hasBorder;

  let cardConfidence = 0;
  if (aspectOk) cardConfidence += 0.28;
  if (hasBorder) cardConfidence += 0.3;
  if (hasInternalStructure) cardConfidence += 0.24;
  if (!blank) cardConfidence += 0.1;
  if (skinRatio < 0.28) cardConfidence += 0.08;
  cardConfidence = clamp01(cardConfidence);

  const isCardLike =
    aspectOk &&
    !blank &&
    !faceLike &&
    !monitorLike &&
    skinRatio < 0.5 &&
    (hasBorder || hasInternalStructure) &&
    cardConfidence >= 0.5;

  return {
    isCardLike,
    cardConfidence,
    aspect,
    hasBorder,
    hasInternalStructure,
    blank,
    skinRatio,
  };
}

export function classifyPokemonCardText(ocr: Pick<OcrExtraction, 'rawText' | 'name' | 'collectorNumber' | 'hp'>): PokemonCardTextScore {
  const text = `${ocr.rawText ?? ''} ${ocr.name ?? ''} ${ocr.collectorNumber ?? ''} ${ocr.hp ?? ''}`;
  const collectorNumber = ocr.collectorNumber ?? text.match(
    /\b(?:(?:SWSH|SVP|HGSS|SM|XY|BW|TG|GG|SV|RC|SH|DP|SL|H)\s*-?\s*\d{1,3}|\d{1,3}[A-Z]?\s*\/\s*\d{1,3}|ONE|TWO|THREE|FOUR|ALPH|PR-[A-Z]{2,4})\b/i,
  )?.[0];
  const hpHit = HP_PATTERN.test(text) || Boolean(ocr.hp && /^\d{2,3}$/.test(ocr.hp));
  const stageHit = STAGE_PATTERN.test(text);
  const ruleHit = RULE_PATTERN.test(text);
  const numberHit = Boolean(collectorNumber && isPlausibleCollectorNumber(collectorNumber.replace(/\s+/g, '')));
  const nameHit = isStrongPokemonName(ocr.name) || isStrongPokemonName(firstNameToken(text));
  const nonCardHit = NON_CARD_PATTERN.test(text);

  let cardConfidence = 0;
  if (hpHit) cardConfidence += 0.32;
  if (numberHit) cardConfidence += 0.34;
  if (stageHit) cardConfidence += 0.22;
  if (nameHit) cardConfidence += 0.28;
  if (ruleHit) cardConfidence += 0.12;
  cardConfidence = clamp01(cardConfidence);

  const evidence = hpHit || numberHit || stageHit || nameHit;
  const rejectedAsNonCard = nonCardHit && !evidence;
  const isPokemonCard = evidence && !rejectedAsNonCard && cardConfidence >= 0.28;

  return {
    isPokemonCard,
    cardConfidence: isPokemonCard ? Math.max(cardConfidence, 0.55) : rejectedAsNonCard ? Math.min(cardConfidence, 0.18) : cardConfidence,
    rejectedAsNonCard,
  };
}

export function annotateOcrCardGate(ocr: OcrExtraction): CardOcrExtraction {
  const existing = ocr as CardOcrExtraction;
  const gate = classifyPokemonCardText(ocr);
  const annotated: CardOcrExtraction = {
    ...ocr,
    isPokemonCard: gate.isPokemonCard,
    cardConfidence: gate.cardConfidence,
  };
  if (!gate.isPokemonCard) {
    annotated.name = undefined;
    annotated.collectorNumber = undefined;
    annotated.hp = undefined;
  } else if (typeof existing.isPokemonCard === 'boolean' && existing.isPokemonCard && existing.cardConfidence) {
    annotated.cardConfidence = Math.max(annotated.cardConfidence, existing.cardConfidence);
  }
  return annotated;
}

export function isStrongPokemonName(name?: string): boolean {
  if (!name) return false;
  const normalized = name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\b(ex|gx|v|vmax|vstar|lv\.?\s*x|prime|break)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalized) return false;
  if (POKEMON_NAMES.has(normalized)) return true;
  const parts = normalized.split(' ');
  if (parts.length >= 2 && POKEMON_NAMES.has(parts.slice(0, 2).join(' '))) return true;
  return POKEMON_NAMES.has(parts[0] ?? '');
}

export function looksLikeNonCardText(text: string): boolean {
  return NON_CARD_PATTERN.test(text) && !HP_PATTERN.test(text) && !STAGE_PATTERN.test(text);
}

function isPlausibleCollectorNumber(value: string): boolean {
  return /^(?:[A-Z]{1,4}\d{1,3}(?:\/[A-Z]{1,4}\d{1,3})?|\d{1,3}[A-Z]?\/\d{1,3}|H\d{1,2}\/H\d{1,2}|ONE|TWO|THREE|FOUR|ALPH|SL\d{1,2}|PR-[A-Z]{2,4})$/i.test(
    value.replace(/\s+/g, ''),
  );
}

function firstNameToken(text: string): string | undefined {
  const match = text.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/);
  return match?.[1];
}

function sampleRegion(source: RasterImage, region: CropRegion) {
  const x0 = Math.round(region.x);
  const y0 = Math.round(region.y);
  const x1 = Math.min(source.width, Math.round(region.x + region.width));
  const y1 = Math.min(source.height, Math.round(region.y + region.height));
  const width = Math.max(1, x1 - x0);
  const height = Math.max(1, y1 - y0);
  const border = Math.max(2, Math.round(Math.min(width, height) * 0.07));
  const titleY1 = y0 + Math.max(2, Math.round(height * 0.16));
  const artY0 = y0 + Math.round(height * 0.2);
  const artY1 = y0 + Math.round(height * 0.78);
  const bottomY0 = y0 + Math.round(height * 0.84);

  let lumaSum = 0;
  let lumaSq = 0;
  let count = 0;
  let skin = 0;
  let borderR = 0;
  let borderG = 0;
  let borderB = 0;
  let borderN = 0;
  let borderSat = 0;
  let innerR = 0;
  let innerG = 0;
  let innerB = 0;
  let innerN = 0;
  let innerSat = 0;
  let innerVar = 0;
  let innerLuma = 0;
  let artVar = 0;
  let artN = 0;
  let artLuma = 0;
  let titleEdge = 0;
  let titleN = 0;
  let bottomEdge = 0;
  let bottomN = 0;
  let topR = 0;
  let topG = 0;
  let topB = 0;
  let topN = 0;
  let botR = 0;
  let botG = 0;
  let botB = 0;
  let botN = 0;

  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * source.width + x) * 4;
      const r = source.data[i];
      const g = source.data[i + 1];
      const b = source.data[i + 2];
      const luma = luminanceAt(source.data, i);
      const sat = Math.max(r, g, b) - Math.min(r, g, b);
      lumaSum += luma;
      lumaSq += luma * luma;
      count += 1;
      if (isSkinTone(r, g, b)) skin += 1;

      const onBorder = x < x0 + border || x >= x1 - border || y < y0 + border || y >= y1 - border;
      if (onBorder) {
        borderR += r;
        borderG += g;
        borderB += b;
        borderSat += sat;
        borderN += 1;
      } else {
        innerR += r;
        innerG += g;
        innerB += b;
        innerSat += sat;
        innerLuma += luma;
        innerN += 1;
      }

      if (!onBorder && y >= artY0 && y < artY1) {
        artLuma += luma;
        artN += 1;
      }
      if (y < titleY1 && x > x0) {
        const prev = (y * source.width + (x - 1)) * 4;
        titleEdge += Math.abs(luma - luminanceAt(source.data, prev));
        titleN += 1;
        topR += r;
        topG += g;
        topB += b;
        topN += 1;
      }
      if (y >= bottomY0 && x > x0) {
        const prev = (y * source.width + (x - 1)) * 4;
        bottomEdge += Math.abs(luma - luminanceAt(source.data, prev));
        bottomN += 1;
        botR += r;
        botG += g;
        botB += b;
        botN += 1;
      }
    }
  }

  const lumaMean = lumaSum / Math.max(1, count);
  const lumaStd = Math.sqrt(Math.max(0, lumaSq / Math.max(1, count) - lumaMean * lumaMean));
  const innerMean = innerLuma / Math.max(1, innerN);
  for (let y = y0 + border; y < y1 - border; y += 2) {
    for (let x = x0 + border; x < x1 - border; x += 2) {
      const luma = luminanceAt(source.data, (y * source.width + x) * 4);
      innerVar += Math.abs(luma - innerMean);
      if (y >= artY0 && y < artY1) artVar += Math.abs(luma - artLuma / Math.max(1, artN));
    }
  }

  const borderMean: [number, number, number] = [
    borderR / Math.max(1, borderN),
    borderG / Math.max(1, borderN),
    borderB / Math.max(1, borderN),
  ];
  const innerMeanRgb: [number, number, number] = [
    innerR / Math.max(1, innerN),
    innerG / Math.max(1, innerN),
    innerB / Math.max(1, innerN),
  ];
  const topMean: [number, number, number] = [topR / Math.max(1, topN), topG / Math.max(1, topN), topB / Math.max(1, topN)];
  const botMean: [number, number, number] = [botR / Math.max(1, botN), botG / Math.max(1, botN), botB / Math.max(1, botN)];

  return {
    lumaMean,
    lumaStd,
    skinRatio: skin / Math.max(1, count),
    borderDistance: colorDistance(borderMean, innerMeanRgb),
    borderSat: borderSat / Math.max(1, borderN),
    innerSat: innerSat / Math.max(1, innerN),
    innerVariance: innerVar / Math.max(1, Math.ceil(((width - border * 2) * (height - border * 2)) / 4)),
    artVariance: artVar / Math.max(1, Math.ceil(((width - border * 2) * Math.max(1, artY1 - artY0)) / 4)),
    titleEdge: titleEdge / Math.max(1, titleN),
    bottomEdge: bottomEdge / Math.max(1, bottomN),
    topInnerDistance: colorDistance(topMean, innerMeanRgb),
    bottomInnerDistance: colorDistance(botMean, innerMeanRgb),
  };
}

function isSkinTone(r: number, g: number, b: number): boolean {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  return r > 95 && g > 40 && b > 20 && r > g && r > b && r - g > 12 && max - min > 15 && Math.abs(r - g) < 80;
}

function colorDistance(a: [number, number, number], b: [number, number, number]): number {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
}

function clampBox(bbox: CropRegion, width: number, height: number): CropRegion {
  const x = Math.max(0, Math.min(width - 1, bbox.x));
  const y = Math.max(0, Math.min(height - 1, bbox.y));
  return {
    x,
    y,
    width: Math.max(1, Math.min(width - x, bbox.width)),
    height: Math.max(1, Math.min(height - y, bbox.height)),
  };
}

function emptyAppearance(aspect: number): CardAppearanceScore {
  return {
    isCardLike: false,
    cardConfidence: 0,
    aspect,
    hasBorder: false,
    hasInternalStructure: false,
    blank: true,
    skinRatio: 0,
  };
}

function clamp01(value: number): number {
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}
