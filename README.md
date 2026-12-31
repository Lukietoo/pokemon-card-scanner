# Pokémon Card Scanner

Full-screen AR price scanner for Pokémon cards. Point a camera at a card, binder page, or spread, upload a photo or video, or run the built-in animated demo. The app tracks every card in frame, reads it with on-device OCR, and pins a live market-price badge on top of each card.

No paid API key is required. The OCR worker, WebAssembly engine and English model are served by the app itself, not a CDN. The first scan downloads the local assets on demand. Live price lookups still require a network connection.

## Live camera

The scanner requests the rear camera at 1080p when available. Select a device or tap **Switch** to change lenses. Tap **Stop camera** to release the active stream and return to the start screen. If you stop or change sources while a permission prompt is open, the browser may keep showing the prompt. A late grant is released immediately.

## Demo flow

1. Open the full-screen viewport and choose **Live Camera**, **Upload**, or **Demo**.
2. In Demo mode, switch **Single**, **Spread**, or **Binder** to showcase 1 card, a 4-card layout, or a 9-card binder page.
3. The vision tracker follows each card, OCRs the title and collector number, and looks up a compact overlay quote.
4. Glowing boxes and floating price badges stay pinned to each card. The **On-screen total** pill sums the cards currently in view.

Uploaded photos of a single card or a binder page run the same per-card detection, OCR, and overlay pricing. Uploaded `.mp4` / `.webm` / `.mov` clips support play, pause, and scrub while tracking continues.

## Architecture

| Folder | Responsibility |
| --- | --- |
| `src/types/` | Shared TypeScript contracts for OCR, matches, prices, and collection records |
| `src/vision/` | Webcam helpers, multi-card detection, live video tracker, Tesseract OCR, and the animated demo stream |
| `src/pricing/` | Overlay quote client, TTL cache, fuzzy matching, and on-screen session totals |
| `src/ui/` | Full-screen AR viewport, tracked bounding boxes, floating price badges, and the compact HUD |
| `server/` | Express lookup/overlay routes, in-memory cache, live price fetch, and cached fallback |

### Vision

- `createVideoCardTracker()` follows up to 9 cards on webcam, uploaded video, or the demo canvas/stream
- `detectCardsInFrame()` finds every card in a still photo or binder page
- `createDemoCardStream({ mode: 'single' \| 'spread' \| 'binder' })` renders the animated showcase feed
- Tesseract.js OCR reads name, collector number (`4/102`, `199/165`), and HP for each tracked crop

### Pricing

- Browser helpers `lookupOverlayQuote()` / `peekOverlayQuote()` call the TTL-cached `/api/overlay` endpoint
- `totalVideoSession()` computes the floating on-screen total for the cards currently tracked
- Live queries go to the Pokémon TCG API, then TCGdex, then the bundled fallback catalog
- Every quote is labeled **Live**, **Cached**, or **Cached fallback**

### UI

- Strict `100vw × 100dvh` viewport with no dashboard or sidebar
- Normalized `0..1` boxes mapped through `object-fit: cover` and `object-fit: contain` so badges stay pinned on desktop and mobile
- Minimal floating HUD for camera, upload, demo, and the Single / Spread / Binder toggle

## Run locally

```bash
npm install
npm run dev
```

- UI: [http://localhost:5173](http://localhost:5173)
- API: [http://localhost:3001/api/health](http://localhost:3001/api/health)

```bash
npm test
npm run build
npm start
```

Then open [http://localhost:3000](http://localhost:3000).

To check the actual photo-upload flow with external network requests blocked, run
`python scripts/test-browser-ocr.py` against that production server (Python
Playwright and Chromium required). The test recognizes the bundled images from
pixels; only the price reply is a fixture.

Optional catalog refresh:

```bash
npm run build:catalog
```

## Notes

The public Pokémon TCG API can be intermittent. Each provider has its own short cooldown after an outage or rate limit, so TCGdex can still return live prices if Pokémon TCG is unavailable. A missing printing does not pause either provider. The scanner still identifies cards from the bundled catalog and keeps the demo usable with clearly labeled live or cached prices. Sample card art lives in `public/samples/` and is used by the demo stream.
