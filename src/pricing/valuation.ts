import type { CollectionEntry, CollectionValuation, SetValuationBreakdown } from '../types';
import { applyConditionMultiplier, roundMoney } from './condition';

export function entryUnitValue(entry: CollectionEntry): number {
  return applyConditionMultiplier(entry.unitMarketPrice, entry.condition);
}

export function entryLineValue(entry: CollectionEntry): number {
  return roundMoney(entryUnitValue(entry) * entry.quantity);
}

export function valueCollection(entries: CollectionEntry[]): CollectionValuation {
  const bySetMap = new Map<string, SetValuationBreakdown>();
  let totalValue = 0;
  let cardCount = 0;
  let highestValueCard: CollectionEntry | null = null;
  let highestLine = -1;

  for (const entry of entries) {
    const line = entryLineValue(entry);
    totalValue += line;
    cardCount += entry.quantity;

    const current = bySetMap.get(entry.setName) ?? { setName: entry.setName, cardCount: 0, totalValue: 0 };
    current.cardCount += entry.quantity;
    current.totalValue = roundMoney(current.totalValue + line);
    bySetMap.set(entry.setName, current);

    if (line > highestLine) {
      highestLine = line;
      highestValueCard = entry;
    }
  }

  const bySet = [...bySetMap.values()].sort((a, b) => b.totalValue - a.totalValue);

  return {
    totalValue: roundMoney(totalValue),
    cardCount,
    uniqueCount: entries.length,
    highestValueCard,
    bySet,
  };
}
