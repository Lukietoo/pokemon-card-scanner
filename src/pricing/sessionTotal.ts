import { roundMoney } from './condition';
import { nameNumberKey } from './lookupKey';

export interface SessionCardPrice {
  cardId?: string;
  trackId?: string;
  name?: string;
  number?: string;
  marketPrice?: number | null;
  quantity?: number;
}

export interface VideoSessionTotal {
  totalValue: number;
  cardCount: number;
  uniqueCount: number;
}

export interface VideoSessionTotalOptions {
  /** When true (default), duplicate video tracks of the same card count once. */
  dedupeTrackedIds?: boolean;
}

export function totalVideoSession(
  cards: SessionCardPrice[],
  options: VideoSessionTotalOptions = {},
): VideoSessionTotal {
  const dedupe = options.dedupeTrackedIds !== false;
  const seen = new Set<string>();
  let totalValue = 0;
  let cardCount = 0;

  for (const card of cards) {
    const price = typeof card.marketPrice === 'number' && Number.isFinite(card.marketPrice) ? card.marketPrice : 0;
    const quantity = Math.max(0, card.quantity ?? 1);
    const key = sessionKey(card);

    if (dedupe) {
      if (seen.has(key)) continue;
      seen.add(key);
      totalValue += price;
      cardCount += 1;
      continue;
    }

    seen.add(key);
    totalValue += price * quantity;
    cardCount += quantity;
  }

  return {
    totalValue: roundMoney(totalValue),
    cardCount,
    uniqueCount: seen.size,
  };
}

function sessionKey(card: SessionCardPrice): string {
  if (card.trackId) return `track:${card.trackId}`;
  if (card.cardId) return `id:${card.cardId}`;
  return `print:${nameNumberKey(card.name, card.number)}`;
}
