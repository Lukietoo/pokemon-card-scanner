export type CardVariant =
  | 'normal'
  | 'holofoil'
  | 'reverseHolofoil'
  | '1stEdition'
  | '1stEditionHolofoil'
  | 'unlimited'
  | 'unlimitedHolofoil';

export type CardCondition =
  | 'nearMint'
  | 'lightlyPlayed'
  | 'moderatelyPlayed'
  | 'heavilyPlayed'
  | 'damaged';

export type PriceSource = 'live' | 'cached' | 'fallback';

export type PriceProvider = 'pokemontcg' | 'tcgdex' | 'local-fallback';

export interface VariantPrice {
  low?: number | null;
  mid?: number | null;
  high?: number | null;
  market?: number | null;
  directLow?: number | null;
}

export interface TcgplayerQuote {
  url?: string | null;
  updatedAt?: string | null;
  variants: Partial<Record<CardVariant, VariantPrice>>;
}

export interface CardmarketQuote {
  url?: string | null;
  updatedAt?: string | null;
  averageSellPrice?: number | null;
  lowPrice?: number | null;
  trendPrice?: number | null;
  reverseHoloSell?: number | null;
  reverseHoloLow?: number | null;
  reverseHoloTrend?: number | null;
  avg1?: number | null;
  avg7?: number | null;
  avg30?: number | null;
}

export interface CardPriceQuote {
  cardId: string;
  source: PriceSource;
  provider: PriceProvider;
  fetchedAt: string;
  note?: string;
  tcgplayer?: TcgplayerQuote;
  cardmarket?: CardmarketQuote;
}

export interface CardMatch {
  id: string;
  name: string;
  number: string;
  printedTotal?: number | null;
  collectorNumber: string;
  hp?: string | null;
  rarity?: string | null;
  setId: string;
  setName: string;
  imageSmall: string;
  imageLarge: string;
  score: number;
  price?: CardPriceQuote;
}

export interface OcrExtraction {
  rawText: string;
  name?: string;
  collectorNumber?: string;
  hp?: string;
  confidence: number;
  nameConfidence?: number;
  numberConfidence?: number;
}

export interface ScannedCardResult {
  id: string;
  createdAt: string;
  source: 'camera' | 'upload' | 'sample';
  previewDataUrl: string;
  ocr: OcrExtraction;
  matches: CardMatch[];
  selectedMatchId?: string;
  needsRefinement: boolean;
  status: 'scanning' | 'matched' | 'unmatched' | 'error';
  error?: string;
}

export interface CollectionEntry {
  id: string;
  cardId: string;
  name: string;
  setId: string;
  setName: string;
  number: string;
  collectorNumber: string;
  rarity?: string | null;
  imageUrl: string;
  variant: CardVariant;
  condition: CardCondition;
  quantity: number;
  unitMarketPrice: number;
  priceSource: PriceSource;
  addedAt: string;
  updatedAt: string;
}

export interface SetValuationBreakdown {
  setName: string;
  cardCount: number;
  totalValue: number;
}

export interface CollectionValuation {
  totalValue: number;
  cardCount: number;
  uniqueCount: number;
  highestValueCard: CollectionEntry | null;
  bySet: SetValuationBreakdown[];
}

export interface CatalogCard {
  id: string;
  name: string;
  number: string;
  hp?: string | null;
  rarity?: string | null;
  subtypes?: string[];
  supertype?: string | null;
  setId: string;
  setName: string;
  printedTotal?: number | null;
  imageSmall: string;
  imageLarge: string;
}

export interface LookupRequest {
  name?: string;
  collectorNumber?: string;
  hp?: string;
  rawText?: string;
}

export interface LookupResponse {
  query: LookupRequest;
  matches: CardMatch[];
  liveApiAvailable: boolean;
}

export const CARD_VARIANTS: CardVariant[] = [
  'normal',
  'holofoil',
  'reverseHolofoil',
  '1stEdition',
  '1stEditionHolofoil',
  'unlimited',
  'unlimitedHolofoil',
];

export const CARD_CONDITIONS: CardCondition[] = [
  'nearMint',
  'lightlyPlayed',
  'moderatelyPlayed',
  'heavilyPlayed',
  'damaged',
];

export const VARIANT_LABELS: Record<CardVariant, string> = {
  normal: 'Normal',
  holofoil: 'Holofoil',
  reverseHolofoil: 'Reverse Holofoil',
  '1stEdition': '1st Edition',
  '1stEditionHolofoil': '1st Edition Holofoil',
  unlimited: 'Unlimited',
  unlimitedHolofoil: 'Unlimited Holofoil',
};

export const CONDITION_LABELS: Record<CardCondition, string> = {
  nearMint: 'Near Mint',
  lightlyPlayed: 'Lightly Played',
  moderatelyPlayed: 'Moderately Played',
  heavilyPlayed: 'Heavily Played',
  damaged: 'Damaged',
};
