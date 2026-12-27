import type { CardMatch, CardPriceQuote, LookupRequest, LookupResponse } from '../types';

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const text = await response.text();
    throw new Error(text || `Request failed (${response.status})`);
  }
  return response.json() as Promise<T>;
}

export async function lookupCards(query: LookupRequest): Promise<LookupResponse> {
  const response = await fetch('/api/lookup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(query),
  });
  return readJson<LookupResponse>(response);
}

export async function fetchCardPrice(cardId: string): Promise<CardPriceQuote> {
  const response = await fetch(`/api/prices/${encodeURIComponent(cardId)}`);
  return readJson<CardPriceQuote>(response);
}

export async function fetchCardMatch(cardId: string): Promise<CardMatch> {
  const response = await fetch(`/api/cards/${encodeURIComponent(cardId)}`);
  return readJson<CardMatch>(response);
}

export async function refineCandidates(query: LookupRequest): Promise<CardMatch[]> {
  const result = await lookupCards(query);
  return result.matches;
}
