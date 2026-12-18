# AstroWind Agent Instructions

## Project Overview

AstroWind is a free, open-source website template built with **Astro v7** and **Tailwind CSS v4**, running on **Vite 8 / Rolldown** (Rust compiler). It generates a fully static site optimized for performance, SEO, and accessibility. The site is **Felizbay** — a 37-language water-sports equipment platform (~645 pages), deployed to **Cloudflare Pages + 5 Workers**.

**Stack:** Astro 7.4 | Tailwind CSS 4.3 (`@tailwindcss/vite`) | TypeScript 6.0 | MDX | Sharp | Vite 8

## Quick Start for AI Agents (read order)

Fastest way to understand the whole system: `README.md` §0 (Quick Start + file map) → `README.md` §1–9 → `TECH.md` (Chinese deep-dive) → `astro.config.ts` (routes/redirects) → `src/config.yaml` (site config). A full "where does each architecture piece live" table is in `README.md` §0 — consult it before touching unfamiliar subsystems.

## Quick Reference

| Command           | Purpose                             |
| ----------------- | ----------------------------------- |
| `npm run dev`     | Start dev server at localhost:4321  |
| `npm run build`   | Production build to `./dist/`       |
| `npm run preview` | Preview production build locally    |
| `npm run check`   | Run astro check + ESLint + Prettier |
| `npm run fix`     | Auto-fix ESLint + Prettier issues   |

**Node.js requirement:** >= 22.12.0 (local dev uses Node 26)

**Astro 7 / Vite 8 notes:**

- `compressHTML: true` is set explicitly in `astro.config.ts` (Astro 7 defaults to `'jsx'`)
- Rust compiler is strict: **no top-level `return` in `.astro` frontmatter** (e.g. `[category].astro` uses `Astro.redirect(...)` without `return`) and no top-level `return` in inline `<script>` (wrap in an IIFE, see `BasicScripts.astro`)
- `output: 'static'` in `astro.config.ts` — the site is pure SSG; API/dynamic requests are handled by the 5 zone-route Workers. The legacy `scripts/patch-worker.mjs` (subdomain routing for `output: 'server'`) was removed in the 2026-11-19 repo cleanup — do not reintroduce it.
- **Lockfile discipline (CI `npm ci` is strict):** the lockfile must resolve every `package.json` range to its **latest available version** on the registry. When a dependency publishes a new patch/minor (e.g. `eslint`, `@typescript-eslint/*`), CI fails with `EUSAGE: lock file's X does not satisfy X` — fix by running `npm update` (plain `npm install` does NOT bump within-range versions), verify `npm ci --dry-run`, then commit `package-lock.json`.
- `npm install` no longer needs `--legacy-peer-deps` (peer deps resolved cleanly since astro-auto-import 0.5.2); `package.json` overrides pin `"vite": "^8"` + `"yaml": ">=2.8.3"`
- **TypeScript stays on ^6.0.x (2026-11-06 evaluation):** TS 7 (7.0.2) is the native Go port — the npm package is a wrapper over 20 platform binaries (`@typescript/typescript-*`), with a completely different API surface. Both key consumers cap below 7: `@astrojs/check` 0.9.12 peers `^5.0.0 || ^6.0.0` and `@typescript-eslint` 8.72.1 peers `>=4.8.4 <6.1.0` — `astro check` and the ESLint stack would fail under strict `npm ci`. When dependabot opens the TS 7 major PR, do not merge; re-evaluate only after `@astrojs/check` and `typescript-eslint` ship TS 7 support.
- `@astrojs/markdown-remark` `unified({...})` processor is configured in `astro.config.ts`
- **Dependency security (2026-11-14 sweep, post glob 14 + keystatic 0.6.9 + npm update round):** npm audit = 0 critical / 0 high / 0 low. 17 moderate remain (was 18 on 2026-11-05, 20 before the major bumps) — all dev-only tooling rooted in 3 advisories: esbuild ≤0.24.2 via drizzle-kit chain, minimatch 7.0.0–11.0.0 via keystatic chain, postcss-selector-parser <6.1.5 via @tailwindcss/typography chain; every audit-suggested "fix" is a semver-major **downgrade** (drizzle-kit 1.0-beta→0.18.1, keystatic→0.0.46, typography→0.5.4); do NOT run `npm audit fix` blindly. Runtime floors: `better-auth` ≥ 1.7.7 (OAuth-proxy user impersonation, GHSA-r4xp-prcw-77qf), `zod` ≥ 4.6.x (memory exhaustion on oversized collections).
- `scripts/gen-icon-svgs.cjs` loads `@iconify/utils` via dynamic `import()` — the package is ESM-only since v3 (no `lib/index.cjs`); a plain `require()` fails. It also re-renders `src/components/ui/icon-valid-names.ts` + `icon-svgs.ts` (self-generated, excluded from its own scan).
- **prettier-plugin-astro v1 (2026-11):** new `.astro` line-wrap formatting (multi-line label/input content); the repo-wide reformat (241 files, whitespace only) landed in one commit — run `npm run fix` after editing/creating `.astro` files.

