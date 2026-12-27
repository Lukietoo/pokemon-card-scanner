import type { CardMatch, ScannedCardResult } from '../types';
import { fetchCardMatch, lookupCards } from '../pricing/client';
import { marketPriceForVariant, pickDefaultVariant } from '../pricing/variants';
import { scanImageSource } from '../vision';
import type { DemoCardSlot } from './arTypes';

export interface IdentifiedCard {
  name: string;
  setName: string;
  collectorNumber: string;
  cardId: string;
  price: number | null;
}

export function priceFromMatch(match: CardMatch | undefined): number | null {
  if (!match) return null;
  const variant = pickDefaultVariant(match.price);
  const price = marketPriceForVariant(match.price, variant);
  return price > 0 ? price : null;
}

export async function identifyKnownCard(slot: DemoCardSlot): Promise<IdentifiedCard> {
  try {
    const match = await fetchCardMatch(slot.cardId);
    return {
      name: match.name || slot.name,
      setName: match.setName || slot.setName,
      collectorNumber: match.collectorNumber || slot.collectorNumber,
      cardId: match.id || slot.cardId,
      price: priceFromMatch(match) ?? slot.fallbackPrice,
    };
  } catch {
    try {
      const lookup = await lookupCards({ name: slot.name, collectorNumber: slot.collectorNumber });
      const match = lookup.matches[0];
      return {
        name: match?.name ?? slot.name,
        setName: match?.setName ?? slot.setName,
        collectorNumber: match?.collectorNumber ?? slot.collectorNumber,
        cardId: match?.id ?? slot.cardId,
        price: priceFromMatch(match) ?? slot.fallbackPrice,
      };
    } catch {
      return {
        name: slot.name,
        setName: slot.setName,
        collectorNumber: slot.collectorNumber,
        cardId: slot.cardId,
        price: slot.fallbackPrice,
      };
    }
  }
}

export async function identifyCrop(
  crop: HTMLCanvasElement,
  origin: ScannedCardResult['source'],
): Promise<IdentifiedCard | null> {
  const result = await scanImageSource(crop, origin);
  const match = result.matches.find((item) => item.id === result.selectedMatchId) ?? result.matches[0];
  if (!match) return null;
  return {
    name: match.name,
    setName: match.setName,
    collectorNumber: match.collectorNumber,
    cardId: match.id,
    price: priceFromMatch(match),
  };
}
