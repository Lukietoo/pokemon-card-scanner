import { useEffect, useMemo, useState } from 'react';
import type { CollectionEntry } from '../types';
import { CollectionBinder } from './CollectionBinder';
import { ScannerPanel } from './ScannerPanel';
import { loadCollection, saveCollection } from './storage';

export function App() {
  const [collection, setCollection] = useState<CollectionEntry[]>(() => loadCollection());

  useEffect(() => {
    saveCollection(collection);
  }, [collection]);

  const subtitle = useMemo(
    () => 'Scan a physical card, match the print, and price the collection from live market quotes.',
    [],
  );

  function addToCollection(entry: CollectionEntry) {
    setCollection((current) => {
      const existing = current.find(
        (item) => item.cardId === entry.cardId && item.variant === entry.variant && item.condition === entry.condition,
      );
      if (!existing) return [entry, ...current];
      return current.map((item) =>
        item.id === existing.id
          ? { ...item, quantity: item.quantity + entry.quantity, updatedAt: new Date().toISOString() }
          : item,
      );
    });
  }

  return (
    <div className="app-shell">
      <header className="hero">
        <div className="brand-mark" aria-hidden="true" />
        <div>
          <p className="eyebrow">Collector demo</p>
          <h1>Pokémon Card Price Scanner</h1>
          <p>{subtitle}</p>
        </div>
      </header>
      <main className="layout">
        <ScannerPanel onAddToCollection={addToCollection} />
        <CollectionBinder entries={collection} onChange={setCollection} />
      </main>
    </div>
  );
}