## Architecture

### Directory Structure

```
src/
  assets/styles/tailwind.css   # Tailwind v4 config (themes, utilities, plugins)
  components/
    common/        # Shared: Image, Metadata, Analytics, ToggleTheme, BasicScripts
    ui/            # Primitives: Button, Headline, WidgetWrapper, ItemGrid
    widgets/       # Page sections: Hero, Features, Pricing, Header, Footer
    blog/          # Blog: SinglePost, List, Pagination, Tags
    randdcenter/   # Shared EN page components (*.en.astro) used by all langs
    CustomStyles.astro  # CSS variables for colors and fonts
  content.config.ts    # Content Collections schema (Astro v7 location)
  data/post/           # Blog posts (.md, .mdx)
  layouts/             # Layout.astro, PageLayout.astro, MarkdownLayout.astro
  pages/               # File-based routing; [lang]/ for localized pages
  utils/               # blog.ts, images.ts, permalinks.ts, frontmatter.ts, schema-graph.ts
  config.yaml          # Site configuration (loaded as virtual module)
  config/facts.json    # Entity facts for the JSON-LD @graph hub
  navigation.ts        # Navigation structure
  i18n/                # Locale config, root-only paths, generated ui-all.ts
  types.d.ts           # TypeScript type definitions
  data/site/image-dimensions.json  # Image dimension SSOT (regenerated by generate-image-dimensions.mjs)
docs/                  # technical-audit-2026-10.md (audit + inquiry test record), ai-visibility-baseline.md (AI visibility protocol)
vendor/integration/    # Custom Astro integration for config loading
workers/               # 5 Cloudflare Workers: contact, ai, admin, news, automation
migrations/            # D1 migrations 0000–0005 (init, news, rate_limit, inquiry_ip, inquiry_routing, advisor_event), applied by CI
scripts/               # Build pipeline + gates (see Build Pipeline below)
```

### Build Pipeline

