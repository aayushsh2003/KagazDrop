<div align="center">
  <img src="src/assets/images/kagazdrop_og_card_1798109118037.jpg" alt="KagazDrop — QR-to-Print for Indian Xerox Shops" width="100%" />

  <h1>KagazDrop</h1>
  <p><strong>QR-to-Print queue management, client-side ID card A4 layout studio, UPI billing, and live pickup tracking built for Indian Xerox and print shops.</strong></p>

  <p>
    <img alt="React 19" src="https://img.shields.io/badge/React-19-0D4B4B?style=flat-square" />
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-Strict-0F6E6E?style=flat-square" />
    <img alt="Express" src="https://img.shields.io/badge/Backend-Express%20%2B%20SSE-D97706?style=flat-square" />
    <img alt="Tailwind CSS" src="https://img.shields.io/badge/Styling-Tailwind%20v4-171512?style=flat-square" />
  </p>
</div>

---

## Overview

**KagazDrop** eliminates USB drives, tangled cables, and cluttered shop WhatsApp chats. Walk-in customers scan a counter QR standee on their phone, upload documents or scan ID cards straight into the browser, see exact pricing in `₹`, pay via UPI or cash, and track live printing progress until a ready chime alerts them at the counter.

The app runs as a single self-contained **React + Vite + Express** service with atomic JSON persistence, disk-backed file storage, and real-time **Server-Sent Events (SSE)**—no external database or third-party messaging API required.

---

## Key Features

### Customer Experience
- **Counter QR Upload (`/?view=upload`)** — Attach up to **10 files** (PDF, PNG, JPG, WebP, SVG, TXT up to 25 MB each) in a single token order, or paste **Quick Text** notes.
- **Dedicated ID Card on A4 Studio** — Built for Aadhaar, PAN, Voter ID, and Driving Licence prints:
  - Pure client-side **edge detection** + draggable **4-corner perspective straightening** handles (`TL, TR, BR, BL`).
  - Toggle between **Side-by-side (Top)** (leaves the lower two-thirds of the A4 sheet blank for reuse or trimming) and **Stacked (Centered)**.
  - **Crisp Color**, **B&W Xerox** (shadow-normalized high contrast), and **Original** scan filters.
  - Exports **one single print-ready 200 DPI A4 JPEG** (`1654 × 2339 px`, true `85.6 × 54 mm` ISO ID-1 scale with cut marks). Raw uncropped ID photos never leave the customer's browser.
- **Passport Photo Sheet (8-up)** — Upload one portrait photo and preview an auto-tiled 8-copy `35 × 45 mm` glossy sheet.
- **Mobile Camera Scan & Crop** — Snap and crop documents right from a phone camera before queuing.
- **Mixed B&W & Colour Pricing** — Choose `Mixed` mode and specify exact colour page numbers (e.g. `1, 4-5`); remaining pages are billed and tagged as B&W.
- **Exact UPI QR Checkout** — Generates pre-filled `upi://pay` QR codes with the shop's UPI ID, token note, and exact payable amount.
- **Live Pickup Tracker (`/?view=track`)** — Real-time progress bar (`Received → Printing → Ready → Picked up`), counter notes, estimated wait time, and a **Web Audio API pickup chime** with mute toggle and replay button.

### Shop Counter Experience
- **Live Print Queue (`/`)** — Real-time SSE queue sorted by **Express Rush + newest**, with search, status filters, batch status/payment actions, one-click reprint, and printable pickup receipts.
- **In-Browser Document Preview** — Inspect PDFs, images, text notes, and composed A4 ID-card sheets directly inside the queue inspector; download or print straight from the browser.
- **One-Tap WhatsApp Ready Alerts** — Opens a pre-filled `wa.me` link (plus copy-message button) containing the token number, ready status, and live tracking link—no WhatsApp Business API setup needed.
- **Cash vs UPI Daily Closing Summary** — Track paid totals split by **UPI** vs **Cash**, unpaid balance, and export filtered orders to **CSV**.
- **Privacy Auto-Delete After Pickup** — When enabled in shop settings, marking a job `completed` (or clicking **Purge File**) permanently removes uploaded files from disk while keeping billing records intact for the daily tally.
- **Counter QR Standee (`/?view=qr`)** — Printable poster displaying the shop name, hours, Wi-Fi note, and scannable upload QR.
- **Dynamic Pricing & Settings (`/?view=pricing`)** — Edit B&W/colour rates, duplex discount, paper stock surcharges, binding/lamination fees, flat ID card & passport sheet fees, express rush fee, promo codes, UPI ID, and privacy settings. Changes broadcast live to every open tab.

