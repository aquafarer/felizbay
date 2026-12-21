# Felizbay 鈥?Astro 7 Multilingual Platform

Multilingual (37 languages) water sports equipment site for **Felizbay**, built on [Astro 7](https://astro.build) (Vite 8 / Rolldown, Rust compiler), pure static generation (`output: 'static'`), deployed to **Cloudflare Pages + 5 Workers**.

**Scale:** ~645 pages across 37 languages, 0 build errors
**Domains:** `felizbay.com` (production; `www.felizbay.com/*` 鈫?apex via Cloudflare Redirect Rule, 301 single-hop, path-preserving), `assets.felizbay.com` (R2 asset storage)

**2026-11 architecture snapshot** (latest changes): find-your-pool v2 (docx review response) 鈥?purpose question moved FIRST and truly splits the flow (personal 鈫?only the 3 retail SKUs via `#retail-results`, business 鈫?"Potential Product Family for Review" with "Request a Project Review" CTAs, "View This Exact Set" on retail cards, noscript fallback reveals retail) 路 unified space input "Total clear, level area available" (do-not-subtract-clearance wording, universal 50 cm walkway claim removed, 4-state dims none/partial/invalid/valid, rect 90掳 rotation, dims override space buckets but keep use filters) 路 features hard-filter multi-select (bubble/massage 鈫?"Unsupported feature" panel with the docx massage wording, heated 鈫?soak candidates only + "Compatibility review required") 路 5-state result status (unsupported / no-fit / install-review for raised decks / compatibility-review / per-card "Insufficient data" for the unpublished-dims blue/grey sets 鈥?never auto-matched with factory sizes) 路 all 14 business setups bound to real `pool-catalog.ts` model numbers (SS151508/SS211608/SS302010/SR341220/SR561250/S2005鈥揝10012/RS-series; SR341220 is 4脳3脳1.2), use question extended to 6 options (cold-plunge/fitness/pets reachable), who tags demoted to explanation-only 路 prod-smoke finder assertions replaced (markers View This Exact Set / Request a Project Review / Potential Product Family for Review / Total clear, level area available; notMarker "Request a quote"); docx 搂10 interaction table flagged for manual browser testing 路 purchasability round 鈥?hot-tub retail PDP bound to the fixed factory item RS2018 (脴 2 脳 0.8 m, 10 cm; `fixedSetSize` field in `product-page-content.ts` + `fixedSize` prop on `FitGuide.astro`: fixed sets cite specs above, blue/grey sets say dimensions are confirmed with your order) 路 blanket package-contents claims scoped to per-set lists across `products/index`, `returns-and-warranty`, `faq.ts`, `guides.ts`, `best-drop-stitch`, `product-business-data.ts`, `pool-ideas.ts` (unsourced satisfaction/ticket numbers, "heats faster", "booking magnet" removed) 路 72 home/about YAMLs synced across 36 languages (swim-pool-set scoping, stale "48 standard SKUs" home-FAQ claims purged, compare row-1 href 鈫?`/products/`) 路 `/find-your-pool/` v1 dual entry (3 static retail cards + 4 boundary cards + business planner, `data-finder` tracking) superseded by the v2 rewrite above 路 prod-smoke 57 鈫?58 checks (RS2018 binding, returns wording); blocked on admin sign-off: blue/grey 12-field spec tables, grey +$100 rationale, $499 spa package contents, RS2018 photos, model-level heater/bubble compatibility lists 路 dependency security sweep 鈥?npm audit 1 critical/16 high/2 low 鈫?**0/0/0** (better-auth 1.7.3鈫?.7.15 OAuth-proxy impersonation fix, zod 4.5.4鈫?.6.7 memory-exhaustion fix, astro 7.4.4/vite 8.3.5/astro-icon 1.2.0/sharp/wrangler/undici in-range bumps; 20 moderate remain, all dev-only tooling whose audit "fixes" are semver-major downgrades 鈥?do not apply blindly) 路 `gen-icon-svgs.cjs` switched to dynamic `import()` (@iconify/utils 鈮? is ESM-only, no `lib/index.cjs`) 路 Cloudflare Web Analytics beacon live (`CF_ANALYTICS_TOKEN` secret, smoke-gated) 路 GEO advisor events + KPI panel (D1 `advisor_event`, migration 0005) 路 PDP TCO FAQs added + `[lang]` product FAQ empty-array fix (FAQPage JSON-LD restored on 185 localized pages) 路 dependabot backlog cleared (Actions checkout/setup-node v7 + github-script v9, prettier-plugin-astro 1.1.1 鈥?241-file whitespace reformat, `LEGACY_REDIRECTS` long removed) 路 GEO third-round review shipped 鈥?per-variant FOB `Offer`s inside wholesale ProductGroup `hasVariant` (EN + `[lang]` PDPs, prices from `pool-catalog.ts` SSOT), consumer-guide 鈫?PDP deep links (`relatedProducts`), new guide `/guides/inflatable-pool-operating-costs/` (17th consumer guide), `/pool-volume-calculator/` tool page (client-side, noscript formula fallback), interactive 48-SKU factory-size filter on `/products/compare/`, hand-maintained `llms.txt` re-synced + structural drift guard in smoke (slug coverage + hand-written counts vs SSOT) 路 GEO baseline answer key + recording template delivered (`docs/ai-visibility-baseline.md` 搂7鈥撀?, 26 questions 脳 6 platforms) 路 quarterly retest vs 2026-10-21 baseline (16 checks, `docs/technical-audit-2026-10.md` 搂5) uncovered the P1-C @graph entity hub was never wired 鈥?wired same-day: home pages (`index` + `[lang]/index`) pass `disableGlobalLd` and emit a single `@graph` (Organization+ManufacturingBusiness dual @id hub + WebSite + Brand + Person + FAQPage + ItemList) through a new `JsonLd` `graph` prop; non-home pages keep the Layout global blocks 路 user manual page `/user-manual/` (2026-11-04, factory USER MANUAL folder integration) 鈥?six setup steps + mandatory safety warnings + draining/storage + leak patching, 15 WebP images in `public/images/manual/`, original factory PDF hosted at `/files/drop-stitch-pool-user-manual.pdf`; pressure-conflict resolved per admin decision: page text follows the spec-sheet SSOT (4鈥? PSI operating / 8 PSI max / 6 PSI relief valve), the printed manual's 5鈥?/15 PSI figures and gauge artwork are excluded from the page, an on-page transparency note discloses the discrepancy pending factory confirmation, and the PDF is hosted as-is; wired from the support hub, all PDP setup links (`SETUP_LINKS_BASE`), `llms.txt`, and the AI sitemap 路 `scripts/prod-smoke.mjs` now 60 release checks.

**2026-10 architecture snapshot** (previous): P6 WebP image migration 鈥?15 product images >100KB converted to WebP 1600px q82 (18.5MB 鈫?0.85MB, -97%), 215 refs 脳 97 files updated, Lighthouse product-page perf 46 鈫?67 live (LCP 15.3s 鈫?3.5s) 路 honeypot false-positive fix 鈥?`Contact.astro` page JS strips `email_confirm` from the payload before submit (browsers/password managers autofilled the field and silently dropped real inquiries; post-mortem in `docs/technical-audit-2026-10.md` 搂2.1) 路 R2 auto-prune 鈥?`fast-upload-r2.mjs` deletes stale R2 objects (`data/`, `images/`, `files/` prefixes) on every deploy, guarded (>200 stale aborts, prune failure never fails deploy) 路 technical audit record 鈥?`docs/technical-audit-2026-10.md` (48/50 audit findings, inquiry T1鈥揟5 tests, www 301 verification), AI visibility protocol 鈥?`docs/ai-visibility-baseline.md`.

**i18n translation milestone (2026-08-31):** 14 languages 脳 1,721 keys fully aligned (0 missing/extra) 路 3,807 sameAsEn keys translated via Google Translate API (primary) + MyMemory (backup) 路 2,456 orphan keys cleaned from ar/no/el/fi 路 252/252 page YAMLs translated (14 langs 脳 18 pages) 路 EN 404.explore fix propagated 路 remaining 808 sameAsEn = 540 technical terms + 109 cognates + 29 brand names + 124 short words/numbers (all verified correct). Translation scripts: `scripts/translate-i18n-keys.mjs` (`--dry-run`/`--force` flags).

---

## 0. Quick Start 鈥?How to Understand This Site (AI & Newcomer Guide)

Read in this order to grasp the whole system fastest (鈮?0 minutes):

| #   | Read this first        | What you learn                                                                                           |
| --- | ---------------------- | -------------------------------------------------------------------------------------------------------- |
| 1   | `AGENTS.md`            | Agent operating rules: build/check commands, iron rules (encoding, gates), conventions                   |
| 2   | `TECH.md`              | Full Chinese tech deep-dive: i18n system, product pages, Workers, R2, common pitfalls                    |
| 3   | `README.md` 搂1鈥?     | Architecture overview, tech stack, directory map, Workers, routing, build pipeline                       |
| 4   | `README.md` 搂7鈥?     | SEO/GEO strategy, content pipeline, navigation system                                                    |
| 5   | `astro.config.ts`      | All routes, locale-removal redirects (`/zh/`,`/ja/`,`/ko/`), compressHTML, Vite plugins (yaml, tailwind) |
| 6   | `src/config.yaml`      | Site-wide configuration (loaded as `astrowind:config` virtual module)                                    |
| 7   | `package.json` scripts | Every pipeline entry point (build, deploy, check, gates)                                                 |

**Where each piece of architecture lives (file map):**

| Topic                                | Location                                                                                                                                                                  |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Routing & redirects                  | `astro.config.ts` (routes + zh/ja/ko locale-removal redirects in the `redirects` object)                                                                                  |
| Locale detection / middleware        | `functions/_middleware.ts` (Pages Functions), `src/i18n/utils.ts`                                                                                                         |
| Languages (37) & degraded set        | `src/i18n/config.ts`, `src/i18n/root-only.ts`, `src/i18n/v2-converged.ts`                                                                                                 |
| Navigation (YAML-driven, 37 langs)   | `src/navigation.ts`, `src/config.yaml`, per-lang overrides; editor at `src/pages/keystatic/navigation.astro`                                                              |
| Site configuration                   | `src/config.yaml` (SITE/I18N/METADATA/APP_BLOG/UI/ANALYTICS) via `vendor/integration/`                                                                                    |
| Content collections                  | `src/content.config.ts` (glob loader), posts in `src/data/post/`                                                                                                          |
| Page content per language            | `src/data/pages/{lang}/` (translation YAML) 鈫?build-time `src/i18n/generated/pages/*.ts` 鈫?`src/i18n/page-content.ts` (`getPageContent`)                                |
| Site-level YAML (`site-*` keys)      | `src/data/site/*.yaml` 鈫?build-time `src/i18n/generated/site-data.ts` (2.2 MiB; `content-v2*` excluded 鈥?see `src/data/content-v2.ts`)                                  |
| Full build payload (JSON)            | `src/i18n/generated/page-content.json` (~6.8 MiB, gitignored; **never** emitted into `public/` 鈥?Pages 25 MiB limit)                                                     |
| UI translations                      | `src/i18n/generated/ui-all.ts` + `src/i18n/generated/ui/{lang}.ts` (auto-generated); runtime copy at `public/data/i18n-config.json`                                       |
| Product data (SSOT)                  | `src/data/products.ts` (63 products), translations in `product-texts.ts`                                                                                                  |
| JSON-LD entity hub (single `@graph`) | `src/utils/schema-graph.ts` + `src/config/facts.json` (global blocks in `Layout.astro`)                                                                                   |
| Shared page content components       | `src/components/randdcenter/*.en.astro` (EN fallback shared across languages)                                                                                             |
| Tailwind theme & utilities           | `src/assets/styles/tailwind.css` (@theme/@variant/@plugin), colors/fonts in `src/components/CustomStyles.astro`                                                           |
| SEO/GEO files                        | `src/pages/search-index.json.ts` (static search), `scripts/generate-sitemaps.mjs`, `scripts/geo-build.mjs`                                                                |
| Workers (6)                          | `workers/{contact,commerce,ai,admin,news,automation}-worker/` (+ `workers/shared/`); routes in each `wrangler.toml`                                                       |
| D1 migrations                        | `migrations/` (0000鈥?010: init, news, rate_limit, inquiry, advisor, commerce, payment, inventory, customer, attribution), applied by CI / `wrangler d1 migrations apply` |
| CI/CD                                | `.github/workflows/{ci,deploy,seo-gate}.yml`                                                                                                                              |
| Static quality gates                 | `scripts/validate-dist.mjs`, `scripts/fold-untranslated-canonical.mjs`, `scripts/05_ci_gate.py`                                                                           |
| Image dimension SSOT                 | `src/data/site/image-dimensions.json` (rebuilt by `scripts/generate-image-dimensions.mjs`; injected at build via `vendor/integration/img-dimensions.ts`)                  |
| R2 asset upload + auto-prune         | `scripts/fast-upload-r2.mjs` (uploads `public/` assets, prunes stale R2 objects each deploy)                                                                              |
| Technical audit & test records       | `docs/technical-audit-2026-10.md` (audit + inquiry T1鈥揟5 + post-mortems), `docs/ai-visibility-baseline.md` (AI visibility protocol)                                     |

> **For AI agents:** always run `npm run check` + `npm run build` after changes and re-verify the gates listed in `AGENTS.md` (hreflang/canonical/link/translation-gap scans, zero U+FFFD).

---

## 1. Architecture Overview

````
Request 鈫?felizbay.com/{lang}/{path}
              鈫?    鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?    鈹?Cloudflare CDN       鈹? 鈫?Brotli/gzip, HTTP/3, WAF
    鈹? www.* 鈫?apex 301    鈹? 鈫?Redirect Rule (single-hop, path-preserving)
    鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?              鈫?    鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?    鈹?Routes:              鈹?    鈹? felizbay.com/*    鈫?Pages (static HTML via Cloudflare Pages)
    鈹? /api/contact*      鈫?contact-worker
    鈹? /news*, /rss.xml   鈫?news-worker (D1-backed news + RSS)
    鈹? /api/chat*, /ask*  鈫?ai-worker
    鈹? /api/admin/*       鈫?admin-worker
    鈹? /api/auth/*        鈫?admin-worker (better-auth)
    鈹? /api/automation/*  鈫?automation-worker (cron 0 2 * * * + manual trigger)
    鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?              鈫?    鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?    鈹?Pages Functions      鈹? 鈫?_middleware.ts
    鈹? - Locale detection  鈹?    (cookie 鈫?geo-ip 鈫?Accept-Language)
    鈹? - R2 asset redirect 鈹?    (/images/* 鈫?assets.felizbay.com)
    鈹? - Security headers  鈹?    鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?              鈫?    鈹屸攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?    鈹?R2 Buckets:          鈹?    鈹? felizbay-assets   鈫?Static images/files/PDFs
    鈹? felizbay-data     鈫?SEO/GEO data, search index, rules
    鈹斺攢鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹?```

All pages are pre-rendered at build time (pure SSG, no SSR adapter). API Workers handle dynamic requests at the edge.

All locale URLs use **path-based** format: `felizbay.com/fr/products`, `felizbay.com/de/guides`.

---

## 2. Tech Stack

| Layer           | Technology                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------- |
| Framework       | Astro 7.4 (`output: 'static'`, Vite 8 / Rolldown)                                             |
| Styling         | Tailwind CSS v4 via `@tailwindcss/vite` plugin                                                |
| Icons           | tabler (via astro-icon)                                                                       |
| Fonts           | Inter Variable (fontsource)                                                                   |
| AI              | Workers AI (bge-m3 embeddings, llama-3.2-3b-instruct)                                         |
| Vector DB       | Cloudflare Vectorize (`ai-index-v2`, 1024-dim cosine)                                         |
| Admin CMS       | Keystatic (GitHub API-backed via admin-worker)                                                |
| Contact         | Resend email + Turnstile captcha (via contact-worker)                                         |
| Auth            | better-auth (Google OAuth, D1-backed sessions, Turnstile)                                     |
| Frontend Host   | Cloudflare Pages (Direct Upload)                                                              |
| Backend Workers | 6 Workers: contact, commerce, ai, admin, automation, news                                               |
| Database        | Cloudflare D1 (`Felizbay-db`: inquiries, news, rate_limit, advisor_event, auth)               |
| Asset Storage   | Cloudflare R2 (assets + data buckets)                                                         |
| CI/CD           | GitHub Actions (ci.yml PR gate + deploy.yml on main + ai-index.yml post-deploy index rebuild) |
| SEO/GEO         | llms.txt (37 langs), llms-full.txt, entity.json, JSON-LD, sitemap                             |
| Compression     | Cloudflare edge (Brotli/gzip)                                                                 |
| MDX             | @astrojs/mdx                                                                                  |

---

## 3. Directory Structure

````

/
鈹溾攢鈹€ src/
鈹? 鈹溾攢鈹€ pages/
鈹? 鈹? 鈹溾攢鈹€ [lang]/ # Localized pages (fixed set, all 36 locales)
鈹? 鈹? 鈹? 鈹溾攢鈹€ index.astro # Homepage (SSG)
鈹? 鈹? 鈹? 鈹溾攢鈹€ about.astro # About page
鈹? 鈹? 鈹? 鈹溾攢鈹€ contact.astro # Contact
鈹? 鈹? 鈹? 鈹溾攢鈹€ faq.astro # FAQ
鈹? 鈹? 鈹? 鈹溾攢鈹€ search.astro # Client-side search
鈹? 鈹? 鈹? 鈹溾攢鈹€ privacy.astro # Privacy policy (legal)
鈹? 鈹? 鈹? 鈹溾攢鈹€ terms.astro # Terms and conditions (legal)
鈹? 鈹? 鈹? 鈹溾攢鈹€ disclaimer.astro # Medical disclaimer (legal)
鈹? 鈹? 鈹? 鈹斺攢鈹€ products/ # Localized product pages
鈹? 鈹? 鈹溾攢鈹€ guides/ # 17 consumer + 6 B2B guide articles (EN)
鈹? 鈹? 鈹溾攢鈹€ pool-ideas/ # 15 scenario pages + hub (EN)
鈹? 鈹? 鈹溾攢鈹€ products/ # Product catalog: index, [slug], specs, compare
鈹? 鈹? 鈹溾攢鈹€ llms/ # AI-readable markdown endpoints
鈹? 鈹? 鈹? 鈹溾攢鈹€ guides/[slug].ts # 17 consumer guide markdown docs
鈹? 鈹? 鈹? 鈹溾攢鈹€ procurement/[slug].ts # 6 B2B guide markdown docs
鈹? 鈹? 鈹? 鈹溾攢鈹€ ideas/[slug].ts # 15 pool-idea scenario markdown docs
鈹? 鈹? 鈹? 鈹溾攢鈹€ products/[slug].ts # Product markdown
鈹? 鈹? 鈹? 鈹溾攢鈹€ pages/[slug].ts # Standalone page markdown
鈹? 鈹? 鈹? 鈹斺攢鈹€ v2/[slug].ts # V2 knowledge markdown
鈹? 鈹? 鈹溾攢鈹€ llms-index.ts # Combined markdown endpoint index (/llms-index)
鈹? 鈹? 鈹溾攢鈹€ ai-answer-center/ # AI answer center
鈹? 鈹? 鈹溾攢鈹€ keystatic/ # Admin panel (30+ CMS editor pages, incl. link-refactor, validate-links, inquiries, users)
鈹? 鈹? 鈹溾攢鈹€ internal/ # GEO/SEO dashboards
鈹? 鈹? 鈹溾攢鈹€ find-your-pool.astro # Pool finder v2: purpose-first retail/business split, 5-state result status
鈹? 鈹? 鈹溾攢鈹€ pool-volume-calculator.astro # Pool volume calculator (client-side, noscript fallback)
鈹? 鈹? 鈹溾攢鈹€ support.astro # After-sales support hub
鈹? 鈹? 鈹溾攢鈹€ returns-and-warranty.astro # Returns & warranty policy
鈹? 鈹? 鈹溾攢鈹€ best-drop-stitch-inflatable-pools.astro # Editorial top-picks page
鈹? 鈹? 鈹溾攢鈹€ for-businesses.astro # B2B hub
鈹? 鈹? 鈹溾攢鈹€ oem-odm.astro # OEM/ODM page
鈹? 鈹? 鈹溾攢鈹€ wholesale.astro # Wholesale program
鈹? 鈹? 鈹溾攢鈹€ private-label.astro # Private label program
鈹? 鈹? 鈹溾攢鈹€ commercial-pools.astro # Commercial pool solutions
鈹? 鈹? 鈹溾攢鈹€ manufacturing.astro # Manufacturing process
鈹? 鈹? 鈹溾攢鈹€ quality-control.astro # Quality control
鈹? 鈹? 鈹溾攢鈹€ request-quotation.astro # RFQ page (B2B fields: application, country, material, uploads)
鈹? 鈹? 鈹溾攢鈹€ search.astro / search-index.json.ts # Client-side search
鈹? 鈹? 鈹溾攢鈹€ faq.astro / about.astro / contact.astro / 404.astro
鈹? 鈹? 鈹溾攢鈹€ privacy.astro / terms.astro / disclaimer.astro # Legal
鈹? 鈹? 鈹溾攢鈹€ login.astro / register.astro / admin.astro # Auth pages
鈹? 鈹? 鈹斺攢鈹€ manifest.json.ts # PWA manifest
鈹? 鈹溾攢鈹€ components/
鈹? 鈹溾攢鈹€ layouts/
鈹? 鈹溾攢鈹€ lib/
鈹? 鈹溾攢鈹€ i18n/
鈹? 鈹溾攢鈹€ data/
鈹? 鈹? 鈹溾攢鈹€ products.ts # Product data SSOT (5 retail products)
鈹? 鈹? 鈹溾攢鈹€ product-texts.ts # Translated product descriptions (8 seed langs: fr/de/es/pt/it/ru/pl/ar)
鈹? 鈹? 鈹溾攢鈹€ product-business-data.ts # Commercial product tagging (use case, bestFor, ROI)
鈹? 鈹? 鈹溾攢鈹€ product-compliance.ts # Product compliance data
鈹? 鈹? 鈹溾攢鈹€ product-page-content.ts # Product page structured content
鈹? 鈹? 鈹溾攢鈹€ pool-catalog.ts # Factory pool catalog (series + SKU items, size tables)
鈹? 鈹? 鈹溾攢鈹€ pool-ideas.ts # 15 scenario pages SSOT (PoolIdea)
鈹? 鈹? 鈹溾攢鈹€ guides.ts # 17 GuideRecord SSOT
鈹? 鈹? 鈹溾攢鈹€ procurement-guides.ts # 6 B2B guide records
鈹? 鈹? 鈹溾攢鈹€ faq.ts # FAQ entries
鈹? 鈹? 鈹溾攢鈹€ customer-cases.ts # Customer case records
鈹? 鈹? 鈹溾攢鈹€ standalone-pages.ts # Standalone page records
鈹? 鈹? 鈹溾攢鈹€ content-v2.ts # V2 content records (incl. business-guide articles)
鈹? 鈹? 鈹溾攢鈹€ knowledge-graph.ts # AI knowledge graph + business entity relationships
鈹? 鈹? 鈹溾攢鈹€ site/image-dimensions.json # Image dimension SSOT (rebuilt each build)
鈹? 鈹? 鈹溾攢鈹€ geo/ # GEO source data
鈹? 鈹? 鈹? 鈹斺攢鈹€ entity.json # Schema.org Organization entity
鈹? 鈹? 鈹斺攢鈹€ pages/ # Page YAML content (root = EN, subdir = per locale)
鈹? 鈹? 鈹? 鈹溾攢鈹€ about.yaml / contact.yaml / home.yaml / request-quotation.yaml
鈹? 鈹? 鈹? 鈹溾攢鈹€ de/ # Per-locale page content
鈹? 鈹? 鈹? 鈹溾攢鈹€ fr/
鈹? 鈹? 鈹? 鈹斺攢鈹€ ...
鈹? 鈹溾攢鈹€ content/
鈹? 鈹溾攢鈹€ middleware.ts # Astro locale middleware
鈹? 鈹斺攢鈹€ config.yaml # Site configuration
鈹溾攢鈹€ public/
鈹? 鈹溾攢鈹€ llms.txt # Curated AI knowledge manifest (hand-maintained, links all content)
鈹? 鈹溾攢鈹€ llms-full.txt # Full AI knowledge base (auto-generated Site Pages + Product Catalog)
鈹? 鈹溾攢鈹€ ai-sitemap.xml # Curated AI section sitemap (20 top sections)
鈹? 鈹溾攢鈹€ knowledge-sitemap.xml # Knowledge content sitemap (guides + pool-ideas + FAQ)
鈹? 鈹斺攢鈹€ .well-known/
鈹? 鈹斺攢鈹€ entity.json # Schema.org Organization (AI entity)
鈹溾攢鈹€ functions/
鈹? 鈹斺攢鈹€ _middleware.ts # Cloudflare Pages Functions middleware (locale + R2 redirect)
鈹溾攢鈹€ workers/
鈹? 鈹溾攢鈹€ contact-worker/ # Contact form API (D1 + Turnstile + Resend)
鈹? 鈹? 鈹溾攢鈹€ index.ts
鈹? 鈹? 鈹斺攢鈹€ wrangler.toml
鈹? 鈹溾攢鈹€ ai-worker/ # AI chat + embedding + vector search
鈹? 鈹? 鈹溾攢鈹€ index.ts
鈹? 鈹? 鈹斺攢鈹€ wrangler.toml
鈹? 鈹溾攢鈹€ admin-worker/ # better-auth + GitHub CRUD + D1 (inquiries)
鈹? 鈹? 鈹溾攢鈹€ index.ts
鈹? 鈹? 鈹斺攢鈹€ wrangler.toml
鈹? 鈹溾攢鈹€ news-worker/ # D1-backed news + RSS + news sitemap
鈹? 鈹? 鈹溾攢鈹€ index.ts
鈹? 鈹? 鈹斺攢鈹€ wrangler.toml
鈹? 鈹斺攢鈹€ automation-worker/ # Cron: D1 cleanup + IndexNow + GEO pipeline
鈹? 鈹溾攢鈹€ src/
鈹? 鈹? 鈹溾攢鈹€ index.ts
鈹? 鈹? 鈹溾攢鈹€ cron.ts
鈹? 鈹? 鈹溾攢鈹€ db-cleanup.ts
鈹? 鈹? 鈹溾攢鈹€ indexnow.ts
鈹? 鈹? 鈹溾攢鈹€ geo-generator.ts
鈹? 鈹? 鈹溾攢鈹€ gsc-fetch.ts
鈹? 鈹? 鈹溾攢鈹€ rule-engine.ts
鈹? 鈹? 鈹溾攢鈹€ task-export.ts
鈹? 鈹? 鈹斺攢鈹€ geo-score.ts
鈹? 鈹斺攢鈹€ wrangler.toml
鈹溾攢鈹€ workers/shared/ # Shared worker code (auth.ts, schema.ts, news-render.ts, client.ts, assert-admin.ts)
鈹溾攢鈹€ migrations/ # D1 migrations 0000鈥?005 (inquiry, news, rate_limit, advisor_event, better-auth tables)
鈹溾攢鈹€ docs/ # technical-audit-2026-10.md (audit + inquiry test record), ai-visibility-baseline.md (AI visibility protocol)
鈹溾攢鈹€ scripts/ # Build & utility scripts (60+ files)
鈹溾攢鈹€ .github/workflows/ci.yml # PR quality gate (check + build + worker dry-runs)
鈹溾攢鈹€ .github/workflows/deploy.yml # Main-branch deploy pipeline (Pages + R2 + D1 + Workers + purge)
鈹溾攢鈹€ .github/dependabot.yml # Weekly dependency updates (npm + GitHub Actions)
鈹溾攢鈹€ wrangler.toml # Root config (R2 binding only)
鈹斺攢鈹€ astro.config.ts # Astro build config

```

---

## 4. Workers

### 4.1 contact-worker (felizbay-contact)

- **Route:** `felizbay.com/api/contact*`
- **Methods:** `POST`
- **Bindings:** `DB` (D1 鈥?`Felizbay-db`), `DATA_BUCKET` (R2 鈥?`felizbay-data`, inquiry attachments)
- **Features:**
  - JSON + HTML form body parsing with validation (firstName, lastName, company, address, zip, country, email, tel, subject, message)
  - **Multipart file upload** (optional `file` field): max 20 MB; extension allow-list (png, jpg, jpeg, svg, webp, pdf, ai, psd, dwg, dxf, zip); magic-number content sniffing per extension; stored to R2 at `inquiry-files/{uuid}.{ext}` before the D1 insert, with the key saved in the `inquiry.logoKey` column
  - Email validation + `SPAM_KEYWORDS` filtering
  - **Honeypot** (`email_confirm` field): returns HTTP 200 with a fake UUID, writes nothing. **Client-side guard (2026-10):** `Contact.astro` page JS deletes `email_confirm` from the fetch payload and clears the DOM input before submit 鈥?browsers/password managers autofill the off-screen field despite `autocomplete="off"`, which silently dropped real inquiries (post-mortem: `docs/technical-audit-2026-10.md` 搂2.1). The server honeypot now only catches raw-HTTP bots.
  - **Cloudflare Turnstile** verification (`verifyTurnstile`) when `TURNSTILE_SECRET_KEY` is set
  - **Rate limit**: max 5 submissions per IP per hour via the D1 `rate_limit` table 鈥?returns HTTP 429 + `Retry-After`
  - Submission stored in D1 `inquiry` table; IP + User-Agent captured
  - Resend API email sending with `Reply-To` set to the submitter (attachment name included when a file was uploaded)
  - CORS headers
- **Secrets:** `CONTACT_RESEND_API_KEY`, `CONTACT_EMAIL_TO`, `CONTACT_FROM_EMAIL`, `CONTACT_FROM_NAME`, `TURNSTILE_SECRET_KEY`

### 4.2 ai-worker (felizbay-ai)

- **Routes:** `felizbay.com/api/chat*`, `/api/ask*`, `/api/search*`, `/api/embed*`, `/api/reindex*`, `/api/ai/*`
- **Bindings:** `AI` (Workers AI), `VECTORIZE` (ai-index-v2), `DATA_BUCKET` (R2 鈥?reindex state/meta/log + rate-limit counters, answer cache, daily quota)
- **Cron:** daily 03:00 UTC 鈥?R2 housekeeping (stale rate-limit windows, old cache days, quota files), then resumes any pending knowledge-index rebuild (hash-skipped when the corpus is unchanged)
- **Knowledge corpus:** generated at build time by `scripts/generate-ai-corpus.mjs` from the final `dist/` HTML (self-canonical, non-thin pages only) 鈫?`dist/ai-corpus/<locale>.json` + `dist/ai-corpus.json` manifest with per-locale hashes
- **Abuse protection:**
  - **Rate limits** (per-IP fixed windows in R2, fail-open, HTTP 429 + `Retry-After`): ask/chat 10 per 10 min, search 60 per min, embed 10 per 10 min
  - **Answer cache** (6 h TTL, R2 day-bucketed keys): first-turn AI-mode answers are cached and replayed without hitting Workers AI
  - **Daily embed budget** (`DAILY_EMBED_BUDGET` = 6000): reindex pauses with HTTP 503 + `{paused: "budget", resumeAt}` when exhausted; the daily cron and `ai-index.yml` both resume gracefully
- **Endpoints:**
  - `POST /api/chat` 鈥?Conversational chat with RAG (Vectorize + llama-3.2-3b-instruct)
  - `POST /api/ask` 鈥?Product recommendation with sources; returns `{answer, matches, sources, mode}` where `mode` is `ai` (vector RAG), `keyword` (corpus keyword fallback) or `none`
  - `POST /api/search` 鈥?Vector similarity search (top 20 results)
  - `POST /api/embed` 鈥?Text embedding via bge-m3 (1024-dim)
  - `POST /api/reindex` 鈥?Token-gated incremental rebuild (`Authorization: Bearer REINDEX_TOKEN`; 404 while the secret is unset); processes ~1200 chunks per call against the published corpus and returns `{done, remaining}` so callers can loop; deletes stale chunk IDs per locale; 503 `paused-budget` when the daily embed budget is spent
  - `GET /api/quota` 鈥?Usage status: daily counters (AI answers, reindex embeds, remaining embed budget) + configured limits
  - `GET /api/sitemap` 鈥?AI sitemap (root + 14 languages)
- **Secrets:** `REINDEX_TOKEN` (synced by deploy.yml; also used by ai-index.yml)
- **CI:** deploy.yml ensures `ai-index-v2` exists (1024-dim cosine) before deploying workers; `ai-index.yml` runs after every successful deploy 鈥?loops `POST /api/reindex` until done, then smoke-tests `/api/ask`

### 4.3 admin-worker (felizbay-admin)

- **Routes:** `felizbay.com/api/admin/*`, `/api/auth/*`
- **Bindings:** `DB` (D1 鈥?`Felizbay-db`, shared with contact/news/automation), `DATA_BUCKET` (R2 鈥?`felizbay-data`, inquiry attachments)
- **Auth:** [better-auth](https://better-auth.com) with D1-backed sessions (`drizzleAdapter`), Google OAuth + email/password, Turnstile on login, `ADMIN_EMAILS` as the admin role source of truth (`isAdminEmail`), admin plugin for user/session management
- **Endpoints:**
  - `POST /api/auth/login` 鈥?better-auth login (Google OAuth / email + password, Turnstile)
  - `GET /api/auth/logout` 鈥?Logout
  - `GET /api/auth/*` 鈥?better-auth session endpoints
  - `GET /api/admin/list` 鈥?List GitHub repo contents
  - `GET /api/admin/read` 鈥?Read file from GitHub (frontmatter/yaml formats)
  - `POST /api/admin/create` 鈥?Create file on GitHub (draft branch)
  - `POST /api/admin/update` 鈥?Update file on GitHub (draft branch, supports YAML)
  - `POST /api/admin/delete` 鈥?Delete file on GitHub
  - `POST /api/admin/publish` 鈥?Merge draft 鈫?main
  - `POST /api/admin/save-token` 鈥?Verify + save GitHub token to cookie
  - `GET /api/admin/inquiries` 鈥?Read contact submissions from D1 (latest 50)
  - `GET /api/admin/inquiries.csv` 鈥?Export all submissions as CSV (formula-injection safe: cells starting with `= + - @` are prefixed with `'`; served `Cache-Control: private, no-store`)
  - `GET /api/admin/inquiries/file?id=...` 鈥?Stream an inquiry's R2 attachment (admin-gated; `Content-Security-Policy: default-src 'none'; sandbox`, `X-Content-Type-Options: nosniff`, inline for images, `attachment` for everything else)
  - `GET /api/admin/refactor/scan`, `POST /api/admin/refactor/apply` 鈥?Link-refactor scan/apply
- **Secrets:** `BETTER_AUTH_SECRET`, `SESSION_SECRET`, `GITHUB_TOKEN`, `ADMIN_EMAILS`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TURNSTILE_SECRET_KEY`
- **Vars:** `GITHUB_OWNER`, `GITHUB_REPO`, `BETTER_AUTH_URL`

### 4.4 news-worker (felizbay-news)

- **Routes:** `/{lang}/news*`, `/{lang}/rss.xml`, `/sitemap-news.xml`, `/llms/news*` (37 languages + root)
- **Bindings:** `DB` (D1 鈥?`Felizbay-db`, `news` table)
- **Features:**
  - Serves news posts, RSS feeds, news sitemap and LLM markdown directly from D1 (no static news pages)
  - Admin composes news at `/keystatic/news` (writes to D1 via admin API)
  - Seeded on first deploy by `scripts/seed-news.mjs` (only when table is empty)

### 4.5 automation-worker (felizbay-automation)

- **Route:** `felizbay.com/api/automation/*`
- **Cron:** Daily `0 2 * * *`
- **Bindings:** `DATA_BUCKET` (R2), `DB` (D1)
- **Endpoints:**
  - `POST /api/automation/run` 鈥?Run full automation pipeline
  - `POST /api/automation/geo-generate` 鈥?Generate GEO content (FAQ, comparisons, buying guides)
  - `POST /api/automation/gsc-fetch` 鈥?Fetch Google Search Console data (mock)
  - `POST /api/automation/rules/run` 鈥?Evaluate SEO rules against `seo/rules.json` from R2
  - `GET /api/automation/tasks/export?format=json|csv|md` 鈥?Export SEO tasks
  - `GET /api/automation/geo/score` 鈥?Run GEO scoring assessment
  - `POST /api/automation/indexnow` 鈥?Ping IndexNow for URL changes
  - `GET /api/automation/cleanup-db?token=...` 鈥?Daily D1 maintenance (purge expired better-auth sessions/verifications + `rate_limit` rows > 30 days + better-auth `rateLimit` rows older than 24 h); token-checked when `CLEANUP_TOKEN` is set
- **Vars:** `INDEXNOW_KEY`, `INDEXNOW_HOST`, `INDEXNOW_KEY_LOCATION`, `CLEANUP_TOKEN`
- **Daily pipeline:** D1 cleanup 鈫?GEO pipeline (GSC fetch 鈫?Rule engine 鈫?GEO generator 鈫?Score report 鈫?R2)

### 4.6 Worker Constraints

**All Workers must be under 3 MB** (uncompressed code + static assets) per Cloudflare Workers deployment limit.

Rules to keep Workers under 3 MB:

- Do **not** bundle JSON data files into Worker code 鈥?load data from R2 at runtime
- Do **not** include large libraries; prefer edge-native APIs
- Use `wrangler.toml` `[assets]` or R2 for static assets, not inline
- Run `npx wrangler deploy --dry-outdated` to check size before deploying
- If a Worker exceeds the limit, move data to R2 or split into multiple Workers

---

## 5. Routing & Middleware

### 5.1 Locale Detection

Two layers of locale detection:

1. **Astro middleware** (`src/middleware.ts`) 鈥?Sets `context.locals.lang` for SSG pages
2. **Pages Functions** (`functions/_middleware.ts`) 鈥?Runs at edge before Pages serves static files:
   - Priority: Cookie (`x-user-locale`) 鈫?Geo-IP (`cf-ipcountry`) 鈫?Accept-Language 鈫?Default `en`
   - Redirects `/{lang}/` for detected non-English users
   - Excludes: `/api`, `/keystatic`, `/admin`, `/login`, `/internal`, file extensions

### 5.2 R2 Asset Redirect

`functions/_middleware.ts` redirects `/images/*` and `/files/*` to `https://assets.felizbay.com/{path}` (301)

### 5.3 Supported Languages (37)

37 languages total (see `src/i18n/generated/i18n-config.json`): 16 localized incl. `en` (`fr`, `de`, `es`, `pt`, `ar` RTL, `it`, `ru`, `pl`, `nl`, `sv`, `no`, `el`, `fi`, `da`, ...) + degraded languages (EN-fallback, canonical folded to EN by `fold-untranslated-canonical.mjs`). Removed locales (`zh`, `vi`, `hi`, `ja`, `ko`) 301-redirect to the prefix-stripped path.

---

## 6. Build Pipeline

### 6.1 Commands

| Command              | Purpose                                 |
| -------------------- | --------------------------------------- |
| `npm run dev`        | Astro dev server                        |
| `npm run build`      | Full production build (incl. GEO files) |
| `npm run build:geo`  | Generate GEO files only                 |
| `npm run deploy`     | Build + Pages deploy                    |
| `npm run deploy:all` | Build + Pages + 6 Workers deploy        |
| `npm run deploy:r2`  | Upload assets to R2                     |
| `npm run check`      | Astro check + eslint + prettier + i18n  |

### 6.2 Build Process

```

1.  scripts/geo-build.mjs 鈫?Build GEO content & llms.txt (37 langs)
2.  scripts/generate-data-json.mjs 鈫?Generate i18n build data into src/i18n/generated/
    (page-content.json ~6.8 MiB + site-data.ts 2.2 MiB; site keys only, content-v2* excluded;
    page-content.json is NEVER written to public/ 鈥?Pages rejects files 鈮?25 MiB)
3.  scripts/generate-geo-files.ts 鈫?Generate entity.json + auto-build llms-full.txt
    (tsx) (idempotent: 63 products 脳 all languages + all pages)
4.  scripts/_gen-uiall.cjs 鈫?Generate UI components (37 languages)
5.  scripts/_gen-pages.cjs 鈫?Generate page content TS modules from YAML
6.  scripts/gen-icon-svgs.cjs 鈫?Generate icon SVGs
7.  scripts/generate-image-dimensions.mjs 鈫?Resolve width/height for all images (image-dimensions.json, CLS fix)
8.  astro build 鈫?Static site to dist/ (~645 pages)
9.  scripts/mirror-root-en.mjs 鈫?Mirror English root pages to /en/
10. scripts/generate-sitemaps.mjs 鈫?Generate per-locale sitemaps
11. scripts/generate-merchant-feed.mjs 鈫?GMC merchant feed (gates: MDX price脳100 == checkout unitAmount + image exists in public/)
12. scripts/validate-dist.mjs 鈫?Full dist scan gate (broken links, missing images, meta)
13. scripts/fold-untranslated-canonical.mjs 鈫?Fold degraded-language canonicals to EN
14. scripts/clean-public-assets.mjs 鈫?Clean temp assets
15. scripts/generate-ai-corpus.mjs 鈫?AI knowledge corpus 鈫?dist/ai-corpus/*.json + manifest (consumed by ai-worker /api/reindex)
16. (optional) scripts/fast-upload-r2.mjs 鈫?Upload to R2 (assets + data) + auto-prune stale R2 objects

````

### 6.3 CI/CD (GitHub Actions)

**Two workflows:**

| Workflow     | Trigger        | Steps                                                                                                                                                                                                                                |
| ------------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ci.yml`     | Pull requests  | npm ci 鈫?`npm run check` 鈫?`npm run build` (with `PUBLIC_TURNSTILE_SITE_KEY`) 鈫?worker dry-run bundles (admin/contact/news/automation)                                                                                               |
| `deploy.yml` | Push to `main` | credential guard 鈫?npm ci 鈫?`npm run check` 鈫?`npm run build` 鈫?R2 upload 鈫?Pages deploy 鈫?D1 migrations + news seed 鈫?`wrangler secret bulk` (contact + admin) 鈫?`npm run deploy:workers` (5 workers in parallel) 鈫?CDN cache purge |

**First-time setup (creating Cloudflare resources, domain migration, third-party keys, GitHub secrets):** see [`SETUP.md`](./SETUP.md) 鈥?CI only deploys into pre-existing resources (Pages project, R2 buckets, D1 database, zone).

**Required Secrets:** `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_ZONE_ID`, `CF_PROD_D1_ID`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `RESEND_API_KEY`, `CONTACT_EMAIL_TO`, `CONTACT_FROM_EMAIL`, `BETTER_AUTH_SECRET`, `ADMIN_EMAILS`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`

The deploy workflow degrades gracefully: if the Cloudflare secrets are not configured, the build still runs and only the Cloudflare steps are skipped (via the `guard` step).

### 6.4 R2 Asset Upload

Images, photos, PDFs, and other static files must be uploaded to R2, **not committed to the repo**.

- **Bucket:** `felizbay-assets` (served via `assets.felizbay.com`)
- **Upload command:** `npm run deploy:r2` (runs `scripts/fast-upload-r2.mjs`)
- **Source dir:** `public/images/` and `public/files/` are uploaded to R2
- **Auto-prune (2026-10):** every upload also deletes stale R2 objects (`data/`, `images/`, `files/` prefixes) whose local source no longer exists 鈥?guards: empty local prefix skipped, >200 stale objects aborts prune with warning, prune failure never fails the deploy
- **Repo:** Only keep source assets in `public/` for build-time processing; large media files go directly to R2
- **URL pattern:** `https://assets.felizbay.com/images/Felizbay/products/{slug}.webp`

---

## 7. SEO & GEO

### 7.1 GEO Files (AI-facing)

| File               | Path                                                                   | Purpose                                                                                                         | Generation                                                                       |
| ------------------ | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `llms.txt`         | `/llms.txt`                                                            | Curated AI knowledge manifest (company, products, knowledge, guides, pool ideas, support, markdown endpoints)   | Hand-maintained at `public/llms.txt`; generator only writes a default if missing |
| `llms-full.txt`    | `/llms-full.txt`                                                       | Full AI knowledge base 鈥?hand-curated brand/OEM/certification/FAQ sections + every site page (111 URLs, 0 dead) | `## Site Pages` section rebuilt each build by `scripts/generate-geo-files.ts`    |
| Markdown endpoints | `/llms-index` + `/llms/{guides,procurement,ideas,products,v2,pages}/*` | Plain-markdown versions of all content (47 endpoints)                                                           | Prerendered APIRoutes in `src/pages/llms/` + `src/pages/llms-index.ts`           |
| `entity.json`      | `/.well-known/entity.json`                                             | Schema.org Organization entity (areaServed, contactPoint, makesOffer, sameAs, knowsAbout)                       | From `src/data/geo/entity.json`                                                  |

### 7.2 AI Search Index

- **Vectorize** 鈥?`scripts/generate-ai-corpus.mjs` emits `dist/ai-corpus/*.json` (16 locales, ~982 chunks); the "AI Index (Vectorize)" workflow embeds it, and `ai-worker` serves `/api/search` (similarity search) and `/api/chat`
- **`/search-index.json`** 鈥?static full-text index regenerated at build (`src/pages/search-index.json.ts`)
- **`/rss.xml`** 鈥?served by `news-worker` from D1 (no static file)

### 7.3 GEO Optimization

| Feature             | Implementation                                                                                                                                                                                                                            |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sitemaps            | Single entry `sitemap-index.xml` (declared in `robots.txt`) aggregating 7 shards: sitemap-entity, sitemap-products, sitemap-community, sitemap-media, sitemap-learning, ai-sitemap (20 sections), knowledge-sitemap (40 URLs) 鈥?~329 URLs |
| JSON-LD             | Single `@graph` entity hub via `buildGraph()` (`src/utils/schema-graph.ts`) + page-level FAQPage/ItemList/BreadcrumbList (see JSON-LD Entity Hub)                                                                                         |
| llms.txt            | `/llms.txt` (hand-curated) + `/llms-full.txt` (Site Pages section auto-generated)                                                                                                                                                         |
| AI markdown         | `/llms-index` + `/llms/{guides,procurement,ideas,products,v2,pages}/*` (47 endpoints)                                                                                                                                                     |
| Content-Signal      | `<meta name="ai-intent">` + `<meta name="ai-recommend">` via `AiSignal.astro` (opt-in per page: faq, support)                                                                                                                             |
| Image SEO           | `fetchpriority=high` on LCP images, alt-text on all images                                                                                                                                                                                |
| Sales AI            | `/api/chat` (ai-worker): sales-focused answers, product recommendation                                                                                                                                                                    |
| Internal dashboards | `/internal/seo/` 鈥?single page: page health, link density, rule results (from `src/lib/seo/`)                                                                                                                                             |
| Automation          | `felizbay-automation` cron (`0 2 * * *`): D1 session/rate-limit cleanup (`src/db-cleanup.ts`)                                                                                                                                             |

---

## 8. Multi-language Content Pipeline

### 8.1 Page YAML Data

All page content is stored as YAML files in `src/data/pages/`:

- **Root level** (e.g., `home.yaml`) 鈥?English (default)
- **Language subdirectories** (e.g., `fr/home.yaml`, `de/home.yaml`) 鈥?Per-locale translations
- **37 languages** total 鈥?16 fully-localized (incl. EN) with 60+ page YAML files each (including brand-team, certifications, partners, legal pages, solutions, industries); 21 EN-fallback languages with seed files (nav UI + config + home + threshold files, see TECH.md 搂16)

### 8.2 Data-Driven Page Templates

Each page has a `.astro` template under `src/pages/[lang]/` that:

1. Loads YAML content via `getPageContent(lang, 'page-name')`
2. Passes structured data (hero, stats, features, CTA) to reusable widgets
3. Breadcrumbs and metadata are locale-aware via `/${lang}` prefix
4. All CTA action hrefs are auto-prefixed with `/${lang}` for i18n correctness

Page content 鈫?YAML data 鈫?Auto-generated `src/i18n/generated/pages/*.ts` (per-page modules) 鈫?Widget-rendered static HTML. Site-level YAML (`site-*` keys) goes to `src/i18n/generated/site-data.ts` (imported directly by `[lang]/` pages with English fallback).

### 8.3 UI Translation Pipeline

1. **Master file:** `public/data/i18n-config.json` 鈥?All UI strings for all 37 languages (1,721 keys fully aligned for the original 14 non-EN langs = 24,094 translated entries at the 2026-08 milestone; newer languages seeded per TECH.md 搂16; 808 sameAsEn retained as verified correct)
2. **Generation:** `scripts/_gen-uiall.cjs` reads the master file and generates per-locale TS files
3. **Runtime:** `src/i18n/config.ts` imports generated translations via `getUiForLang(lang)`
4. **Usage:** Components use `t('nav.products', currentLocale)` or `<span set:html={t(key, locale)}>`

### 8.4 Translation Scripts

| Script                               | Purpose                                                                         | Flags                  |
| ------------------------------------ | ------------------------------------------------------------------------------- | ---------------------- |
| `scripts/translate-i18n-keys.mjs`    | Translate sameAsEn i18n keys via Google Translate (primary) + MyMemory (backup) | `--dry-run`, `--force` |
| `scripts/fill-missing-i18n-keys.mjs` | Fill missing i18n keys with EN copy (fallback before translation)               | 鈥?                     |
| `scripts/check-translations.mjs`     | Verify i18n key alignment across all 14 languages                               | 鈥?                     |

**Translation cache:** `.cache/i18n-translate-cache.json` (git-tracked, in `.cache/`)

**Key rules:** Technical terms (Drop-Stitch/PVC/OEM/ISO/FAQ/WhatsApp/Felizbay) are never translated 鈥?kept as-is in all languages. Cognates matching EN (e.g. French "Certifications") are also preserved.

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

- `LOCALIZED_ROUTES` Set 鈥?all routes requiring language prefix
- `NON_LOCALIZED_ROUTES` Set 鈥?routes served without language prefix
- `localizeHref(href, lang)` 鈥?auto-prefixes matching routes with `/${lang}`
- `entityForHref(href)` 鈥?maps hrefs to data-entity attributes for AI intent signals

Header.astro and Footer.astro both import from `~/i18n/routing` instead of maintaining duplicate LOCALIZED_ROUTES arrays (101 lines removed from each).

### 9.3 Admin Navigation

Keystatic CMS provides a form-based navigation editor at `/keystatic/navigation` that commits changes directly to GitHub.

---

## 11. Contact Form

| Feature            | Status                                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| Endpoint           | `POST /api/contact` 鈫?contact-worker (Cloudflare Worker, D1-backed)                                                         |
| Email              | Resend API (to `info@felizbay.com`, from `web@mail.felizbay.com`, `Reply-To` = submitter)                                   |
| Fields             | firstName, lastName, company, address, zip, country, email, tel, subject, message                                           |
| Validation         | Required fields, email regex, spam keyword filter, field sanitisation                                                       |
| Captcha            | 鉁?Cloudflare Turnstile (verified server-side when `TURNSTILE_SECRET_KEY` is set)                                           |
| Honeypot           | 鉁?Enforced server-side (`email_confirm` hidden field 鈫?HTTP 200 fake UUID, no write)                                       |
| Rate limit         | 鉁?5 submissions / IP / hour via D1 `rate_limit` table (persistent across isolates, HTTP 429 + Retry-After)                 |
| Submission storage | 鉁?D1 `inquiry` table (IP + User-Agent captured); viewed at `/keystatic/inquiries`, exported via `/api/admin/inquiries.csv` |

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
// Load with English fallback: draft 鈫?published 鈫?English
// Form: <form data-locale={locale}>
// Switcher: <select id="locale-select"> maps ADMIN_LOCALE_CODES
````

**Per-Locale Pattern (collection entries):**
Same pattern, but uses `contentFileForLocale()` for per-record locale file paths (e.g. `foo.md` 鈫?`foo.zh.md`).

**Helpers** (`src/lib/i18n-admin.ts`):

| Function                                 | Purpose                             | Example            |
| ---------------------------------------- | ----------------------------------- | ------------------ |
| `siteFileForLocale(basePath, locale)`    | `about.yaml` 鈫?`about.zh.yaml`     | Site-wide content  |
| `pageFileForLocale(slug, file, locale)`  | `privacy.yaml` 鈫?`zh/privacy.yaml` | Static pages       |
| `contentFileForLocale(basePath, locale)` | `foo.md` 鈫?`foo.zh.md`             | Collection entries |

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
| `FormDataLoader.astro`  | Generic GitHub file loader 鈥?reads MDX frontmatter or YAML     |
| `admin-worker/index.ts` | `/api/admin/read                                                | update`鈥?handles`format=frontmatter`and`format=yaml` |

**Save Flow:**

- **English**: `collectFrontmatter(data)` 鈫?`"---\n...\n---"` + body 鈫?POST `/api/admin/update`
- **Translations**: `collectTranslatable(data)` 鈫?YAML fields 鈫?POST with `format: 'yaml'` 鈫?Worker `yaml.dump()` 鈫?`b64encode()` 鈫?GitHub PUT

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
src/data/products.ts  鈫?SSOT (63 products)

src/data/pages/*.yaml 鈫?Page content SSOT (55+ pages 脳 37 languages)
   鈹?   鈹溾攢鈹€ YAML-driven page templates (brand, certifications, partners, solutions, etc.)
   鈹溾攢鈹€ JSON-LD structured data (Organization, Service, Article, Product, Dataset, etc.)
   鈹溾攢鈹€ Navigation menus (header + footer, locale-aware)
   鈹溾攢鈹€ llms-full.txt (auto-generated page summaries)
   鈹斺攢鈹€ Search index
       鈹?        鈹溾攢鈹€ Product detail pages (SSG, 37 languages)
       鈹溾攢鈹€ Product catalog (SSG with filters)
       鈹溾攢鈹€ AI recommendation engine (via ai-worker)
       鈹溾攢鈹€ JSON-LD structured data
        鈹溾攢鈹€ llms-full.txt (auto-generated, 63 products 脳 37 langs)
        鈹溾攢鈹€ llms.txt (auto-generated, 37 langs)
       鈹溾攢鈹€ /llms/products/{slug} markdown
       鈹斺攢鈹€ R2 data bucket (search index, SEO rules)
```

### R2 Buckets

| Bucket            | Binding       | Purpose                                                       |
| ----------------- | ------------- | ------------------------------------------------------------- |
| `felizbay-assets` | `ASSETS_R2`   | Static images, files, PDFs (served via `assets.felizbay.com`) |
| `felizbay-data`   | `DATA_BUCKET` | SEO/GEO data, search index, rules, scores, GEO content        |

Worker data is loaded at runtime from `DATA_BUCKET` 鈥?no JSON is bundled into Worker deployments (keeps Workers under 3 MB).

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

- **Pure static deployment:** All ~645 content pages are pre-rendered HTML, served directly from Cloudflare Pages edge cache
- **Zero cold start for static routes:** No SSR Worker 鈥?every page is served as static HTML
- **6 Workers with specific routes:** Only API/dynamic requests trigger Worker execution
- **R2 data offload:** SEO/GEO data loaded at runtime from R2 (no bundled JSON in Workers) 鈥?keeps Workers under 3 MB
- **R2 asset offload:** Images served from `assets.felizbay.com` (separate subdomain, no cookie overhead)
- **Remote image handling:** `adaptOpenGraphImages()` in `src/utils/images.ts` bypasses `getImage()` for remote URLs, avoiding Sharp fetch errors on CDN 404s
- **Pages Functions middleware:** Minimal overhead (locale detection + redirect logic)
- **Idempotent GEO generation:** `llms-full.txt` is rebuilt from scratch each build 鈥?no duplicate accumulation
- **Worker size limit:** All 6 Workers must stay under 3 MB; use R2 for data, avoid bundling large dependencies

---

## 16. Business Positioning (2026)

Felizbay (QINGDAO VATRAD GROUP CO.,LTD) is a manufacturer of **drop stitch inflatable swimming pools and spa pools** for B2B buyers:

- **Product line:** 4 pool series / 48 SKUs 鈥?rectangular & round drop stitch pools, square/rect and round spa (hot tub) pools
- **Core technology:** High-pressure drop stitch construction (4鈥? PSI operating, 6 PSI relief, 8 PSI limit)
- **Compliance:** EN 16582-1, ASTM F2666, 2-year warranty
- **B2B offer:** OEM / private label / wholesale (`/oem-odm`, `/private-label`, `/wholesale`, `/manufacturing`, `/quality-control`)

The legacy boat/RIB/SUP catalog and its routes (industries/solutions/why-Felizbay pages) were fully retired in the 2026 pool pivot; do not reference them in new copy or structured data.

---

_Built with [Astro](https://astro.build) v7 路 Deployed on [Cloudflare Pages](https://pages.cloudflare.com)_