`npm run build` runs (see `package.json`): `geo-build.mjs` → `generate-data-json.mjs` → `generate-geo-files.ts` → `_gen-uiall.cjs` → `_gen-pages.cjs` → `gen-icon-svgs.cjs` → `generate-image-dimensions.mjs` → `astro build` (~709 pages) → `generate-fallback-redirects.mjs` (emits `dist/_redirects` for the 22 non-worker locale `news`/`rss` 301s — see Redirects) → `mirror-root-en.mjs` (mirrors root pages to `/en/`) → `generate-sitemaps.mjs` → `generate-merchant-feed.mjs` (GMC feed, gates on MDX price×100==checkout unitAmount + image exists in public/) → `validate-dist.mjs` (dist gate; also hard-fails on non-canonical internal href/src and missing `_redirects`) → `fold-untranslated-canonical.mjs` (degraded langs fold to EN canonical) → `clean-public-assets.mjs` → `generate-ai-corpus.mjs` (AI knowledge corpus → `dist/ai-corpus/*.json` + manifest, consumed by ai-worker's `/api/reindex`).

### Deploy Extras (deploy.yml)

`fast-upload-r2.mjs` uploads public/ assets to R2 **and auto-prunes** stale objects on every deploy: R2 keys under `data/`, `images/`, `files/` prefixes with no local source are deleted. Guards: empty local prefix skipped, >200 stale objects aborts prune with warning, prune failure never fails the deploy. `www.felizbay.com/*` → apex via Cloudflare dashboard Redirect Rule (301, single-hop, path-preserving — not configurable in `_redirects`).

### Redirects

Three layers, each with a single owner (2026-11-28 §19.32 refactor):

1. **REMOVED_LOCALES prefix-strip 301** — `functions/_middleware.ts` is the ONLY owner: `zh`, `vi`, `hi`, `ja`, `ko` prefixes are stripped and 301'd to the unprefixed path (e.g. `/zh/pools/` → `/pools/`, `/ja/about` → `/about`). The old `/zh|ja|ko` meta-refresh shell pages in `astro.config.ts` `redirects` were removed — the middleware intercepts before static assets are served, so the shells were dead weight.
2. **`dist/_redirects` (Pages-native static rules)** — generated by `scripts/generate-fallback-redirects.mjs` right after `astro build`: 22 fallback locales (everything in `dist/` minus the 15 news-worker route locales, minus `en`, minus REMOVED_LOCALES) × 4 rules (`/{loc}/news`, `/{loc}/news/`, `/{loc}/rss.xml`, `/{loc}/news/*` → 301 to the root equivalent), 88 rules total. Both sides are derived (wrangler.toml + dist trees) — never hand-edit. Pages evaluates `_redirects` before Functions, so these fire even though the middleware would 404 first.
3. **Search index URLs** — `src/pages/search-index.json.ts` emits locale-neutral canonical URLs (`/about/`, `/products/xxx/`, `/news/{slug}/`); consumers (`search.astro`, `[lang]/search.astro`, `Header.astro` search dialog) prefix the page locale and filter news entries to `NEWS_LOCALES` (from `src/i18n/news-locales.ts`, derived at build from wrangler.toml — must anchor via `process.cwd()`, NOT `import.meta.url`, which breaks under prerender bundling).

Do NOT add new `Astro.redirect()` page files and do NOT add entries to `astro.config.ts` `redirects` — use the appropriate layer above.

### Path Aliases

Use `~/` to import from `src/`:

```typescript
import Image from '~/components/common/Image.astro';
import { SITE } from 'astrowind:config';
```

### Configuration System

Site config lives in `src/config.yaml` and is loaded as a Vite virtual module `astrowind:config` by the custom integration in `vendor/integration/`. Exports: `SITE`, `I18N`, `METADATA`, `APP_BLOG`, `UI`, `ANALYTICS`.

## Tailwind CSS v4

Configuration is CSS-first in `src/assets/styles/tailwind.css`:

- **Theme tokens:** `@theme { --color-primary: var(--aw-color-primary); ... }`
- **Custom utilities:** `@utility bg-page { ... }`
- **Dark mode:** Class-based via `@variant dark (&:where(.dark, .dark *))`
- **Plugins:** `@plugin "@tailwindcss/typography"`
- **Custom variant:** `@custom-variant intersect (&:not([no-intersect]))`

CSS variables for colors/fonts are defined in `src/components/CustomStyles.astro` with light/dark theme variants.

The Vite plugin `@tailwindcss/vite` is configured in `astro.config.ts` (not as an Astro integration) — `postcss.config.js` was removed; do not reintroduce the PostCSS route (Vite 8 / Rolldown cannot resolve the bare `@import "tailwindcss"` specifier through postcss-import).

### Class Merging

Components use `twMerge` from `tailwind-merge` v3 for conditional class composition.

## JSON-LD Entity Hub (P1-C)

实体身份已收敛为单一 `@graph` 枢纽，避免同名 Organization/Brand/ManufacturingBusiness 多份矛盾声明（2026-11-03 完成接线；此前 `buildGraph()` 工具已存在但从未接入任何页面）：

- **`src/utils/schema-graph.ts`** — `buildGraph(extra?)` 输出单一 `@graph`（Organization+ManufacturingBusiness 双类型 @id 枢纽 + WebSite + Brand + Person(founder)），全部字段从 `src/config/facts.json` 渲染。
- **`Layout.astro`** — 全局 Organization/Person/WebSite 三块用 `disableGlobalLd` prop 包裹（默认输出）。
- **`PageLayout.astro`** — 透传 `disableGlobalLd`。
- **首页（`src/pages/index.astro` 与 `[lang]/index.astro`）** — 传 `disableGlobalLd`，经 `JsonLd` 的 `graph` prop 输出 `buildGraph(homeExtras)`（FAQPage/ItemList 页面级节点作 extra 传入；首页无 BreadcrumbList——`schema-graph.ts` 约定面包屑仅用于非首页）。
- **`JsonLd.astro`** — `graph` prop 渲染完整 @graph 载荷，绕过 type 分支（守卫 `graph || keys > 2`）。
- 禁止新页面内联 Organization/Brand/WebSite/Person 实体声明；实体身份一律走 `buildGraph()`（仅首页）或 Layout 全局块（其余页面）。prod-smoke 断言首页含 `"@graph"` 与 `ManufacturingBusiness`（EN + `/de/` 抽样）。

## Content Collections

Defined in `src/content.config.ts` using the Astro v7 Content Layer API with `glob()` loader. Posts are in `src/data/post/` as `.md` or `.mdx` files.

Post frontmatter: `title` (required), `publishDate`, `updateDate`, `draft`, `excerpt`, `image`, `category`, `tags`, `author`, `metadata`.

## Component Patterns

- Props extend interfaces from `~/types`
- Use `class:list` for conditional classes
- Use `twMerge()` when accepting className overrides
- Use named slots for layout composition
- Widget components accept standardized props (see `~/types`)

## Image Handling

`src/components/common/Image.astro` supports:

- Local images via `astro:assets` (optimized by Sharp)
- Remote images via Unpic CDN
- Allowed domains (for providers Unpic can't detect, processed by Sharp): `cdn.pixabay.com`

Hero images use `loading="eager"` and `fetchpriority="high"`.

**Image rules (2026-10, P6 WebP migration):**

- Product images in `public/images/pools/` are WebP (1600px, q82) — 2026-10 P6 migration moved 15 legacy PNG/JPG files (18.5MB → 0.85MB, -97%); new product images must be WebP
- `scripts/generate-image-dimensions.mjs` rebuilds `src/data/site/image-dimensions.json` (SSOT, count tracks `public/images/` tree) on every build; `vendor/integration/img-dimensions.ts` injects width/height at build time (CLS fix). After adding/renaming/deleting images, run a build and commit the regenerated registry
- Stale R2 objects left by image replacement are auto-pruned on the next deploy (see Deploy Extras)

## Link Refactor (URL / name rename across the site)

When the admin renames a navigation item (e.g. `Blog` → `News`, `/blog` → `/news`), other YAML/MD/MDX files in `src/data/` can still reference the old URL or name. Two admin tools handle this:

- **`/keystatic/link-refactor`** — paste `oldUrl` + `newUrl` (and optionally `oldName` + `newName`), scan the entire `src/data/` tree (excluding `contact/*.enc.json`), preview every match with a colour-coded diff, then commit per-file. URL matching uses `(?<![A-Za-z0-9_-])URL(?![A-Za-z0-9_-])` so `/blog` does not match `/blog-post`. Name matching is whole-word. Code blocks (`...`) are skipped.
  - Library: `src/lib/link-refactor.ts`
  - Endpoints: `POST /api/admin/refactor/scan`, `POST /api/admin/refactor/apply`
  - URL prefill: `?oldUrl=…&newUrl=…&oldName=…&newName=…` (so other admin pages can deep-link with changes).
- **`/keystatic/validate-links`** — read-only sweep that extracts every `href` / `url` / `linkUrl` / Markdown link / HTML anchor from data files, builds a known-URL set from `src/config.yaml` + `src/data/post/*` + `src/data/product/*` + static pages, and reports any internal URL that doesn't resolve.

**Sitemap is auto-generated by `@astrojs/sitemap`** from the actual routes — renaming `Blog` to `News` only needs the routes to change; no manual sitemap edit is required. (The search index at `src/pages/search-index.json.ts` is also regenerated on every build from the live collections. `/rss.xml` is served by the `news-worker` from D1 — there is no `src/pages/rss.xml.ts`.)

The navigation editor (`src/pages/keystatic/navigation.astro`) shows a static warning that points at `/keystatic/link-refactor` whenever a nav URL/name is changed. After a successful save, the page also **auto-detects** which text/href pairs were modified and shows a floating banner at the bottom of the page. Each detected change has a one-click "重命名 URL →" / "重命名 文字 →" button that opens the refactor tool with the change pre-filled via `?oldUrl=&newUrl=` or `?oldName=&newName=` query params. The banner also has a "重新加载" button (to refresh the new SHA into the form) and a "收起" button (to dismiss).

## Contact Form (D1 storage + Turnstile + email)

`POST /api/contact` is a **Cloudflare Worker** (`workers/contact-worker/`, SSR route) that:

1. Sanitises + validates the fields (First/Last Name, Company, Address, Zip, Country, E-mail, TEL, Subject, Message) plus SPAM_KEYWORDS filtering.
2. Rejects honeypot submissions (`email_confirm` hidden field): returns HTTP 200 with a fake UUID but writes nothing. **Client-side guard (2026-10):** the page JS in `Contact.astro` deletes `email_confirm` from the fetch payload and clears the DOM input before submit — browsers/password managers autofill the off-screen field despite `autocomplete="off"`, which silently dropped real inquiries (incident post-mortem in `docs/technical-audit-2026-10.md` §2.1). The server honeypot only catches raw-HTTP bots now.
3. Verifies the **Cloudflare Turnstile** token (`workers/contact-worker/index.ts` `verifyTurnstile`) when `TURNSTILE_SECRET_KEY` is configured.
4. Enforces **5 submissions per IP per hour** via the global D1 `rate_limit` table (`migrations/0002_rate_limit.sql`) — persistent across worker isolates, not per-isolate memory. Returns HTTP 429 + `Retry-After`.
5. Inserts the record into D1 `inquiry` (`Felizbay-db`) — no GitHub writes, no deploy churn.
6. Sends the notification email via **Resend** with `Reply-To` set to the submitter.

Admin reads submissions at `/keystatic/contact-submissions` — the page fetches `/api/admin/inquiries` (admin-worker, D1-backed, cookie-authenticated) and shows the latest 50; full data is exportable via `/api/admin/inquiries.csv`.

**Daily D1 maintenance:** `felizbay-automation` (cron `0 2 * * *`) runs `src/db-cleanup.ts` — purges expired `session`/`verification` rows (better-auth) and `rate_limit` rows older than 30 days. Manual trigger: `GET /api/automation/cleanup-db?token=<CLEANUP_TOKEN>` (token check only when `CLEANUP_TOKEN` var is set).

**Turnstile wiring:** the widget renders when `PUBLIC_TURNSTILE_SITE_KEY` is set (injected by CI into both `deploy.yml` and `ci.yml` builds); the secret is synced to the contact + admin workers via `wrangler secret bulk` in `deploy.yml`.

**Security note:** the Resend key is a Worker secret (`CONTACT_RESEND_API_KEY`) synced from the GitHub secret `RESEND_API_KEY` via `wrangler secret bulk` in `deploy.yml` — no key lives in the repo (verified 2026-10-21). Rotate the GitHub secret to rotate the key.

## Analytics (Cloudflare Web Analytics)

Chosen 2026-10 over GA4: no cookies → no 37-language consent banner (GDPR), single deferred beacon, zero CWV impact. `src/components/common/CloudflareAnalytics.astro` (included in `Layout.astro`) renders the `static.cloudflareinsights.com/beacon.min.js` beacon only when `PUBLIC_CF_ANALYTICS_TOKEN` is set — injected by CI (`deploy.yml`/`ci.yml`/`seo-gate.yml`) from the GitHub secret `CF_ANALYTICS_TOKEN` (the beacon token from the Cloudflare dashboard, safe to embed). The secret was added 2026-11 and the beacon is live in production; `scripts/prod-smoke.mjs` asserts the `cloudflareinsights` marker on the home page, so a removed/renamed secret fails the release gate instead of silently dropping analytics.

## AI Content Manifests (hand-maintained llms.txt trap)

`public/llms.txt` is **hand-maintained** — no generator updates it (`generate-geo-files.ts` only writes a default if the file is missing). Everything else (llms-full.txt, llms-index, ai-corpus, sitemaps) regenerates automatically from the data SSOT. **When adding any new guide, tool page, or content section, you must manually update `public/llms.txt`**: add the entry under the right section AND update the hand-written counts in the "Markdown Endpoint Index" line. This was left stale twice (2026-10-31 audit §2.4; 2026-11-03 — new guide/calculator/compare missing), so `scripts/prod-smoke.mjs` now asserts that production llms.txt lists every slug from `src/data/guides.ts` + `src/data/procurement-guides.ts` and that the counts match — a stale manifest fails the release gate.

## Generated i18n Data (build-time, NOT in public/)

`scripts/generate-data-json.mjs` emits build-time modules into `src/i18n/generated/` (gitignored):

- `page-content.json` — **full** 37-language page + site YAML payload (~6.8 MiB after excluding `content-v2*`)
- `site-data.ts` — only `{lang}/site-{name}` keys (~2.2 MiB); imported by `[lang]/index`, `[lang]/[category]`, `about`, `contact`, `evidence/*`, `research/index`, `use-cases/index`
- `pages/{name}.ts` — one module per page (~110 files); consumed via `setPageContentData(__pageData)` + `getPageContent(lang, page)` in `src/i18n/page-content.ts`
- `i18n-config.json` / `ui-all.ts` / `ui/{lang}.ts` — UI strings (the only file that also ships in `public/data/` is the 1.9 MiB `i18n-config.json`)

**Rules:** `content-v2*` site keys are **excluded** (loaded directly by `src/data/content-v2.ts` from YAML). Never emit large JSON into `public/` — Cloudflare Pages rejects files ≥ 25 MiB (`data/page-content.json` hit this at 27 MiB; it now lives only in `src/i18n/generated/`).

### i18n Translation Scripts & Milestone (2026-08)

**Status:** 14 languages × 1,721 keys fully aligned (0 missing/extra). 3,807 sameAsEn keys translated. 2,456 orphan keys cleaned. 252/252 page YAMLs translated. Remaining 808 sameAsEn = verified correct (540 technical terms + 109 cognates + 29 brand names + 124 short words).

| Script                               | Purpose                                                                  | Flags                  |
| ------------------------------------ | ------------------------------------------------------------------------ | ---------------------- |
| `scripts/translate-i18n-keys.mjs`    | Translate sameAsEn i18n keys (Google Translate primary, MyMemory backup) | `--dry-run`, `--force` |
| `scripts/fill-missing-i18n-keys.mjs` | Fill missing i18n keys with EN copy (fallback before translation)        | —                      |
| `scripts/check-translations.mjs`     | Verify i18n key alignment across all 14 languages                        | —                      |

**Do NOT translate:** Technical terms (Drop-Stitch/PVC/OEM/ISO/FAQ/WhatsApp/Felizbay) stay as-is in all languages. Cognates matching EN are also preserved.

### Product Content Translation Pipeline (2026-12)

Product PDP copy is split across five build-time dictionaries plus the card
titles/summaries in `src/lib/product-l10n.ts`. Two scripts fill them:

| Script                                 | Scope                                                                                                       | Output files                                                                                                                          |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/translate-product-mdx.mjs`    | MDX body blocks (blank-line split)                                                                          | `src/data/product-mdx.l10n.json`                                                                                                      |
| `scripts/translate-product-details.ts` | PDP assurance/fit/setup/support, product fields, spec strings, accessories, product FAQ, card title/summary | `product-page-content.l10n.json`, `product-fields.l10n.json`, `product-strings.l10n.json`, `faq.l10n.json`, `src/lib/product-l10n.ts` |

Both use Google first (works on CI runners) and MyMemory as fallback,
cache results in gitignored `.cache/*-cache.json`, and exit `2` when the
MyMemory daily quota is exhausted (re-run later; cached strings are skipped).

```bash
npx tsx scripts/translate-product-details.ts --report --product=drop-stitch-dog-pool   # coverage audit
npx tsx scripts/translate-product-details.ts --product=drop-stitch-dog-pool --lang=de  # fill one locale
npx tsx scripts/translate-product-details.ts --product=drop-stitch-dog-pool --seed-cards  # reuse MDX heading/intro for card title/summary
npx tsx scripts/translate-product-details.ts --product=drop-stitch-dog-pool --apply-pack=scripts/l10n-packs/dog-pool-de.json
```

**Hand-review packs:** `scripts/l10n-packs/<product>-<lang>.json` is
`{ lang, page:{EN:TR}, fields:{…}, strings:{…}, faq:{…} }`. `--apply-pack`
only fills missing keys (never overwrites reviewed text), so packs and MT
results can coexist. For scripts without letter case (ar/th/he/fa), the
all-caps guard must run on **restored** text — placeholders themselves are
Latin and would otherwise discard valid translations.

**Audit bar:** `--report` must show `page=0`, `fields=0`, `faq=0`,
`card=ok` for every locale; a `strings=1` leftover is expected (`4–6 PSI`
stays EN). `.github/workflows/translate-product-content.yml` runs both
scripts on a runner and commits the five outputs.

**Known parity gaps (2026-12 structural audit):** localized PDPs now render
the Product Definition section, `/about/` renders production/global-ops, and
localized `/products/` cards use `h3` — all matched to EN. The EN `sr-only`
`data-ai-block` summaries on `/products/` (catalog paragraph) and
`/products/compare/` (comparison-table definition) are now localized via
`src/data/ai-blocks.l10n.json` + `tAiBlock()`; the blocks render only where a
translation exists, so resume `node scripts/generate-ai-blocks.mjs` after the
MyMemory quota resets to fill the remaining locales (13/36 as of 2026-12).
The remaining C-gate warnings (69) are translation compression on pages whose
EN source is ≥400 words, not missing sections.

## Iron Rule — Encoding / Garbled Text

Every page modification **must** be checked for garbled text (mojibake) across **all 37 languages** (16 localized incl. EN, rest EN-fallback) before committing:

- Run `rg '\uFFFD' src/` or `Get-ChildItem -Recurse src -Include *.yaml,*.yml,*.astro,*.ts,*.json | ForEach-Object { if ((Get-Content -Raw $_.FullName) -match '\uFFFD') { $_ } }` — **zero matches allowed**
- Visually spot-check the modified page in at least one non-Latin language (ar, el, ru) and one Latin language (de, fr, es, ...) in browser
- Verify that translation YAML files (`src/data/pages/{lang}/`) are saved as **UTF-8 without BOM** (PowerShell: `-Encoding UTF8` — NOT `-Encoding utf8` which writes BOM)

## Verification Checklist

After changes, always verify:

1. `npm run build` succeeds (~645 pages)
2. `npm run check` passes (astro check + ESLint + Prettier)
3. Quality gates on `dist/`: no broken internal links (enforced by `scripts/audit-dist-links.mjs`, wired as the last step of `npm run build` since 2026-11-05 — before that the script's toml regex was case-sensitive against lowercase `felizbay.com` patterns and `npm run check:links` had never actually run; inline `<script>` bodies are skipped so the old `ar/search` JS-template false positive no longer applies), hreflang alternates 0 broken, canonical 0 broken, translation-gap scan `transGap(X): 0` (3 accepted word-form warnings), zero `noindex` leaks in sitemaps
4. Visual check in browser: homepage, blog, dark mode, mobile menu, contact form (verify captcha + submission roundtrip end-to-end)
