import type { CardPriceQuote, CardVariant, VariantPrice } from '../types';
import { CARD_VARIANTS } from '../types';

const VARIANT_ALIASES: Record<string, CardVariant> = {
  normal: 'normal',
  holofoil: 'holofoil',
  reverseholofoil: 'reverseHolofoil',
  reverse: 'reverseHolofoil',
  '1stedition': '1stEdition',
  '1steditionholofoil': '1stEditionHolofoil',
  '1steditionnormal': '1stEdition',
  unlimited: 'unlimited',
  unlimitedholofoil: 'unlimitedHolofoil',
};

export function normalizeVariantKey(key: string): CardVariant | null {
  const compact = key.toLowerCase().replace(/[^a-z0-9]/g, '');
  return VARIANT_ALIASES[compact] ?? (CARD_VARIANTS.includes(key as CardVariant) ? (key as CardVariant) : null);
}

export function availableVariants(quote?: CardPriceQuote): CardVariant[] {
  const variants = quote?.tcgplayer?.variants ?? {};
  const keys = Object.keys(variants) as CardVariant[];
  return keys.length ? keys : ['normal'];
}

export function pickDefaultVariant(quote?: CardPriceQuote): CardVariant {
  const variants = availableVariants(quote);
  const preferred: CardVariant[] = [
    'holofoil',
    'unlimitedHolofoil',
    '1stEditionHolofoil',
    'reverseHolofoil',
    'normal',
    'unlimited',
    '1stEdition',
  ];
  return preferred.find((variant) => variants.includes(variant)) ?? variants[0] ?? 'normal';
}

export function marketPriceForVariant(quote: CardPriceQuote | undefined, variant: CardVariant): number {
  const price = quote?.tcgplayer?.variants[variant] ?? firstAvailablePrice(quote);
  return firstPositive(price?.market, price?.mid, price?.low, price?.high) ?? 0;
}

function firstAvailablePrice(quote?: CardPriceQuote): VariantPrice | undefined {
  const variants = quote?.tcgplayer?.variants ?? {};
  for (const variant of CARD_VARIANTS) {
    if (variants[variant]) return variants[variant];
  }
  return undefined;
}

function firstPositive(...values: Array<number | null | undefined>): number | undefined {
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  }
  return undefined;
}
