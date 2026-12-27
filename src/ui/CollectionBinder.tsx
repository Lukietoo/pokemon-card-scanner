import type { CardCondition, CardVariant, CollectionEntry } from '../types';
import { CARD_CONDITIONS, CARD_VARIANTS, CONDITION_LABELS, VARIANT_LABELS } from '../types';
import { formatUsd } from '../pricing/condition';
import { entryLineValue, entryUnitValue, valueCollection } from '../pricing/valuation';
import { exportCollectionCsv, exportCollectionJson } from './storage';

interface CollectionBinderProps {
  entries: CollectionEntry[];
  onChange: (entries: CollectionEntry[]) => void;
}

export function CollectionBinder({ entries, onChange }: CollectionBinderProps) {
  const valuation = valueCollection(entries);

  function updateEntry(id: string, patch: Partial<CollectionEntry>) {
    onChange(
      entries.map((entry) => (entry.id === id ? { ...entry, ...patch, updatedAt: new Date().toISOString() } : entry)),
    );
  }

  return (
    <section className="panel binder-panel">
      <header className="panel-header">
        <div>
          <p className="eyebrow">Collection Binder</p>
          <h2>Running valuation</h2>
        </div>
        <div className="export-row">
          <button type="button" onClick={() => exportCollectionJson(entries)} disabled={!entries.length}>
            Export JSON
          </button>
          <button type="button" onClick={() => exportCollectionCsv(entries)} disabled={!entries.length}>
            Export CSV
          </button>
        </div>
      </header>

      <div className="valuation-strip">
        <article>
          <span>Total value</span>
          <strong>{formatUsd(valuation.totalValue)}</strong>
        </article>
        <article>
          <span>Cards</span>
          <strong>{valuation.cardCount}</strong>
        </article>
        <article>
          <span>Highest-value</span>
          <strong>{valuation.highestValueCard ? valuation.highestValueCard.name : '—'}</strong>
        </article>
      </div>

      {valuation.bySet.length ? (
        <div className="set-breakdown">
          {valuation.bySet.map((set) => (
            <span key={set.setName}>
              {set.setName}: {formatUsd(set.totalValue)} · {set.cardCount}
            </span>
          ))}
        </div>
      ) : null}

      {!entries.length ? (
        <div className="empty-result">
          <p>Your binder is empty. Scan a card and add it to start tracking value.</p>
        </div>
      ) : (
        <div className="binder-grid">
          {entries.map((entry) => (
            <article key={entry.id} className="binder-card">
              <img src={entry.imageUrl} alt={entry.name} />
              <div className="binder-card-body">
                <h3>{entry.name}</h3>
                <p>
                  {entry.setName} · {entry.collectorNumber}
                </p>
                <label>
                  Variant
                  <select
                    value={entry.variant}
                    onChange={(event) => updateEntry(entry.id, { variant: event.target.value as CardVariant })}
                  >
                    {CARD_VARIANTS.map((variant) => (
                      <option key={variant} value={variant}>
                        {VARIANT_LABELS[variant]}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Condition
                  <select
                    value={entry.condition}
                    onChange={(event) => updateEntry(entry.id, { condition: event.target.value as CardCondition })}
                  >
                    {CARD_CONDITIONS.map((condition) => (
                      <option key={condition} value={condition}>
                        {CONDITION_LABELS[condition]}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="qty-row">
                  <button type="button" onClick={() => updateEntry(entry.id, { quantity: Math.max(1, entry.quantity - 1) })}>
                    −
                  </button>
                  <span>{entry.quantity}</span>
                  <button type="button" onClick={() => updateEntry(entry.id, { quantity: entry.quantity + 1 })}>
                    +
                  </button>
                </div>
                <p className="line-value">
                  {formatUsd(entryUnitValue(entry))} each · {formatUsd(entryLineValue(entry))}
                </p>
                <button type="button" className="danger" onClick={() => onChange(entries.filter((item) => item.id !== entry.id))}>
                  Remove
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