---

## How Data Travels

```text
[Customer Phone Browser]           [Express Server (server.ts)]           [Shop Counter Browser]
  Upload / ID Card Studio  ──POST /api/jobs (multipart)──►  Validates specs & recomputes price
  (edge detect, warp, A4                                    Writes file(s) -> data/uploads/
   compose stay in browser)                                 Atomic write   -> data/store.json
                           ◄──SSE: job:created / tracked──► Live-updates Queue & Tracker
  Track View (Web Audio)   ◄──SSE: job:updated / tracked──  PATCH /api/jobs/:id (status / pay)
```

### Real-Time SSE Events (`GET /api/events`)
| Event | Audience | Payload |
| --- | --- | --- |
| `job:created` | Counter queue | Full new `PrintJob` object |
| `job:updated` | Counter queue | Updated `PrintJob` (status, payment channel, note, purge timestamp) |
| `job:tracked` | Customer tracker | Sanitized `PublicTrackedJob` (omits phone number & raw file paths) |
| `job:deleted` | Counter queue | `{ id, token }` |
| `shop:updated` | All open tabs | Updated `ShopSettings` and live pricing rules |

### Storage Model
- **`data/store.json`** — Shop settings, pricing rules, token counter, and print job records. Saved via temp file (`store.json.tmp`) + atomic rename to prevent corruption.
- **`data/uploads/`** — Uploaded PDFs, images, text files, and composed 200 DPI A4 ID card JPEGs stored under safe generated filenames with path-traversal protection. Once purged for privacy, `GET /api/files/:id` returns HTTP `410`.

---

## API Reference

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/config` | Returns runtime app configuration (e.g. `appUrl`) |
| `GET` | `/api/events` | Persistent Server-Sent Events stream for live sync |
| `GET` | `/api/shop` | Fetch current shop profile, pricing, UPI ID, and privacy settings |
| `PUT` | `/api/shop` | Validate and save shop settings; broadcasts `shop:updated` |
| `GET` | `/api/jobs` | List print jobs (supports `?status=` and `?q=` filters) |
| `POST` | `/api/jobs` | Create job (`multipart/form-data`), validate & price server-side |
| `GET` | `/api/jobs/track/:code` | Fetch sanitized public tracking info for a pickup token |
| `PATCH` | `/api/jobs/:id` | Update status, payment status, Cash/UPI channel, or counter note |
| `POST` | `/api/jobs/batch` | Batch-update multiple jobs' status or payment channel |
| `POST` | `/api/jobs/:id/reprint` | Duplicate an active unpurged job with a fresh pickup token |
| `POST` | `/api/jobs/:id/purge-files` | Permanently delete uploaded files from disk while retaining billing |
| `DELETE` | `/api/jobs/:id` | Remove job record and its stored files |
| `GET` | `/api/files/:id` | Stream preview (`?fileId=`) or download (`?download=1`); returns `410` if purged |
| `GET` | `/robots.txt` | Dynamic crawler rules disallowing `/api/` and linking the sitemap |
| `GET` | `/sitemap.xml` | Dynamic XML sitemap covering all public KagazDrop routes |

---

## Project Structure

```text
.
├── index.html                        # SEO metadata, OpenGraph/Twitter tags, Schema.org JSON-LD
├── server.ts                         # Express API, multer uploads, pricing engine, SSE, SEO routes
├── vite.config.ts                    # Vite 8 + React + Tailwind v4 build config
├── public/
│   ├── favicon.svg                   # Vector app favicon
│   └── site.webmanifest              # Web App Manifest (en-IN, standalone, brand colors)
├── data/
│   ├── store.json                    # Atomic JSON store (auto-created on boot)
│   └── uploads/                      # Uploaded print files (auto-created on boot)
└── src/
    ├── App.tsx                       # App shell, URL routing, SSE listener, dynamic SEO sync
    ├── index.css                     # Tailwind v4 theme tokens & typography
    ├── assets/images/                # Social share card banner (copied to dist/ on build)
    ├── shared/
    │   ├── types.ts                  # Shared TypeScript models & display label maps
    │   └── pricing.ts                # Pricing engine, page-range parser, UPI & WhatsApp helpers
    ├── lib/
    │   ├── api.ts                    # Typed fetch client for /api/*
    │   ├── audioChime.ts             # Web Audio API ready alert chime generator
    │   ├── idCardProcessor.ts        # Edge detection, homography warp, filters, A4 composer
    │   ├── pdfUtils.ts               # Client-side PDF page counter
    │   └── seo.ts                    # Per-view title, description, canonical, robots manager
    └── components/
        ├── QueueView.tsx             # Operator workbench, inspector, batch & WhatsApp actions
        ├── CustomerUploadView.tsx    # Multi-file upload, templates, mixed colour & checkout
        ├── IdCardLayoutStudio.tsx    # Front/back ID card studio with live A4 preview
        ├── IdCardCornerModal.tsx     # Interactive 4-corner perspective straightening modal
        ├── ScanCropModal.tsx         # General camera scan cropper for standard/passport files
        ├── TemplateSheetPreview.tsx  # Passport 8-up & legacy ID card printable preview
        ├── DailySummaryPanel.tsx     # Cash vs UPI closing tally & summary breakdown
        ├── CounterQrView.tsx         # Printable counter QR standee
        ├── TrackOrderView.tsx        # Live customer tracker with UPI QR & audio chime
        ├── PricingView.tsx           # Shop profile, rates, promo codes, privacy toggle
        ├── ReceiptPrintModal.tsx     # Printable pickup receipt with tracking QR
        └── QrCodeGraphic.tsx         # Crisp inline SVG/canvas QR generator
