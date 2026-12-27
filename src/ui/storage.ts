import type { CollectionEntry } from '../types';

const STORAGE_KEY = 'pokemon-card-scanner.collection.v1';

export function loadCollection(): CollectionEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as CollectionEntry[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCollection(entries: CollectionEntry[]): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
}

export function exportCollectionJson(entries: CollectionEntry[]): void {
  downloadFile('pokemon-collection.json', JSON.stringify(entries, null, 2), 'application/json');
}

export function exportCollectionCsv(entries: CollectionEntry[]): void {
  const header = [
    'name',
    'setName',
    'collectorNumber',
    'rarity',
    'variant',
    'condition',
    'quantity',
    'unitMarketPrice',
    'priceSource',
    'cardId',
  ];
  const rows = entries.map((entry) =>
    [
      entry.name,
      entry.setName,
      entry.collectorNumber,
      entry.rarity ?? '',
      entry.variant,
      entry.condition,
      entry.quantity,
      entry.unitMarketPrice,
      entry.priceSource,
      entry.cardId,
    ]
      .map(csvEscape)
      .join(','),
  );
  downloadFile('pokemon-collection.csv', [header.join(','), ...rows].join('\n'), 'text/csv');
}

function csvEscape(value: string | number): string {
  const text = String(value);
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function downloadFile(filename: string, contents: string, type: string): void {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
