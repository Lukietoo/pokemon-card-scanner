# Pokémon Card Scanner

Visual collection price scanner demo. Point a camera at a card, upload photos, or run a built-in sample scan. The app reads the card with on-device OCR, matches the print, and looks up market prices.

No paid API key is required.

## Demo flow

1. Open the Scanner panel and choose **Try Sample Scan**, start the camera, or upload one or more photos.
2. The vision pipeline crops the card, normalizes contrast, and OCRs the title bar, HP, and collector number with Tesseract.js.
3. The pricing API matches the OCR output to candidate printings and returns TCGplayer and Cardmarket quotes.
4. Add the selected print to the Collection Binder. Variant, condition, quantity, running total, and CSV/JSON export stay in `localStorage`.

## Architecture

The repo is split so each layer can be owned independently:

| Folder | Responsibility |
| --- | --- |
| `src/types/` | Shared TypeScript contracts: `ScannedCardResult`, `CardPriceQuote`, `CardVariant`, `CardCondition`, `CollectionEntry`, `CollectionValuation` |
| `src/vision/` | Webcam/mobile viewfinder, drag-and-drop upload, sample scans, card crop/normalization, Tesseract OCR, candidate refinement triggers |
| `src/pricing/` | Fuzzy matching helpers, condition multipliers, collection valuation, and the browser client for the price API |
| `src/ui/` | Dark collector UI: Scanner panel, live price breakdown, Collection Binder |
| `server/` | Express API for lookup, caching, live price fetch, and cached fallback |

### Vision

- `getUserMedia` viewfinder with front/back camera switch and a card-alignment frame
- Drag-and-drop or file picker upload, including batch scans
- Client-side preprocessing: card crop, grayscale/contrast normalization, title-bar and collector-number region crops
- Tesseract.js OCR for name, collector number (`4/102`, `199/165`), and HP
- Sample card images that run through the same scan-to-price pipeline
- Manual candidate refinement when OCR confidence is low

### Pricing

- Backend routes under `/api/lookup`, `/api/cards/:id`, and `/api/prices/:id`
- Live queries against the Pokémon TCG API: `https://api.pokemontcg.io/v2/cards`
- Fuzzy matching from OCR name + collector number to top printings
- In-memory response caching
- If the upstream API is slow, rate-limited, or returning errors, the server falls back to TCGdex live quotes and then bundled cached prices for iconic cards
- Every quote is labeled **Live**, **Cached**, or **Cached fallback**
- Condition multipliers: Near Mint 1.00, Lightly Played 0.85, Moderately Played 0.70, Heavily Played 0.50, Damaged 0.30

## Run locally

```bash
npm install
npm run build:catalog   # optional refresh of server/data/catalog.json
npm run dev
```

- UI: [http://localhost:5173](http://localhost:5173)
- API: [http://localhost:3001/api/health](http://localhost:3001/api/health)

Production build:

```bash
npm run build
npm start
```

Then open [http://localhost:3000](http://localhost:3000).

## Notes

The public Pokémon TCG API can be intermittent. The scanner still identifies cards from the bundled catalog and keeps the demo usable with clearly labeled live or cached prices. Sample scans use official card art stored in `public/samples/`.