```

---

## SEO & Discoverability

KagazDrop ships with full search-engine and social-sharing support out of the box:

- **Targeted `<title>` & `<meta name="description">`** tuned for search snippet lengths on every view.
- **Dynamic per-view metadata** (`src/lib/seo.ts`) updating page title, description, canonical URL, OpenGraph, and Twitter/X tags as users navigate between Upload, Counter QR, Track Order, and Pricing.
- **Privacy-aware indexing**: Individual customer tracking links (`/?view=track&code=K-105`) automatically switch to `noindex, nofollow` so pickup tokens are never indexed by search engines.
- **Rich Social Cards**: Pre-rendered 16:9 OpenGraph/Twitter banner (`src/assets/images/kagazdrop_og_card_1798109118037.jpg`) rewritten to absolute URLs by `server.ts` in production so WhatsApp, X, Slack, and LinkedIn previews render cleanly without running JavaScript.
- **Schema.org JSON-LD (`@graph`)**: `WebApplication` (INR pricing, `featureList`, `en-IN`) + `FAQPage` structured data in `index.html`.
- **Dynamic `/robots.txt` and `/sitemap.xml`** served directly from Express using `APP_URL` (or the incoming request host) so search crawlers always discover valid absolute URLs.
- **Favicon & Web App Manifest** (`/favicon.svg`, `/site.webmanifest`).

---

## Getting Started

### Prerequisites
- **Node.js 20+**
- **npm 10+**

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables (optional)
Copy `.env.example` to `.env` if deploying behind a custom domain:

```env
APP_URL="https://your-domain.example"
PORT=3000
```

| Variable | Description |
| --- | --- |
| `APP_URL` | Public base URL used in counter QR links, `sitemap.xml`, `robots.txt`, and absolute `og:image` / `canonical` tags. Falls back to the request host if unset. |
| `PORT` | HTTP port for the Express server (defaults to `3000`). |
| `GEMINI_API_KEY` | Optional template variable from `.env.example`; not required by KagazDrop's core print shop workflow. |

### 3. Run in development
```bash
npm run dev
```
Starts Express with Vite middleware mounted on `http://localhost:3000`.

### 4. Type-check, build, and run in production
```bash
npm run lint     # tsc --noEmit
npm run build    # Builds Vite frontend into dist/ and copies src/assets/
npm start        # Runs Express serving dist/ and /api/* on PORT
```

---

## License

Private project — adapt and deploy for your own print or Xerox shop.
