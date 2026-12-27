import type { CardMatch, CardPriceQuote, CardVariant } from '../types';
import { VARIANT_LABELS } from '../types';
import { formatEur, formatUsd } from '../pricing/condition';
import { availableVariants } from '../pricing/variants';

interface PriceBreakdownProps {
  match: CardMatch;
  selectedVariant: CardVariant;
  onVariantChange: (variant: CardVariant) => void;
}

export function PriceBreakdown({ match, selectedVariant, onVariantChange }: PriceBreakdownProps) {
  const quote = match.price;
  const variants = availableVariants(quote);

  return (
    <div className="price-breakdown">
      <div className="price-meta">
        <SourceBadge quote={quote} />
        {quote?.tcgplayer?.updatedAt ? <span>TCGplayer updated {quote.tcgplayer.updatedAt}</span> : null}
      </div>
      {quote?.note ? <p className="price-note">{quote.note}</p> : null}

      <div className="variant-row">
        {variants.map((variant) => (
          <button
            key={variant}
            type="button"
            className={variant === selectedVariant ? 'chip active' : 'chip'}
            onClick={() => onVariantChange(variant)}
          >
            {VARIANT_LABELS[variant]}
          </button>
        ))}
      </div>

      <div className="price-grid">
        {variants.map((variant) => {
          const price = quote?.tcgplayer?.variants[variant];
          return (
            <article key={variant} className={variant === selectedVariant ? 'price-card selected' : 'price-card'}>
              <h4>{VARIANT_LABELS[variant]}</h4>
              <dl>
                <div>
                  <dt>Market</dt>
                  <dd>{formatUsd(price?.market)}</dd>
                </div>
                <div>
                  <dt>Low</dt>
                  <dd>{formatUsd(price?.low)}</dd>
                </div>
                <div>
                  <dt>Mid</dt>
                  <dd>{formatUsd(price?.mid)}</dd>
                </div>
                <div>
                  <dt>High</dt>
                  <dd>{formatUsd(price?.high)}</dd>
                </div>
              </dl>
            </article>
          );
        })}
      </div>

      <div className="cardmarket">
        <h4>Cardmarket</h4>
        <p>
          Trend {formatEur(quote?.cardmarket?.trendPrice)} · Avg {formatEur(quote?.cardmarket?.averageSellPrice)} · Low{' '}
          {formatEur(quote?.cardmarket?.lowPrice)}
        </p>
      </div>
    </div>
  );
}

function SourceBadge({ quote }: { quote?: CardPriceQuote }) {
  if (!quote) return <span className="badge muted">Price pending</span>;
  if (quote.source === 'live' && quote.provider === 'pokemontcg') {
    return <span className="badge live">Live · Pokémon TCG API</span>;
  }
  if (quote.source === 'live' && quote.provider === 'tcgdex') {
    return <span className="badge live">Live · TCGdex</span>;
  }
  if (quote.source === 'cached') return <span className="badge cached">Cached quote</span>;
  return <span className="badge fallback">Cached fallback</span>;
}
