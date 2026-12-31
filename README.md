# Felizbay — Astro 7 Multilingual Platform

Multilingual (37 languages) water sports equipment site for **Felizbay**, built on [Astro 7](https://astro.build) (Vite 8 / Rolldown, Rust compiler), pure static generation (`output: 'static'`), deployed to **Cloudflare Pages + 6 Workers**.

**Scale:** ~3,262 pages across 37 languages, 0 build errors
**Domains:** `felizbay.com` (production; `www.felizbay.com/*` → apex via Cloudflare Redirect Rule, 301 single-hop, path-preserving), `assets.felizbay.com` (R2 asset storage)

## 0. Quick Start — How to Understand This Site (AI & Newcomer Guide)

Read in this order:

1. `AGENTS.md` — operating rules, build/check commands, encoding/gate conventions.
2. `TECH.md` — full Chinese deep-dive: i18n, product pages, Workers, commerce, R2, pitfalls.
3. `README.md` §1–§4 — architecture, tech stack, directory map, Workers and routes.
4. `docs/felizbay-3.0-architecture.md` — current architecture (2026-12-31): commerce/CRM/analytics + GEO audit/visibility/AI referral attribution.
5. `docs/felizbay-3.0-release-checklist.md` — deploy/verification and remaining blockers.
6. `docs/github-secrets-setup.md` — GitHub Actions secrets, GEO R2 inputs, Gemini quota guard and verification.
7. `package.json` scripts — build, check, audits, smoke and deploy entry points.

## 1. Architecture Overview

```
Request -> felizbay.com/{lang}/{path}
  -> Cloudflare CDN (Brotli/gzip, HTTP/3, WAF; www.* -> apex 301)
  -> Cloudflare Pages (static HTML, 37 locales)
       /api/contact*                         -> contact-worker (inquiry + RFQ/lead)
       /api/cart*, /api/checkout/session*    -> commerce-worker
       /api/shipping/quote*, /api/analytics/*, /api/orders/*, /api/webhooks/payment* -> commerce-worker
       /news*, /rss.xml                      -> news-worker (D1-backed)
       /api/chat*, /api/ask*, /api/ai/*      -> ai-worker (RAG + advisor APIs)
       /api/admin/*, /api/auth/*, /api/account/* -> admin-worker
       /api/automation/*                     -> automation-worker
  -> R2: felizbay-assets (media/files), felizbay-data (SEO/AI data)
  -> D1: Felizbay-db (auth, commerce, CRM, analytics)
```

All pages are pre-rendered at build time (pure SSG, no SSR adapter). API Workers handle dynamic requests at the edge.

**Commerce / CRM / analytics routes (2026-12):**

- `/api/cart*`, `/api/checkout/session*`, `/api/shipping/quote*`, `/api/analytics/*`, `/api/orders/*`, `/api/webhooks/payment*` → `commerce-worker`
- `/api/account/*` → `admin-worker` (better-auth session; account order history)
- `/api/admin/leads*`, `/api/admin/marketing/*` → `admin-worker` (admin-gated CRM/attribution)
- Transactional pages `/cart/`, `/checkout/`, `/order-confirmation/`, `/account/orders/` are EN-only + `noindex`; they are excluded from sitemaps.

All locale URLs use **path-based** format: `felizbay.com/fr/products`, `felizbay.com/de/guides`.

---

## 2. Tech Stack

| Layer           | Technology                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------- |
| Framework       | Astro 7.4 (`output: 'static'`, Vite 8 / Rolldown)                                             |
| Styling         | Tailwind CSS v4 via `@tailwindcss/vite` plugin                                                |
| Icons           | tabler (via astro-icon)                                                                       |
| Fonts           | Inter Variable (fontsource)                                                                   |
| AI              | Workers AI (bge-m3 embeddings, llama-3.3-70b-instruct-fp8-fast)                               |
| Vector DB       | Cloudflare Vectorize (`ai-index-v2`, 1024-dim cosine)                                         |
| Admin CMS       | Keystatic (GitHub API-backed via admin-worker)                                                |
| Contact         | Resend email + Turnstile captcha (via contact-worker)                                         |
| Auth            | better-auth (Google OAuth, D1-backed sessions, Turnstile)                                     |
| Frontend Host   | Cloudflare Pages (Direct Upload)                                                              |
| Backend Workers | 6 Workers: contact, commerce, ai, admin, automation, news                                     |
| Database        | Cloudflare D1 (`Felizbay-db`: commerce/orders/payments/CRM/analytics + inquiries/news/auth)   |
| Asset Storage   | Cloudflare R2 (assets + data buckets)                                                         |
| CI/CD           | GitHub Actions (ci.yml PR gate + deploy.yml on main + ai-index.yml post-deploy index rebuild) |
| SEO/GEO         | llms.txt (37 langs), llms-full.txt, entity.json, JSON-LD, sitemap                             |
| Compression     | Cloudflare edge (Brotli/gzip)                                                                 |
| MDX             | @astrojs/mdx                                                                                  |

---

## 3. Directory Structure

```
.
├── src/
│   ├── pages/                  # 37 locales + root EN; products, guides, pool-ideas, keystatic, transactional pages
│   ├── components/             # widgets, product, pool, common (CommerceAnalytics)
│   ├── data/                   # products, product-commerce, product-evidence, product-shipping, catalog, page YAML
│   ├── lib/advisor/            # deterministic recommendation/compatibility/calculator rules
│   ├── layouts/                # Layout, PageLayout, ProductLayout, AdminLayout
│   └── i18n/                   # routing, generated dictionaries/pages
├── workers/
│   ├── contact-worker/         # inquiry + RFQ/lead
│   ├── commerce-worker/        # cart/checkout/webhook/shipping/inventory/analytics
│   ├── ai-worker/              # RAG + structured advisor APIs
│   ├── admin-worker/           # auth + CMS + CRM/marketing/account APIs
│   ├── news-worker/            # D1 news/RSS/sitemap
│   ├── automation-worker/      # cron/GEO pipeline
│   └── shared/                 # auth, schema, client, news-render
├── migrations/                 # D1 0000–0014 (auth, inquiry, commerce, CRM, analytics, advisor, AI referral)
├── functions/_middleware.ts    # Pages middleware (locale + R2 redirect)
├── scripts/                    # build/validation/audit scripts
└── dist/                       # build output
```

> Transactional pages: `src/pages/cart.astro`, `checkout.astro`, `order-confirmation.astro`, `account/orders.astro` (EN-only + noindex). Commerce data: `src/data/product-commerce.json/.ts`, evidence: `src/data/product-evidence.ts`, shipping rules: `src/data/product-shipping.ts`, advisor rules: `src/lib/advisor/`.

## 4. Workers

### 4.1 contact-worker (felizbay-contact)

- **Route:** `felizbay.com/api/contact*`
- **Methods:** `POST`
- **Bindings:** `DB` (D1 — `Felizbay-db`), `DATA_BUCKET` (R2 — `felizbay-data`, inquiry attachments)
- **Features:**
  - JSON + HTML form body parsing with validation (firstName, lastName, company, address, zip, country, email, tel, subject, message)
  - **Multipart file upload** (optional `file` field): max 20 MB; extension allow-list (png, jpg, jpeg, svg, webp, pdf, ai, psd, dwg, dxf, zip); magic-number content sniffing per extension; stored to R2 at `inquiry-files/{uuid}.{ext}` before the D1 insert, with the key saved in the `inquiry.logoKey` column
  - Email validation + `SPAM_KEYWORDS` filtering
  - **Honeypot** (`email_confirm` field): returns HTTP 200 with a fake UUID, writes nothing. **Client-side guard (2026-10):** `Contact.astro` page JS deletes `email_confirm` from the fetch payload and clears the DOM input before submit — browsers/password managers autofill the off-screen field despite `autocomplete="off"`, which silently dropped real inquiries (post-mortem: `docs/technical-audit-2026-10.md` §2.1). The server honeypot now only catches raw-HTTP bots.
  - **Cloudflare Turnstile** verification (`verifyTurnstile`) when `TURNSTILE_SECRET_KEY` is set
  - **Rate limit**: max 5 submissions per IP per hour via the D1 `rate_limit` table — returns HTTP 429 + `Retry-After`
  - Submission stored in D1 `inquiry` table; IP + User-Agent captured
  - Resend API email sending with `Reply-To` set to the submitter (attachment name included when a file was uploaded)
  - CORS headers
- **Secrets:** `CONTACT_RESEND_API_KEY`, `CONTACT_EMAIL_TO`, `CONTACT_FROM_EMAIL`, `CONTACT_FROM_NAME`, `TURNSTILE_SECRET_KEY`

### 4.2 ai-worker (felizbay-ai)

- **Routes:** `felizbay.com/api/chat*`, `/api/ask*`, `/api/search*`, `/api/embed*`, `/api/reindex*`, `/api/ai/*`
- **Bindings:** `AI` (Workers AI), `VECTORIZE` (ai-index-v2), `DATA_BUCKET` (R2 — reindex state/meta/log + rate-limit counters, answer cache, daily quota)
- **Cron:** daily 03:00 UTC — R2 housekeeping (stale rate-limit windows, old cache days, quota files), then resumes any pending knowledge-index rebuild (hash-skipped when the corpus is unchanged)
- **Knowledge corpus:** generated at build time by `scripts/generate-ai-corpus.mjs` from the final `dist/` HTML (self-canonical, non-thin pages only) → `dist/ai-corpus/<locale>.json` + `dist/ai-corpus.json` manifest with per-locale hashes
- **Abuse protection:**
  - **Rate limits** (per-IP fixed windows in R2, fail-open, HTTP 429 + `Retry-After`): ask/chat 10 per 10 min, search 60 per min, embed 10 per 10 min
  - **Answer cache** (6 h TTL, R2 day-bucketed keys): first-turn AI-mode answers are cached and replayed without hitting Workers AI
  - **Daily embed budget** (`DAILY_EMBED_BUDGET` = 6000): reindex pauses with HTTP 503 + `{paused: "budget", resumeAt}` when exhausted; the daily cron and `ai-index.yml` both resume gracefully
- **Endpoints:**
  - `POST /api/chat` — Conversational chat with RAG (Vectorize + llama-3.3-70b-instruct-fp8-fast)
  - `POST /api/ask` — Product recommendation with sources; returns `{answer, matches, sources, mode}` where `mode` is `ai` (vector RAG), `keyword` (corpus keyword fallback) or `none`
  - `POST /api/search` — Vector similarity search (top 20 results)
  - `POST /api/embed` — Text embedding via bge-m3 (1024-dim)
  - `POST /api/reindex` — Token-gated incremental rebuild (`Authorization: Bearer REINDEX_TOKEN`; 404 while the secret is unset); processes ~1200 chunks per call against the published corpus and returns `{done, remaining}` so callers can loop; deletes stale chunk IDs per locale; 503 `paused-budget` when the daily embed budget is spent
  - `GET /api/quota` — Usage status: daily counters (AI answers, reindex embeds, remaining embed budget) + configured limits
  - `GET /api/sitemap` — AI sitemap (root + 14 languages)
  - `POST /api/ai/recommend` — deterministic retail recommendations with reasons/limitations/evidence
  - `POST /api/ai/compare` — up to 4 SKUs, published fields + verification status
  - `POST /api/ai/compatibility` — heater/filter/bubble/cover/jets compatibility (needs_confirmation when unverified)
  - `POST /api/ai/calculate` — geometry-only volume/weight estimate with assumptions
  - `POST /api/ai/shopping-guide` — personal buying steps
- **Secrets:** `REINDEX_TOKEN` (synced by deploy.yml; also used by ai-index.yml)
- **CI:** deploy.yml ensures `ai-index-v2` exists (1024-dim cosine) before deploying workers; `ai-index.yml` runs after every successful deploy — loops `POST /api/reindex` until done, then smoke-tests `/api/ask`

### 4.3 admin-worker (felizbay-admin)

- **Routes:** `felizbay.com/api/admin/*`, `/api/auth/*`
- **Bindings:** `DB` (D1 — `Felizbay-db`, shared with contact/news/automation), `DATA_BUCKET` (R2 — `felizbay-data`, inquiry attachments)
- **Auth:** [better-auth](https://better-auth.com) with D1-backed sessions (`drizzleAdapter`), Google OAuth + email/password, Turnstile on login, `ADMIN_EMAILS` as the admin role source of truth (`isAdminEmail`), admin plugin for user/session management
- **Endpoints:**
  - `POST /api/auth/login` — better-auth login (Google OAuth / email + password, Turnstile)
  - `GET /api/auth/logout` — Logout
  - `GET /api/auth/*` — better-auth session endpoints
  - `GET /api/admin/list` — List GitHub repo contents
  - `GET /api/admin/read` — Read file from GitHub (frontmatter/yaml formats)
  - `POST /api/admin/create` — Create file on GitHub (draft branch)
  - `POST /api/admin/update` — Update file on GitHub (draft branch, supports YAML)
  - `POST /api/admin/delete` — Delete file on GitHub
  - `POST /api/admin/publish` — Merge draft → main
  - `POST /api/admin/save-token` — Verify + save GitHub token to cookie
  - `GET /api/admin/inquiries` — Read contact submissions from D1 (latest 50)
  - `GET /api/admin/inquiries.csv` — Export all submissions as CSV (formula-injection safe: cells starting with `= + - @` are prefixed with `'`; served `Cache-Control: private, no-store`)
  - `GET /api/admin/inquiries/file?id=...` — Stream an inquiry's R2 attachment (admin-gated; `Content-Security-Policy: default-src 'none'; sandbox`, `X-Content-Type-Options: nosniff`, inline for images, `attachment` for everything else)
  - `GET /api/admin/refactor/scan`, `POST /api/admin/refactor/apply` — Link-refactor scan/apply
  - `GET/POST /api/admin/leads*` — CRM leads, detail, status, activity, quotation and CSV
  - `GET /api/admin/marketing/stats|attribution` — revenue/orders/AOV/leads/top products/source attribution
  - `GET /api/account/orders` — non-admin better-auth session; account order history
- **Secrets:** `BETTER_AUTH_SECRET`, `SESSION_SECRET`, `GITHUB_TOKEN`, `ADMIN_EMAILS`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TURNSTILE_SECRET_KEY`
- **Vars:** `GITHUB_OWNER`, `GITHUB_REPO`, `BETTER_AUTH_URL`

### 4.4 news-worker (felizbay-news)

- **Routes:** `/{lang}/news*`, `/{lang}/rss.xml`, `/sitemap-news.xml`, `/llms/news*` (37 languages + root)
- **Bindings:** `DB` (D1 — `Felizbay-db`, `news` table)
- **Features:**
  - Serves news posts, RSS feeds, news sitemap and LLM markdown directly from D1 (no static news pages)
  - Admin composes news at `/keystatic/news` (writes to D1 via admin API)
  - Seeded on first deploy by `scripts/seed-news.mjs` (only when table is empty)

### 4.5 automation-worker (felizbay-automation)

- **Route:** `felizbay.com/api/automation/*`
- **Cron:** Daily `0 2 * * *`; weekly visibility sampling Mondays `0 3 * * 1`
- **Bindings:** `DATA_BUCKET` (R2), `DB` (D1)
- **Endpoints:**
  - `POST /api/automation/run` — Run full automation pipeline
  - `POST /api/automation/geo-generate` — Validate FAQ templates against visible source-text quotes; grounded FAQs are written to R2, ungrounded templates are skipped with explicit reasons (no placeholder copy)
  - `POST /api/automation/gsc-fetch` — Fetch real Google Search Console data (OAuth refresh token + Search Analytics API); failures are explicit and never overwrite successful history
  - `POST /api/automation/rules/run` — Evaluate SEO rules against `seo/rules.json` from R2
  - `GET /api/automation/tasks/export?format=json|csv|md` — Export SEO tasks
  - `GET /api/automation/geo/score` — Crawl core pages/locales plus robots, sitemaps, llms.txt, llms-full.txt, llms-index, entity.json, and product markdown endpoints; return per-check `pass` / `fail` / `unverifiable` with observed evidence and fix recommendations under `seo/scores/geo.json`
  - `POST /api/automation/geo/visibility` — Weekly sample real procurement prompts against configured AI engines; save raw answers, brand mentions, citation URLs, competitor/watchlist matches, and per-question/locale/engine summaries under `geo/visibility/`
  - `GET /api/automation/geo/visibility` — Return the latest sampled answers (`geo/visibility/latest.json`), run history, and trend series by engine, locale, and question (protected)
  - `POST /api/automation/indexnow` — Ping IndexNow for URL changes
  - `GET /api/automation/cleanup-db?token=...` — Daily D1 maintenance (purge expired better-auth sessions/verifications + `rate_limit` rows > 30 days + better-auth `rateLimit` rows older than 24 h); token-checked when `CLEANUP_TOKEN` is set
- **Auth:** all manual automation endpoints require `Authorization: Bearer AUTOMATION_API_TOKEN`; the scheduled cron calls the functions directly and does not need the token.
- **Vars:** `INDEXNOW_KEY`, `INDEXNOW_HOST`, `INDEXNOW_KEY_LOCATION`, `CLEANUP_TOKEN`, `GEO_SITE_URL`, `GEO_VISIBILITY_MAX_PROMPTS` (default 8), optional `OPENAI_MODEL` / `PERPLEXITY_MODEL` / `ANTHROPIC_MODEL` / `GEMINI_MODEL`
- **Gemini free-tier guard:** Gemini calls are serialized with a 6.5s minimum interval, 20s retry on 429/503, and a 6-hour run cooldown; the weekly run samples at most 8 prompts by default. Avoid repeated manual triggers (`?force=1` bypasses cooldown but consumes quota).
- **Visibility secrets:** optional `OPENAI_API_KEY`, `PERPLEXITY_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`; unconfigured engines are recorded as `unconfigured` and never receive synthetic answers. With no keys the run returns 503 without writing history.
- **Visibility inputs:** `geo/visibility/prompts.json` (manual/sales prompts) takes precedence; otherwise prompts are derived from procurement-intent queries in the latest `analytics/gsc/history.json`. `geo/visibility/config.json` adds brand aliases, owned domains, and a competitor watchlist (`name`, `aliases`, `domains`). Raw provider payloads are archived under `geo/visibility/runs/<runId>.json`; latest answers and 26-run trend summaries live in `geo/visibility/latest.json` and `geo/visibility/history.json`.
- **Daily pipeline:** D1 cleanup → GEO pipeline (GSC fetch → Rule engine → GEO generator → Evidence-backed GEO audit → R2)
- **Weekly pipeline:** visibility sampling (prompts × configured engines) → `geo/visibility/latest.json` + rolling history/trend

### 4.6 commerce-worker (felizbay-commerce)

- **Routes:** `/api/cart*`, `/api/checkout/session*`, `/api/shipping/quote*`, `/api/analytics/*`, `/api/orders/*`, `/api/webhooks/payment*`
- **Bindings:** `DB` (D1 — cart, orders, payments, inventory, analytics)
- **Features:**
  - Anonymous cart (`fb_cart` HttpOnly cookie, 30-day expiry); POST add / PUT exact quantity (idempotent) / DELETE
  - Server-side pricing from `src/data/product-commerce.ts`; client amounts are never trusted
  - Stripe Checkout Session + HMAC-verified webhook; `payment_event(provider, event_id)` idempotency
  - Shipping quote by country + packed weight; returns `quoteRequired` when rates/weights are missing (checkout 409)
  - Inventory reservation/commit/release for tracked SKUs
  - First-party analytics session/event ingestion (no PII) and `order_attribution`
  - AI-assistant referral classification (ChatGPT, Perplexity, Claude, Gemini, Copilot, Grok, DeepSeek, Meta AI, etc.) from referrer host or UTM (`ai_referral`), preserved as first-touch session attribution and carried into paid-order attribution
- **Secrets:** `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, optional `SHIPPING_RATES_JSON`, `RESEND_API_KEY` + `ORDER_FROM_EMAIL` (order confirmation email)
- **Gate:** `src/data/site/checkout.ts` `CHECKOUT_ENABLED` remains `false` until Stripe + shipping data are verified; Merchant Feed stays empty while disabled.

### 4.7 Account / CRM / marketing (admin-worker additions)

- `GET /api/account/orders` — better-auth session (non-admin), returns the signed-in email's last 50 orders; powers `/account/orders/`
- `GET/POST /api/admin/leads*` — lead list/detail/status/activity/quotation/CSV; powers `/keystatic/crm/`
- `GET /api/admin/marketing/stats|attribution` — paid revenue, orders, AOV, purchase events, leads, top products, source attribution, and `aiReferrals` (sessions → `generate_lead` events → paid orders/revenue by platform); powers `/keystatic/marketing/`
- `contact-worker` also creates `lead` + `RFQ-YYYYMM-XXXX` on every inquiry and resolves first-touch referrer/UTM from the anonymous analytics session id supplied by the contact form. `analytics_session` / `order_attribution` gain `referral_channel` + `ai_platform` in migration `0014_ai_referral.sql`; crawl hits and answer citations are intentionally not counted as referral sessions.

### 4.8 Worker Constraints

**All Workers must be under 3 MB** (uncompressed code + static assets) per Cloudflare Workers deployment limit.

Rules to keep Workers under 3 MB:

- Do **not** bundle JSON data files into Worker code — load data from R2 at runtime
- Do **not** include large libraries; prefer edge-native APIs
- Use `wrangler.toml` `[assets]` or R2 for static assets, not inline
- Run `npx wrangler deploy --dry-run` to check size before deploying
- If a Worker exceeds the limit, move data to R2 or split into multiple Workers

---

## 5. Routing & Middleware

### 5.1 Locale Detection

Two layers of locale detection:

1. **Astro middleware** (`src/middleware.ts`) — Sets `context.locals.lang` for SSG pages
2. **Pages Functions** (`functions/_middleware.ts`) — Runs at edge before Pages serves static files:
   - Priority: Cookie (`x-user-locale`) → Geo-IP (`cf-ipcountry`) → Accept-Language → Default `en`
   - Redirects `/{lang}/` for detected non-English users
   - Excludes: `/api`, `/keystatic`, `/admin`, `/login`, `/internal`, file extensions

### 5.2 R2 Asset Redirect

`functions/_middleware.ts` redirects `/images/*` and `/files/*` to `https://assets.felizbay.com/{path}` (301)

### 5.3 Supported Languages (37)

37 languages total (see `src/i18n/generated/i18n-config.json`): 16 localized incl. `en` (`fr`, `de`, `es`, `pt`, `ar` RTL, `it`, `ru`, `pl`, `nl`, `sv`, `no`, `el`, `fi`, `da`, ...) + degraded languages (EN-fallback, canonical folded to EN by `fold-untranslated-canonical.mjs`). Removed locales (`zh`, `vi`, `hi`, `ja`, `ko`) 301-redirect to the prefix-stripped path.

---

## 6. Build Pipeline

### 6.1 Commands

| Command                   | Purpose                                                    |
| ------------------------- | ---------------------------------------------------------- |
| `npm run dev`             | Astro dev server                                           |
| `npm run build`           | Full production build (incl. GEO files)                    |
| `npm run build:geo`       | Generate GEO files only                                    |
| `npm run deploy`          | Build + Pages deploy                                       |
| `npm run deploy:all`      | Build + Pages + 6 Workers deploy                           |
| `npm run deploy:r2`       | Upload assets to R2                                        |
| `npm run check`           | Astro check + eslint + prettier + commerce/evidence + i18n |
| `npm run verify:commerce` | Product commerce SSOT + evidence gates                     |
| `npm run audit:quality`   | SEO score + i18n parity (requires dist)                    |
| `npm run perf:budget`     | Static JS/CSS/image performance budget (requires dist)     |
| `npm run smoke`           | Production smoke (60 checks)                               |
| `npm run smoke:commerce`  | Opt-in commerce/advisor smoke (after workers deploy)       |

### 6.2 Build Process

```

1.  scripts/geo-build.mjs → Build GEO content & llms.txt (37 langs)
2.  scripts/generate-data-json.mjs → Generate i18n build data into src/i18n/generated/
    (page-content.json ~6.8 MiB + site-data.ts 2.2 MiB; site keys only, content-v2* excluded;
    page-content.json is NEVER written to public/ — Pages rejects files ≈25 MiB)
3.  scripts/generate-geo-files.ts → Generate entity.json + auto-build llms-full.txt
    (tsx) (idempotent: 63 products × all languages + all pages)
4.  scripts/_gen-uiall.cjs → Generate UI components (37 languages)
5.  scripts/_gen-pages.cjs → Generate page content TS modules from YAML
6.  scripts/gen-icon-svgs.cjs → Generate icon SVGs
7.  scripts/generate-image-dimensions.mjs → Resolve width/height for all images (image-dimensions.json, CLS fix)
8.  astro build → Static site to dist/ (~3,262 pages)
9.  scripts/mirror-root-en.mjs → Mirror English root pages to /en/
10. scripts/generate-sitemaps.mjs → Generate per-locale sitemaps
11. scripts/generate-merchant-feed.mjs → GMC merchant feed (gates: MDX price×100 == checkout unitAmount + image exists in public/)
12. scripts/validate-dist.mjs → Full dist scan gate (broken links, missing images, meta)
13. scripts/fold-untranslated-canonical.mjs → Fold degraded-language canonicals to EN
14. scripts/clean-public-assets.mjs → Clean temp assets
15. scripts/generate-ai-corpus.mjs → AI knowledge corpus → dist/ai-corpus/*.json + manifest (consumed by ai-worker /api/reindex)
16. (optional) scripts/fast-upload-r2.mjs → Upload to R2 (assets + data) + auto-prune stale R2 objects

```

### 6.3 CI/CD (GitHub Actions)

**Two workflows:**

| Workflow     | Trigger        | Steps                                                                                                                                                                                                |
| ------------ | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci.yml`     | Pull requests  | npm ci → `npm run check` → `npm run build` (with `PUBLIC_TURNSTILE_SITE_KEY`) → commerce/evidence tests → 6 worker dry-run bundles                                                                   |
| `deploy.yml` | Push to `main` | credential guard → npm ci → `npm run check` → `npm run build` → R2 upload → D1 migrations + schema check → secrets/Vectorize → `npm run deploy:workers` (6 workers) → Pages deploy → CDN cache purge |

**First-time setup (creating Cloudflare resources, domain migration, third-party keys, GitHub secrets):** see [`SETUP.md`](./SETUP.md) and [`docs/github-secrets-setup.md`](./docs/github-secrets-setup.md) — CI only deploys into pre-existing resources (Pages project, R2 buckets, D1 database, zone).

**Required Secrets:** `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID`, `CF_PROD_D1_ID`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, `CONTACT_EMAIL_TO`, `CONTACT_FROM_EMAIL`, `BETTER_AUTH_SECRET`, `ADMIN_EMAILS`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`; commerce/automation optional: `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `SHIPPING_RATES_JSON`, `ORDER_FROM_EMAIL`, `AUTOMATION_API_TOKEN`, `GSC_CLIENT_ID`, `GSC_CLIENT_SECRET`, `GSC_REFRESH_TOKEN`, `GSC_SITE_URL`, `REINDEX_TOKEN`, `GEMINI_API_KEY`, optional `OPENAI_API_KEY`, `PERPLEXITY_API_KEY`, `ANTHROPIC_API_KEY`.

The deploy workflow degrades gracefully: if the Cloudflare secrets are not configured, the build still runs and only the Cloudflare steps are skipped (via the `guard` step).

### 6.4 R2 Asset Upload

Images, photos, PDFs, and other static files must be uploaded to R2, **not committed to the repo**.

- **Bucket:** `felizbay-assets` (served via `assets.felizbay.com`)
- **Upload command:** `npm run deploy:r2` (runs `scripts/fast-upload-r2.mjs`)
- **Source dir:** `public/images/` and `public/files/` are uploaded to R2
- **Auto-prune (2026-10):** every upload also deletes stale R2 objects (`data/`, `images/`, `files/` prefixes) whose local source no longer exists — guards: empty local prefix skipped, >200 stale objects aborts prune with warning, prune failure never fails the deploy
- **Repo:** Only keep source assets in `public/` for build-time processing; large media files go directly to R2
- **URL pattern:** `https://assets.felizbay.com/images/Felizbay/products/{slug}.webp`

---

## 7. SEO & GEO

### 7.1 GEO Files (AI-facing)

| File               | Path                                                                   | Purpose                                                                                                         | Generation                                                                       |
| ------------------ | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `llms.txt`         | `/llms.txt`                                                            | Curated AI knowledge manifest (company, products, knowledge, guides, pool ideas, support, markdown endpoints)   | Hand-maintained at `public/llms.txt`; generator only writes a default if missing |
| `llms-full.txt`    | `/llms-full.txt`                                                       | Full AI knowledge base — hand-curated brand/OEM/certification/FAQ sections + every site page (111 URLs, 0 dead) | `## Site Pages` section rebuilt each build by `scripts/generate-geo-files.ts`    |
| Markdown endpoints | `/llms-index` + `/llms/{guides,procurement,ideas,products,v2,pages}/*` | Plain-markdown versions of all content (47 endpoints)                                                           | Prerendered APIRoutes in `src/pages/llms/` + `src/pages/llms-index.ts`           |
| `entity.json`      | `/.well-known/entity.json`                                             | Schema.org Organization entity (areaServed, contactPoint, makesOffer, sameAs, knowsAbout)                       | From `src/data/geo/entity.json`                                                  |

### 7.2 AI Search Index

- **Vectorize** — `scripts/generate-ai-corpus.mjs` emits `dist/ai-corpus/*.json` (16 locales, ~982 chunks); the "AI Index (Vectorize)" workflow embeds it, and `ai-worker` serves `/api/search` (similarity search) and `/api/chat`
- **`/search-index.json`** — static full-text index regenerated at build (`src/pages/search-index.json.ts`)
- **`/rss.xml`** — served by `news-worker` from D1 (no static file)

### 7.3 GEO Optimization

| Feature             | Implementation                                                                                                                                                                                                                            |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sitemaps            | Single entry `sitemap-index.xml` (declared in `robots.txt`) aggregating 7 shards: sitemap-entity, sitemap-products, sitemap-community, sitemap-media, sitemap-learning, ai-sitemap (20 sections), knowledge-sitemap (40 URLs) — ~329 URLs |
| JSON-LD             | Single `@graph` entity hub via `buildGraph()` (`src/utils/schema-graph.ts`) + page-level FAQPage/ItemList/BreadcrumbList (see JSON-LD Entity Hub)                                                                                         |
| llms.txt            | `/llms.txt` (hand-curated) + `/llms-full.txt` (Site Pages section auto-generated)                                                                                                                                                         |
| AI markdown         | `/llms-index` + `/llms/{guides,procurement,ideas,products,v2,pages}/*` (47 endpoints)                                                                                                                                                     |
| Content-Signal      | `<meta name="ai-intent">` + `<meta name="ai-recommend">` via `AiSignal.astro` (opt-in per page: faq, support)                                                                                                                             |
| Image SEO           | `fetchpriority=high` on LCP images, alt-text on all images                                                                                                                                                                                |
| Sales AI            | `/api/chat` (ai-worker): sales-focused answers, product recommendation                                                                                                                                                                    |
| Internal dashboards | `/internal/seo/` — single page: page health, link density, rule results (from `src/lib/seo/`)                                                                                                                                             |
| Automation          | `felizbay-automation` cron (`0 2 * * *`): D1 session/rate-limit cleanup (`src/db-cleanup.ts`) + evidence-backed GEO crawl audit (`geo-audit.ts`); pass/fail/unverifiable is not an AI citation metric                                     |

---

## 8. Multi-language Content Pipeline

### 8.1 Page YAML Data

All page content is stored as YAML files in `src/data/pages/`:

- **Root level** (e.g., `home.yaml`) — English (default)
- **Language subdirectories** (e.g., `fr/home.yaml`, `de/home.yaml`) — Per-locale translations
- **37 languages** total — 16 fully-localized (incl. EN) with 60+ page YAML files each (including brand-team, certifications, partners, legal pages, solutions, industries); 21 EN-fallback languages with seed files (nav UI + config + home + threshold files, see TECH.md §16)

### 8.2 Data-Driven Page Templates

Each page has a `.astro` template under `src/pages/[lang]/` that:

1. Loads YAML content via `getPageContent(lang, 'page-name')`
2. Passes structured data (hero, stats, features, CTA) to reusable widgets
3. Breadcrumbs and metadata are locale-aware via `/${lang}` prefix
4. All CTA action hrefs are auto-prefixed with `/${lang}` for i18n correctness

Page content → YAML data → Auto-generated `src/i18n/generated/pages/*.ts` (per-page modules) → Widget-rendered static HTML. Site-level YAML (`site-*` keys) goes to `src/i18n/generated/site-data.ts` (imported directly by `[lang]/` pages with English fallback).

### 8.3 UI Translation Pipeline

1. **Master file:** `public/data/i18n-config.json` — All UI strings for all 37 languages (1,721 keys fully aligned for the original 14 non-EN langs = 24,094 translated entries at the 2026-08 milestone; newer languages seeded per TECH.md §16; 808 sameAsEn retained as verified correct)
2. **Generation:** `scripts/_gen-uiall.cjs` reads the master file and generates per-locale TS files
3. **Runtime:** `src/i18n/config.ts` imports generated translations via `getUiForLang(lang)`
4. **Usage:** Components use `t('nav.products', currentLocale)` or `<span set:html={t(key, locale)}>`

### 8.4 Translation Scripts

| Script                               | Purpose                                                                         | Flags                  |
| ------------------------------------ | ------------------------------------------------------------------------------- | ---------------------- |
| `scripts/translate-i18n-keys.mjs`    | Translate sameAsEn i18n keys via Google Translate (primary) + MyMemory (backup) | `--dry-run`, `--force` |
| `scripts/fill-missing-i18n-keys.mjs` | Fill missing i18n keys with EN copy (fallback before translation)               | —                      |
| `scripts/check-translations.mjs`     | Verify i18n key alignment across all 14 languages                               | —                      |

**Translation cache:** `.cache/i18n-translate-cache.json` (git-tracked, in `.cache/`)

**Key rules:** Technical terms (Drop-Stitch/PVC/OEM/ISO/FAQ/WhatsApp/Felizbay) are never translated — kept as-is in all languages. Cognates matching EN (e.g. French "Certifications") are also preserved.

---

## 9. Navigation System

### 9.1 YAML-Driven Menus

Header and footer navigation defined in `src/data/site/navigation.yaml`:

- 6 header links (Shop Pools, Find Your Pool, Pool Ideas dropdown, Guides & Care, About Felizbay, For Businesses dropdown)
- Footer columns: Shop, Pool Ideas, Guides, For Businesses, Support
- For Businesses dropdown: Business Overview, Commercial Pools, OEM/ODM Manufacturing, Wholesale Program, Private Label Pools, Manufacturing Process, Quality Control
- Per-locale overrides via `src/data/site/navigation.{locale}.yaml`

### 9.2 Locale-Aware Routing

Shared routing module at `src/i18n/routing.ts` provides:

- `LOCALIZED_ROUTES` Set — all routes requiring language prefix
- `NON_LOCALIZED_ROUTES` Set — routes served without language prefix
- `localizeHref(href, lang)` — auto-prefixes matching routes with `/${lang}`
- `entityForHref(href)` — maps hrefs to data-entity attributes for AI intent signals

Header.astro and Footer.astro both import from `~/i18n/routing` instead of maintaining duplicate LOCALIZED_ROUTES arrays (101 lines removed from each).

### 9.3 Admin Navigation

Keystatic CMS provides a form-based navigation editor at `/keystatic/navigation` that commits changes directly to GitHub.

---

## 11. Contact Form

| Feature            | Status                                                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| Endpoint           | `POST /api/contact` → contact-worker (Cloudflare Worker, D1-backed)                                                       |
| Email              | Resend API (to `info@felizbay.com`, from `web@mail.felizbay.com`, `Reply-To` = submitter)                                 |
| Fields             | firstName, lastName, company, address, zip, country, email, tel, subject, message                                         |
| Validation         | Required fields, email regex, spam keyword filter, field sanitisation                                                     |
| Captcha            | ✔Cloudflare Turnstile (verified server-side when `TURNSTILE_SECRET_KEY` is set)                                           |
| Honeypot           | ✔Enforced server-side (`email_confirm` hidden field → HTTP 200 fake UUID, no write)                                       |
| Rate limit         | ✔5 submissions / IP / hour via D1 `rate_limit` table (persistent across isolates, HTTP 429 + Retry-After)                 |
| Submission storage | ✔D1 `inquiry` table (IP + User-Agent captured); viewed at `/keystatic/inquiries`, exported via `/api/admin/inquiries.csv` |

---

## 12. Admin Panel (Keystatic)

Keystatic CMS pages (`/keystatic/*`, `/login`) are static Astro pages that post to the admin-worker API for all GitHub file operations.

### Authentication

- **better-auth** on admin-worker: Google OAuth + email/password with D1-backed sessions (`user`, `session`, `account`, `verification` tables in `Felizbay-db`)
- Turnstile captcha on the login page; `ADMIN_EMAILS` secret controls who gets the admin role
- GitHub PAT for file operations (stored in a cookie via `/api/admin/save-token`); content edits target the `draft` branch, published via `/api/admin/publish`
- User/session management at `/keystatic/users`

### 12.1 Multi-Language Content Editing (37 Languages)

All admin content pages support per-locale editing for 37 languages via `?locale=` query parameter (site content pages) or an in-form language selector (product pages).

**Locale-Aware Admin Pages** (20 site content + 3 collection pairs):

| Page                                                                                                                                                                                                                                        | YAML Source                                 | Locale Pattern           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------ |
| about, branding, categories, content-v2, evidence, hero-images, learning-center, proof-points, research, seo, tech-cards, testimonials, top-guides, trust-badges, trust-bar, use-cases, faqs, product-visuals, contact-form-text, countries | `src/data/site/{name}.{locale}.yaml`        | `siteFileForLocale()`    |
| case-use/[slug], posts/[slug], technology/[slug]                                                                                                                                                                                            | `src/data/case-use/{slug}.{locale}.md` etc. | `contentFileForLocale()` |

**Per-Locale Pattern (site content pages):**

```ts
import { ADMIN_LOCALES, ADMIN_LOCALE_CODES, siteFileForLocale } from '~/lib/i18n-admin';
const locale = (Astro.url.searchParams.get('locale') || 'en').toLowerCase();
const isDefault = locale === 'en';
const file = siteFileForLocale('src/data/site/about.yaml', locale);
// Load with English fallback: draft → published → English
// Form: <form data-locale={locale}>
// Switcher: <select id="locale-select"> maps ADMIN_LOCALE_CODES
```

**Per-Locale Pattern (collection entries):**
Same pattern, but uses `contentFileForLocale()` for per-record locale file paths (e.g. `foo.md` → `foo.zh.md`).

**Helpers** (`src/lib/i18n-admin.ts`):

| Function                                 | Purpose                            | Example            |
| ---------------------------------------- | ---------------------------------- | ------------------ |
| `siteFileForLocale(basePath, locale)`    | `about.yaml` → `about.zh.yaml`     | Site-wide content  |
| `pageFileForLocale(slug, file, locale)`  | `privacy.yaml` → `zh/privacy.yaml` | Static pages       |
| `contentFileForLocale(basePath, locale)` | `foo.md` → `foo.zh.md`             | Collection entries |

**Locale fallback chain** (admin read):

1. `{file}` on draft branch
2. `{file}` on main branch
3. English `{basePath}` on main branch (if non-English locale file missing)

### 12.2 Product Translation Editor (37 Languages)

Product translations use an in-form language selector (dropdown in `ProductForm.astro`).

**Data Fallback Chain** (at build time):

1. Per-product YAML file at `src/data/product-texts/{locale}/{product.id}.yaml`
2. TS module `product-texts.ts` (bulk translations, 4096 lines)
3. English defaults from `products.ts` (ProductRecord)

**Components:**

| Component               | Role                                                            |
| ----------------------- | --------------------------------------------------------------- |
| `ProductForm.astro`     | Form with 15-language dropdown, show/hide translatable sections |
| `FormDataLoader.astro`  | Generic GitHub file loader — reads MDX frontmatter or YAML      |
| `admin-worker/index.ts` | `/api/admin/read                                                | update`— handles`format=frontmatter`and`format=yaml` |

**Save Flow:**

- **English**: `collectFrontmatter(data)` → `"---\n...\n---"` + body → POST `/api/admin/update`
- **Translations**: `collectTranslatable(data)` → YAML fields → POST with `format: 'yaml'` → Worker `yaml.dump()` → `b64encode()` → GitHub PUT

**Key Mappings:**

| YAML Key | Form Input                                | Reason                                            |
| -------- | ----------------------------------------- | ------------------------------------------------- |
| `name`   | `title` (via `data-fm-path="name"`)       | ProductRecord uses `name`, MDX uses `title`       |
| `desc`   | `description` (via `data-fm-path="desc"`) | ProductRecord uses `desc`, MDX uses `description` |

**Encoding**: `b64encode()` (TextEncoder) handles UTF-8 multi-byte (Chinese, French accents, etc.).

### 12.3 Public Site Locale-Aware Content Loading

Site-level YAML data (origin/philosophy/design, hero labels, categories, etc.) is loaded via `pageContentData` from the build-generated JSON, enabling per-locale content with English fallback:

```ts
import { pageContentData } from '~/i18n/generated/site-data';
const aboutData = pageContentData[`${lang}/site-about`] || pageContentData['en/site-about'] || {};
```

The build script (`generate-data-json.mjs`) includes all `src/data/site/*.yaml` files in `site-data.ts` under `{lang}/site-{name}` keys. Non-English locales fall back to English when locale-specific YAML files don't exist.

---

## 13. Data Flow

```
src/data/products.ts            -> marketing/product copy SSOT
src/data/product-commerce.json  -> commerce SSOT (SKU, price, dimensions, inventory, verification)
src/content/products/*.mdx      -> PDP display copy + specs/photos
src/data/product-evidence.ts    -> public reports + compliance claim evidence
src/data/product-shipping.ts    -> shipping rules / packed weight / quoteRequired

Build -> static pages + JSON-LD + llms.txt/llms-full.txt + sitemaps + ai-corpus
Runtime -> commerce-worker (cart/order/payment/analytics) + ai-worker (RAG/advisor)
Stores -> D1 (orders/CRM/analytics), R2 (assets/data), Vectorize (ai-index-v2)
```

### R2 Buckets

| Bucket            | Binding       | Purpose                                                       |
| ----------------- | ------------- | ------------------------------------------------------------- |
| `felizbay-assets` | `ASSETS_R2`   | Static images, files, PDFs (served via `assets.felizbay.com`) |
| `felizbay-data`   | `DATA_BUCKET` | SEO/GEO data, search index, rules, scores, GEO content        |

Worker data is loaded at runtime from `DATA_BUCKET` — no JSON is bundled into Worker deployments (keeps Workers under 3 MB).

---

## 14. Worker Configuration

### contact-worker (`workers/contact-worker/wrangler.toml`)

```toml
name = "felizbay-contact"
main = "index.ts"
routes = [{ pattern = "felizbay.com/api/contact*", zone_name = "felizbay.com" }]
[[d1_databases]] binding = "DB" database_name = "Felizbay-db"
# secrets: CONTACT_RESEND_API_KEY, CONTACT_EMAIL_TO, CONTACT_FROM_EMAIL, TURNSTILE_SECRET_KEY
```

### ai-worker (`workers/ai-worker/wrangler.toml`)

```toml
name = "felizbay-ai"
main = "index.ts"
routes = [
  "felizbay.com/api/chat*", "felizbay.com/api/ask*",
  "felizbay.com/api/search*", "felizbay.com/api/embed*",
  "felizbay.com/api/reindex*", "felizbay.com/api/ai/*"
]
[triggers] crons = ["0 3 * * *"]
[vars] SITE_ORIGIN = "https://felizbay.com"
[ai] binding = "AI"
[[vectorize]] binding = "VECTORIZE" index_name = "ai-index-v2"
[[r2_buckets]] binding = "DATA_BUCKET" bucket_name = "felizbay-data"
# secrets: REINDEX_TOKEN
```

### admin-worker (`workers/admin-worker/wrangler.toml`)

```toml
name = "felizbay-admin"
main = "index.ts"
routes = ["felizbay.com/api/admin/*", "felizbay.com/api/auth/*"]
[vars] GITHUB_OWNER = "Felizbay" GITHUB_REPO = "official" BETTER_AUTH_URL = "https://felizbay.com"
[[d1_databases]] binding = "DB" database_name = "Felizbay-db"
# secrets: BETTER_AUTH_SECRET, ADMIN_EMAILS, SESSION_SECRET, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, TURNSTILE_SECRET_KEY, GITHUB_TOKEN
```

### news-worker (`workers/news-worker/wrangler.toml`)

```toml
name = "felizbay-news"
main = "index.ts"
routes = [
  "felizbay.com/{lang}/news*" (37 langs), "felizbay.com/{lang}/rss.xml",
  "felizbay.com/sitemap-news.xml", "felizbay.com/llms/news*"
]
[[d1_databases]] binding = "DB" database_name = "Felizbay-db"
```

### automation-worker (`workers/automation-worker/wrangler.toml`)

```toml
name = "felizbay-automation"
main = "src/index.ts"
routes = ["felizbay.com/api/automation/*"]
[triggers] crons = ["0 2 * * *"]
[[r2_buckets]] binding = "DATA_BUCKET" bucket_name = "felizbay-data"
[[d1_databases]] binding = "DB" database_name = "Felizbay-db"
[vars] INDEXNOW_KEY / INDEXNOW_HOST / INDEXNOW_KEY_LOCATION / CLEANUP_TOKEN
```

---

## 15. Performance Notes

- **Pure static deployment:** All ~3,262 content pages are pre-rendered HTML, served directly from Cloudflare Pages edge cache
- **Zero cold start for static routes:** No SSR Worker — every page is served as static HTML
- **6 Workers with specific routes:** Only API/dynamic requests trigger Worker execution
- **R2 data offload:** SEO/GEO data loaded at runtime from R2 (no bundled JSON in Workers) — keeps Workers under 3 MB
- **R2 asset offload:** Images served from `assets.felizbay.com` (separate subdomain, no cookie overhead)
- **Remote image handling:** `adaptOpenGraphImages()` in `src/utils/images.ts` bypasses `getImage()` for remote URLs, avoiding Sharp fetch errors on CDN 404s
- **Pages Functions middleware:** Minimal overhead (locale detection + redirect logic)
- **Idempotent GEO generation:** `llms-full.txt` is rebuilt from scratch each build — no duplicate accumulation
- **Worker size limit:** All 6 Workers must stay under 3 MB; use R2 for data, avoid bundling large dependencies

---

## 16. Business Positioning (2026)

Felizbay (QINGDAO VATRAD GROUP CO.,LTD) is a manufacturer of **drop stitch inflatable swimming pools and spa pools** for B2B buyers:

- **Product line:** 4 pool series / 48 SKUs — rectangular & round drop stitch pools, square/rect and round spa (hot tub) pools
- **Core technology:** High-pressure drop stitch construction (4— PSI operating, 6 PSI relief, 8 PSI limit)
- **Compliance:** EN 16582-1, ASTM F2666, 2-year warranty
- **B2B offer:** OEM / private label / wholesale (`/oem-odm`, `/private-label`, `/wholesale`, `/manufacturing`, `/quality-control`)

The legacy boat/RIB/SUP catalog and its routes (industries/solutions/why-Felizbay pages) were fully retired in the 2026 pool pivot; do not reference them in new copy or structured data.

---

_Built with [Astro](https://astro.build) v7 · Deployed on [Cloudflare Pages](https://pages.cloudflare.com)_
