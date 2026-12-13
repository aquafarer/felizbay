#!/usr/bin/env tsx
/**
 * scripts/translate-guides-l10n.ts
 *
 * 翻译 guides 树 + /products/specs + /products/compare（§19.51）到全部非 EN 语言：
 *   1. guides 内容 —— src/data/guides.ts（27 篇 consumer：title/description/
 *      tldr/problem/solution/steps/faq）+ src/data/procurement-guides.ts
 *      （8 篇 B2B：title/seoTitle/description/tldr/sections/faq/related.label
 *      + GUIDE_CLUSTER_LABELS）→ src/data/guides-l10n.json
 *      （lang → { EN 原文 → 译文 }，消费方 src/lib/guides-l10n.ts）
 *   2. 页面外壳 —— [lang]/guides 与 [lang]/products/{specs,compare} 路由的
 *      硬编码 EN 字符串（specs/compare 外壳 + pool-catalog 数据串 + 产品
 *      specs 值 → src/data/specs-compare.l10n.json，消费方
 *      src/lib/specs-compare-l10n.ts）
 *
 * 机翻管线为 §19.50 全加固版（与 translate-support-yaml.mjs 同源）：
 *   - 三通道（Google 批量 translate_a/t → Google 单段 → MyMemory），
 *     全通道结果一律过 isFossil + tokensIntact 质量门
 *   - 令牌保护（protect/unprotect + lookaround 防双重包裹）+ dedupeTokens
 *     复制修复 + 缓存损坏条目清洗（双重包裹/令牌残缺）
 *   - 第 4 通道：长段（>400 字符）句切重译（句切不可分再逗号切）
 *   - keptFossil 回退 + applyUnitFix 单位词修复 + 大声失败报告
 *
 * slug/cluster id/publishDate/readMinutes/icon/href 等程序字段绝不翻译。
 * audience 字段不渲染（[slug] 模板无输出）故跳过。compare 内联 JS 动态
 * 字符串（过滤计数/侧边面板标签/浮动条状态）留 EN——见 TECH.md §19.51 限制。
 *
 * 用法：
 *   npx tsx scripts/translate-guides-l10n.ts --dry-run   # 统计待译段，不联网不写
 *   npx tsx scripts/translate-guides-l10n.ts             # 全部语言
 *   npx tsx scripts/translate-guides-l10n.ts --lang=de   # 单语言
 */

import fs from 'node:fs';
import path from 'node:path';
import { guides } from '../src/data/guides';
import { procurementGuides, GUIDE_CLUSTER_LABELS } from '../src/data/procurement-guides';
import {
  poolSeries,
  poolAccessories,
  POOL_PRESSURE_SPECS,
  POOL_PRODUCTION_STEPS,
  POOL_KEY_FEATURES,
  POOL_BUSINESS_ADVANTAGES,
  PRICE_BASIS_NOTE,
} from '../src/data/pool-catalog';
import { applyUnitFix } from './unit-words.mjs';
import { isFossil } from './translate-quality.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const GUIDES_L10N_FILE = path.join(ROOT, 'src/data/guides-l10n.json');
const SPECS_L10N_FILE = path.join(ROOT, 'src/data/specs-compare.l10n.json');
const CACHE_FILE = path.join(ROOT, '.cache/guides-l10n-cache.json');
const GOOGLE_URL = 'https://translate.googleapis.com/translate_a/single';
const GOOGLE_BATCH_URL = 'https://translate.googleapis.com/translate_a/t';
const MYMEMORY_URL = 'https://api.mymemory.translated.net/get';
const RATE_MS = 700;

const LANGS = [
  'fr',
  'de',
  'es',
  'pt',
  'ar',
  'it',
  'ru',
  'pl',
  'nl',
  'sv',
  'no',
  'el',
  'fi',
  'da',
  'cs',
  'th',
  'hr',
  'tl',
  'hu',
  'ro',
  'sk',
  'bg',
  'sl',
  'sr',
  'tr',
  'id',
  'he',
  'ms',
  'lt',
  'lv',
  'et',
  'kk',
  'uz',
  'uk',
  'az',
  'fa',
];

// ---------- [lang]/guides 路由的硬编码 EN 外壳字符串 ----------

const GUIDES_SHELL = [
  // index.astro
  'Guides & Care',
  'Pool Buying, Setup & Care Guides',
  'Guides for inflatable pool owners: choosing the right drop stitch pool, setup, water care, patio and deck safety, and seasonal storage — plus a dedicated section for business and wholesale buyers.',
  'Straight answers for pool owners: how to choose the right size, set it up safely, keep the water clean, and store it for winter. Business and wholesale buyers have their own section below.',
  'Pool Owner Guides',
  'Buying, setup, water care and storage — everything you need before and after your pool arrives.',
  'Read guide',
  'For Business Buyers',
  'Sourcing, quality engineering, pricing and logistics guides for wholesale, private label and OEM/ODM programs.',
  // cluster descriptions (index.astro)
  'How to evaluate manufacturers, choose between manufacturing models, and launch a brand on proven designs.',
  'The engineering and quality standards behind drop stitch pools — pressure specs, testing and inspection.',
  'Real FOB pricing, landed-cost math and container planning for wholesale pool programs.',
  'min',
  'Need answers specific to your order?',
  'Every quotation includes itemized FOB pricing, packed weights, carton dimensions and a container loading plan — prepared by our team together with our Qingdao manufacturing partner.',
  'Request a Bulk Quote',
  'Ready to choose your pool?',
  'Compare shapes, sizes and features — or let the pool finder narrow it down for your space.',
  'Shop Pools',
  'Find Your Pool',
  'Buying Guide',
  // [slug].astro
  'Guides',
  'Consumer Guides',
  'The Problem',
  'The Solution',
  'Step by Step',
  'All Pool Guides',
  'All Products',
  'FAQ',
  'Published',
  'Updated',
  'min read',
  'On this page',
  'Request a Quote',
  'TL;DR',
  'Frequently Asked Questions',
  'Sourcing drop stitch pools?',
  'Get an itemized FOB Qingdao quote — pricing on a 20-pc basis, samples from one piece, and a container loading plan included.',
  'Ready to compare specific models?',
  'Read the full buying guide — collection comparison, scenario recommendations, and a pre-purchase checklist.',
  'Best Drop Stitch Inflatable Pools — Buying Guide',
  'Recommended products',
  'View product →',
  'Related pages',
  // ExpertCitation chrome + 实体名
  'Expert Review',
  'Written by',
  'Reviewed by',
  'Felizbay Pool Team',
  'Product & Quality Team',
  'Quality & Engineering',
];

// ---------- [lang]/products/{specs,compare} 外壳 + pool-catalog 数据串 ----------

const SPECS_COMPARE_SHELL = [
  // specs.astro 外壳
  'Factory Price List',
  'Pool Specifications & FOB Price List',
  'Complete Felizbay drop-stitch pool specification and FOB Qingdao price list — round pools, rectangular/square pools, and hot tub SPA models with sizes, wall thicknesses, weights, and wholesale prices.',
  'Complete drop-stitch pool catalog — sizes, wall thicknesses, weights, and FOB Qingdao wholesale prices.',
  'Price list last updated:',
  'October 2026',
  'Round Pools',
  'Rectangular / Square',
  'Square / Rect SPA',
  'Round SPA',
  'Standard Accessories',
  'Accessories',
  'Pricing Rules',
  'Pressure & Safety',
  'Production',
  'Videos',
  'Why Import',
  'Item No.',
  'Size (m)',
  'Wall',
  'Weight',
  'FOB Qingdao',
  'Standard inclusions:',
  'Factory photo',
  'standard factory inclusions',
  'Request a bulk quote for',
  'Factory photos',
  'The standard accessory set from the Felizbay quotation sheet — repair kit, pool cover, and storage bag. Exact inclusions per series are listed with each price table above.',
  'Repair Kit',
  'Pool Cover',
  'Storage Bag',
  'Drop-stitch pool repair kit — patches and valve tools',
  'Drop-stitch pool dust cover',
  'Pool cover and storage bag set',
  'Optional Accessories',
  'Extra charge',
  'High-margin add-ons that complete turnkey pool packages — entry/exit assistance, pumping, and water circulation.',
  'Photo',
  'Accessory',
  'Specification',
  'Pricing & Ordering Rules',
  'How FOB pricing works for wholesale orders, samples and custom quotes.',
  'Standard FOB Pricing',
  'The prices on this page are FOB Qingdao, USD, based on',
  '20 pcs per item',
  'For standard wholesale orders this quantity is also the minimum order quantity per item number. Mixed containers combining several SKUs and accessories are welcome and are quoted itemized — the 20-pc basis applies per item number, not per container. Below-MOQ quantities are available as sample orders.',
  'Sample Orders',
  'Samples start from',
  '1 piece',
  'so you can verify quality in your market before committing to volume. Sample pricing is confirmed per order and typically carries a small surcharge over the 20-pc basis.',
  'Custom & OEM/ODM Quotes',
  'Custom sizes, colors, logo printing, covers and retail packaging are quoted individually after engineering review. See our',
  'OEM/ODM page',
  'for the project flow.',
  'Validity & Incoterms',
  'Prices are valid for the current production season; confirm final pricing with our sales team before ordering. FOB Qingdao is standard — CFR, CIF and DDP to major ports are available on request.',
  'Wholesale Cost Guide',
  'Container Loading Guide',
  'All Procurement Guides',
  'Pressure & Safety Specifications',
  'All Felizbay drop-stitch pools run at a recommended 4–6 PSI daily operating pressure. Air chamber side walls carry a pressure-relief valve that automatically releases above 6 PSI, and every unit passes a 24–48 hour pressure-drop leak test before packing.',
  'How much margin sits beyond these limits? The full-process',
  'destructive testing reports',
  'measured the structure to burst at 25.4 PSI — 3.18× the 8 PSI maximum working pressure — with all four PDF reports published.',
  'Production Process',
  'Every Felizbay pool goes through the same five-step factory workflow — from CNC-cut drop-stitch fabric to a 24–48 hour pressure-drop test before packing.',
  'Product Videos',
  'Watch the drop-stitch pools inflate to full rigidity and hold shape under load.',
  'Why Import Drop-Stitch Pools',
  'The commercial case for wholesale drop-stitch pool programs versus rigid acrylic/FRP pools and entry-level vinyl inflatables.',
  'Prices are based on 20 pcs per item, FOB Qingdao. For mixed containers, custom sizes, or OEM/ODM projects, request an itemized quotation.',
  'Request a Quotation',
  'Download Price List (Excel)',
  'Price list updated November 2026.',
  // compare.astro 外壳
  'Products',
  'Compare Drop Stitch Inflatable Pools',
  'Compare Felizbay retail drop stitch inflatable pools side by side — shape, wall material, pressure, setup time, and single-piece retail price. Wholesale and project pools are listed separately.',
  'Compare Felizbay drop stitch pools side by side to find the right inflatable swimming pool for your backyard. All prices in this table are single-piece online retail prices — every model listed here can be purchased directly.',
  'Specification',
  'Category',
  'Shape',
  'Color',
  'Dimensions',
  'Wall Material',
  'Recommended Pressure',
  'Wall Thickness',
  'Setup Time',
  'Water Capacity (approx.)',
  'Heater (optional)',
  'Included',
  'Retail Price',
  '≈2,500 L at full fill (Ø 2 × 0.8 m; seats displace some volume)',
  'External heater sold separately — compatibility confirmed per order',
  'Not applicable (swim pool)',
  'retail',
  '“—” = not published yet: the blue and grey sets are fixed single-size SKUs whose exact external dimensions, wall thickness and capacity are pending publication — request them before ordering. Water capacity is the approximate geometric volume at full fill; actual fill follows the marked fill line. Retail prices are single-piece online prices; FOB wholesale pricing is listed separately below.',
  'View details →',
  'Wholesale & Project Pools',
  'The collections below are produced for business buyers — soaking tubs and swimming pools for vacation rentals, glamping sites, and hospitality projects. Prices are wholesale FOB (FOB Qingdao, price basis 20 pcs per item); these models are not available as single-piece retail purchases, so they are listed separately instead of being compared against retail prices above.',
  'Factory sizes & wholesale price list →',
  'Compare Factory Sizes Interactively',
  'All series',
  'Pick',
  'Item no.',
  'Series',
  'Est. volume (L)',
  'Packed weight',
  'FOB USD/unit',
  'Side-by-Side Comparison',
  'Close ×',
  'FOB Qingdao unit prices, price basis 20 pcs per item, MOQ 20 pcs — request a quotation for exact volume pricing.',
  'Compare selected',
  'Clear',
];

// compare.astro 交互表长导语（与页面模板的模板字符串逐字一致）
const COMPARE_INTERACTIVE_INTRO = `Every catalog size in one filterable table — pick a series to compare sizes, wall thickness, estimated full-fill volume, packed weights, and wholesale FOB unit prices side by side. Tick 2–4 items and press “Compare selected” for a side-by-side panel. ${PRICE_BASIS_NOTE.split(' — ')[0]}, MOQ 20 pcs per item. Volume is the approximate geometric capacity at full fill — actual fill follows the marked fill line, and “—” marks figures pending publication.`;

// 产品 specs 值（compare 对比表 getter 输出，SSOT：src/content/products frontmatter）
const PRODUCT_SPEC_VALUES = [
  'Round',
  'Rectangular',
  'Square / Rectangular',
  'Grey',
  'Blue',
  'PVC drop stitch fabric',
  'Double-layer PVC drop stitch fabric',
  '10 cm specified thickness',
  '10 cm drop stitch',
  '15 cm / 20 cm drop stitch',
  '15 cm / 20 cm / 50 cm depending on model',
  'High-pressure drop stitch',
  'Dogs and outdoor pet recreation',
  'Villa gardens and private backyards',
  'Fixed retail set — factory item RS2018',
  'Fixed-size retail set (one factory size — this page sells a single SKU, not a size range)',
  'Ø 2 × 0.8 m (fixed retail set — item RS2018)',
  'Built-in integrated inflatable seats',
  '5 mm insulated thermal bottom base',
  '6 PSI (factory quality-control hold at the top of the 4–6 PSI operating range)',
  'Auto-releases above 6 PSI',
  '8 PSI structural rating — not an inflation target',
  '5–15 minutes with 1000W electric pump',
  'Approx. 10 minutes with electric pump',
  '1000W electric air pump, repair kit, storage bag',
  '1000W electric air pump, full-coverage cover, repair kit, storage bag',
  'Heating units, sand filter pumps, inline disinfection, air bubble massage systems',
  '2 × 2 × 0.8 m – 6 × 5 × 1.5 m (15 factory sizes)',
  '1.5 × 1.5 × 0.8 m – 3 × 2 × 1 m',
  'Optional, sold separately',
];

// ---------- 令牌保护（§19.50 全量模式，translate-support-yaml.mjs 同源） ----------

const PRESERVE_PATTERNS = [
  /<br\s*\/?>/gi,
  /<\/?(?:strong|em)\b[^>]*>/gi,
  /(?<!\{)\{\w+\}(?!\})/g,
  /\/(?:products|guides|files|news|pool-ideas)\/[a-z0-9\-_.#]+/gi,
  /\d{4}-\d{2}-\d{2}/g,
  /\b[A-Z]{1,3}\d{3,8}\b/g,
  /\b[A-Z]{2,}(?:[-/][A-Z0-9]+)+\b/g,
  /\bEN\s\d{4,6}(?:-\d+)?\b/g,
  /\bASTM\s[A-Z]\d+\b/g,
  /\bISO\s?\d+(?:-\d+)?\b/g,
  /\b\d{2}GP\b/g,
  /\b\d{2}HQ\b/g,
  /\bDrop[- ]Stitch\b/gi,
  /\bFelizbay\b/g,
  /\bAQUAFARER\b/g,
  /\bDINK\b/g,
  /\bOEM\b/g,
  /\bODM\b/g,
  /\bPVC\b/g,
  /\bCE\b/g,
  /\bPSI\b/g,
  /\bUV\b/g,
  /\bPDF\b/g,
  /\bSPA\b/g,
  /\bSKU\b/g,
  /\bFOB\b/g,
  /\bMOQ\b/g,
  /\bCFR\b/g,
  /\bCIF\b/g,
  /\bDDP\b/g,
  /\bNDA\b/g,
  /\bRFQ\b/g,
  /\bCNC\b/g,
  /\bFRP\b/g,
  /\bEVA\b/g,
  /\bQR\b/g,
  /\bREACH\b/g,
  /\bRoHS\b/g,
  /\bW\.A\.L\./g,
  /\bRH\b/g,
  /\bBSCI\b/g,
  /amfori/gi,
  /\bSGS\b/g,
  /\bProp\.?\s*65\b/g,
  /\bHF\b/g,
  /\bPU\b/g,
  /\bFAQ\b/g,
  /Ø/g,
  /\bQingdao\b/g,
  /[\w.+-]+@[\w.-]+\.\w+/g,
  /\$\d+(?:[.,]\d+)?/g,
  /\d(?:[.,]\d+)?x\b/gi,
  /\d+\s*pcs\b/gi,
  /\d+(?:[.,]\d+)?\s*[–-]\s*\d+(?:[.,]\d+)?\s*(?:m|cm|mm|km|kg|PSI|kWh?|W|°C|°F|hours?|days?|minutes?|liters?|litres?|units?|tons?|%|×|m³|t|L|g|N|kN|bars?)(?![A-Za-z])/gi,
  /\d+(?:[.,]\d+)?\s*(?:m|cm|mm|km|kg|PSI|kWh?|W|°C|°F|hours?|days?|minutes?|liters?|litres?|units?|tons?|%|×|m³|t|L|g|N|kN|bars?)(?![A-Za-z])/gi,
  /\d+(?:[.,]\d+)?\s*bars?\b/gi,
  /mm\/min/gi,
  /K\s*≥\s*\d+(?:[.,]\d+)?/g,
  /\b\d{3,4}D\b/g,
  /\d(?:[.,]\d+)?\s*°(?![CF])/g,
];

let cache: Record<string, string> = {};
let apiCalls = 0;
let cacheHits = 0;

function loadCache(): void {
  try {
    if (fs.existsSync(CACHE_FILE)) cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch {
    /* ignore */
  }
}

function saveCache(): void {
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 1), 'utf8');
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function protect(text: string): { out: string; map: string[] } {
  const map: string[] = [];
  let out = text;
  for (const re of PRESERVE_PATTERNS) {
    out = out.replace(re, (m) => {
      map.push(m);
      return `{{${map.length - 1}}}`;
    });
  }
  return { out, map };
}

function unprotect(text: string, map: string[]): string {
  return text.replace(/\{\{(\d+)\}\}/g, (m, i) => map[Number(i)] ?? m);
}

function tokenCounts(text: string): Map<string, number> {
  const m = new Map<string, number>();
  for (const mm of text.matchAll(/\{\{(\d+)\}\}/g)) m.set(mm[1], (m.get(mm[1]) || 0) + 1);
  return m;
}

function tokensIntact(src: string, t: string): boolean {
  if (typeof t !== 'string') return false;
  const stripped = t.replace(/\{\{\d+\}\}/g, '');
  if (/\{\d+\}\}/.test(stripped) || /\{\{\d+\}(?!\})/.test(stripped)) return false;
  const a = tokenCounts(src);
  const b = tokenCounts(t);
  if (a.size !== b.size) return false;
  for (const [k, n] of a) {
    if (b.get(k) !== n) return false;
  }
  return true;
}

async function fetchJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`http ${res.status}`);
  return res.json();
}

async function googleSingle(text: string, lang: string): Promise<string> {
  const data = await fetchJson(`${GOOGLE_URL}?client=gtx&sl=en&tl=${lang}&dt=t&q=${encodeURIComponent(text)}`);
  const parts = (data[0] || []).map((seg: any[]) => seg[0]).join('');
  if (!parts) throw new Error('empty');
  return parts;
}

async function myMemory(text: string, lang: string): Promise<string> {
  if (text.length > 450) throw new Error('mymemory length');
  const data = await fetchJson(`${MYMEMORY_URL}?q=${encodeURIComponent(text)}&langpair=en|${lang}`);
  const t = data?.responseData?.translatedText;
  if (!t || /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(t)) throw new Error('mymemory bad');
  return t;
}

interface Seg {
  raw: string;
  preserved: string;
  map: string[];
}

function mkSeg(raw: string): Seg {
  const { out, map } = protect(raw);
  return { raw, preserved: out, map };
}

// 按 URL 编码长度与条数分批（gtx 对 URL 长度敏感，~4KB 内稳妥）
function buildBatches(items: Seg[], maxChars = 3800, maxItems = 30): Seg[][] {
  const batches: Seg[][] = [];
  let cur: Seg[] = [];
  let curLen = 0;
  for (const item of items) {
    const enc = encodeURIComponent(item.preserved).length + 3;
    if (cur.length > 0 && (curLen + enc > maxChars || cur.length >= maxItems)) {
      batches.push(cur);
      cur = [];
      curLen = 0;
    }
    cur.push(item);
    curLen += enc;
  }
  if (cur.length > 0) batches.push(cur);
  return batches;
}

async function googleBatch(items: Seg[], lang: string): Promise<string[]> {
  const params = items.map((x) => `q=${encodeURIComponent(x.preserved)}`).join('&');
  const data = await fetchJson(`${GOOGLE_BATCH_URL}?client=gtx&sl=en&tl=${lang}&${params}`);
  if (!Array.isArray(data) || data.length !== items.length) throw new Error('batch shape');
  // translate_a/t 的 entry 可能是字符串（单句）或数组（多句段/多候选）——
  // 完整拼接防静默截断（§19.47 修复）
  return data.map((entry: unknown) =>
    Array.isArray(entry)
      ? entry.map((x: unknown) => (Array.isArray(x) ? x.join('') : String(x))).join('')
      : String(entry)
  );
}

// §19.50：MT 词序重排型复制修复——令牌全部在位、仅出现后续重复副本时去重重过门
function dedupeTokens(src: string, t: string): string | null {
  const stripped = t.replace(/\{\{\d+\}\}/g, '');
  if (/\{\d+\}\}/.test(stripped) || /\{\{\d+\}(?!\})/.test(stripped)) return null;
  const a = tokenCounts(src);
  const b = tokenCounts(t);
  if (a.size !== b.size) return null;
  for (const [k, n] of a) {
    if ((b.get(k) || 0) < n) return null;
  }
  const seen = new Set<string>();
  return t.replace(/\{\{(\d+)\}\}/g, (m, i) => {
    if (seen.has(i)) return '';
    seen.add(i);
    return m;
  });
}

// §19.50 第 4 通道：长段（>400 字符）整段翻译 MT 高概率吞/残令牌——
// 按句子边界切（单句段退化为逗号切），逐句 googleSingle，重组后整体校验。
async function translatePiece(text: string, lang: string, attempts: number): Promise<string | null> {
  for (let i = 0; i < attempts; i++) {
    await sleep(RATE_MS);
    try {
      const t = await googleSingle(text, lang);
      apiCalls++;
      if (!t || isFossil(lang, text, t)) continue;
      if (tokensIntact(text, t)) return t;
      const deduped = dedupeTokens(text, t);
      if (deduped && tokensIntact(text, deduped)) return deduped;
    } catch {
      apiCalls++;
    }
  }
  return null;
}

async function translateLongBySentence(text: string, lang: string): Promise<string> {
  let chunks: string[] = [];
  const sentences = text.split(/(?<=[.;:!?])\s+/).filter(Boolean);
  let cur = '';
  for (const s of sentences) {
    if (cur && (cur.length + s.length + 1 > 450 || (cur + ' ' + s).split(/\{\{\d+\}\}/).length > 12)) {
      chunks.push(cur);
      cur = s;
    } else {
      cur = cur ? `${cur} ${s}` : s;
    }
  }
  if (cur) chunks.push(cur);
  if (chunks.length < 2) {
    chunks = text.split(/(?<=,)\s+/);
    if (chunks.length < 2) throw new Error('not splittable');
  }
  const outParts: string[] = [];
  for (const chunk of chunks) {
    let t = await translatePiece(chunk, lang, 2);
    if (!t) {
      const pieces = chunk.split(/(?<=,)\s+/);
      if (pieces.length > 1) {
        const parts: string[] = [];
        let ok = true;
        for (const piece of pieces) {
          const pt = await translatePiece(piece, lang, 2);
          if (!pt) {
            ok = false;
            break;
          }
          parts.push(pt);
        }
        if (ok) {
          const joinedPieces = parts.join(' ');
          if (tokensIntact(chunk, joinedPieces)) t = joinedPieces;
        }
      }
    }
    if (!t) throw new Error('chunk gate');
    outParts.push(t);
  }
  const joined = outParts.join(' ');
  if (!tokensIntact(text, joined)) throw new Error('joined gate');
  return joined;
}

// dict: Map<preserved, translated>；翻译缺失段（§19.47+§19.50 全加固）。
async function fillDict(
  dict: Map<string, string>,
  lang: string,
  allSegments: Seg[]
): Promise<{ pending: number; failed: number; fossilEvicted: number; keptFossil: number }> {
  let fossilEvicted = 0;
  const evicted = new Map<string, string>();
  for (const s of allSegments) {
    const v = dict.get(s.preserved);
    if (v !== undefined && isFossil(lang, s.preserved, v)) {
      dict.delete(s.preserved);
      evicted.set(s.preserved, v);
      fossilEvicted++;
    }
  }
  const pending = allSegments.filter((s) => !dict.has(s.preserved));
  if (pending.length === 0) return { pending: 0, failed: 0, fossilEvicted, keptFossil: 0 };

  let failed = 0;
  let keptFossil = 0;
  const failedSegs: string[] = [];
  const keptSegs: string[] = [];
  const batches = buildBatches(pending);
  for (const batch of batches) {
    let translated: string[] | null = null;
    try {
      await sleep(RATE_MS);
      translated = await googleBatch(batch, lang);
      apiCalls++;
    } catch {
      apiCalls++;
      translated = null;
    }
    if (translated) {
      batch.forEach((item, i) => {
        const t = translated![i];
        if (typeof t === 'string' && t && !isFossil(lang, item.preserved, t) && tokensIntact(item.preserved, t))
          dict.set(item.preserved, t);
      });
    }
    // 批量失败/质量门拒绝的段 → 逐段回退 single + MyMemory（均过质量门）
    for (const item of batch) {
      if (dict.has(item.preserved)) continue;
      let t: string | null;
      try {
        await sleep(RATE_MS);
        t = await googleSingle(item.preserved, lang);
        apiCalls++;
        if (isFossil(lang, item.preserved, t) || !tokensIntact(item.preserved, t)) t = null;
      } catch {
        apiCalls++;
        t = null;
      }
      if (!t) {
        try {
          await sleep(RATE_MS);
          t = await myMemory(item.preserved, lang);
          apiCalls++;
          if (isFossil(lang, item.preserved, t) || !tokensIntact(item.preserved, t)) t = null;
        } catch {
          apiCalls++;
          t = null;
        }
      }
      // §19.50 第 4 通道：长段句切重译
      if (!t && item.preserved.length > 400) {
        try {
          t = await translateLongBySentence(item.preserved, lang);
          if (isFossil(lang, item.preserved, t) || !tokensIntact(item.preserved, t)) t = null;
        } catch {
          t = null;
        }
      }
      if (t === null || t === undefined || t === '') {
        const orig = evicted.get(item.preserved);
        if (orig !== undefined) {
          dict.set(item.preserved, orig);
          keptFossil++;
          keptSegs.push(item.preserved);
        } else {
          failed++;
          failedSegs.push(item.preserved);
        }
      } else dict.set(item.preserved, t);
    }
  }
  if (failedSegs.length > 0) {
    console.warn(`  !! ${lang}: ${failedSegs.length} segments failed quality gate (left as EN):`);
    failedSegs.slice(0, 10).forEach((s) => console.warn(`     ${JSON.stringify(s.slice(0, 90))}`));
  }
  if (keptSegs.length > 0) {
    console.warn(`  ~ ${lang}: ${keptSegs.length} fossil segments kept as-is (MT deterministic echo):`);
    keptSegs.slice(0, 5).forEach((s) => console.warn(`     ${JSON.stringify(s.slice(0, 90))}`));
  }
  return { pending: pending.length, failed, fossilEvicted, keptFossil };
}

// ---------- 段收集 ----------

function collectGuidesContent(): string[] {
  const acc = new Set<string>();
  for (const g of guides) {
    acc.add(g.title);
    acc.add(g.description);
    acc.add(g.tldr);
    acc.add(g.problem);
    acc.add(g.solution);
    g.steps.forEach((s) => acc.add(s));
    g.faq.forEach((f) => {
      acc.add(f.q);
      acc.add(f.a);
    });
  }
  for (const pg of procurementGuides) {
    acc.add(pg.title);
    acc.add(pg.seoTitle);
    acc.add(pg.description);
    acc.add(pg.tldr);
    pg.sections.forEach((s) => {
      acc.add(s.heading);
      s.paragraphs.forEach((p) => acc.add(p));
      (s.bullets ?? []).forEach((b) => acc.add(b));
    });
    pg.faq.forEach((f) => {
      acc.add(f.q);
      acc.add(f.a);
    });
    pg.related.forEach((r) => acc.add(r.label));
  }
  for (const label of Object.values(GUIDE_CLUSTER_LABELS)) acc.add(label);
  return [...acc];
}

function collectSpecsCompareContent(): string[] {
  const acc = new Set<string>();
  for (const s of poolSeries) {
    acc.add(s.name);
    acc.add(s.heading);
    acc.add(s.highlights);
    s.included.forEach((inc) => acc.add(inc));
  }
  for (const a of poolAccessories) {
    acc.add(a.name);
    acc.add(a.spec);
  }
  for (const p of POOL_PRESSURE_SPECS) acc.add(p.label);
  for (const step of POOL_PRODUCTION_STEPS) {
    acc.add(step.title);
    acc.add(step.description);
  }
  for (const f of POOL_KEY_FEATURES) {
    acc.add(f.title);
    acc.add(f.description);
  }
  for (const adv of POOL_BUSINESS_ADVANTAGES) {
    acc.add(adv.title);
    acc.add(adv.description);
  }
  acc.add(PRICE_BASIS_NOTE);
  return [...acc];
}

// ---------- 主流程 ----------

function sortDeep(obj: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of Object.keys(obj).sort()) out[k] = obj[k];
  return out;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const langArg = args.find((a) => a.startsWith('--lang='));
  const targets = langArg ? [langArg.slice(7)] : LANGS;

  const guidesContent = collectGuidesContent();
  const specsContent = collectSpecsCompareContent();
  const guidesAll = [...new Set([...guidesContent, ...GUIDES_SHELL])].map(mkSeg);
  const specsAll = [
    ...new Set([...specsContent, ...SPECS_COMPARE_SHELL, COMPARE_INTERACTIVE_INTRO, ...PRODUCT_SPEC_VALUES]),
  ].map(mkSeg);

  console.log(
    `EN source: guides ${guidesAll.length} unique segments (content=${guidesContent.length} shell=${GUIDES_SHELL.length}), specs/compare ${specsAll.length} unique segments (content=${specsContent.length} shell=${SPECS_COMPARE_SHELL.length}+${PRODUCT_SPEC_VALUES.length}+1) × ${targets.length} languages`
  );

  if (dryRun) {
    console.log('--- guides samples ---');
    guidesAll.slice(0, 6).forEach((s) => console.log('  ' + JSON.stringify(s.raw.slice(0, 80))));
    console.log('--- specs/compare samples ---');
    specsAll.slice(0, 6).forEach((s) => console.log('  ' + JSON.stringify(s.raw.slice(0, 80))));
    return;
  }

  loadCache();

  // §19.50：清除双重包裹（{{{N}}}）的损坏缓存条目
  let bracePurged = 0;
  for (const k of Object.keys(cache)) {
    if (k.includes('{{{') || String(cache[k]).includes('{{{')) {
      delete cache[k];
      bracePurged++;
    }
  }
  if (bracePurged > 0) console.log(`cache: purged ${bracePurged} double-wrapped entries`);

  // §19.49：清除令牌损坏的缓存条目（值单括号残留/令牌多重集不匹配）
  let purged = 0;
  for (const [k, v] of Object.entries(cache)) {
    const idx = k.indexOf('::');
    if (idx < 0) continue;
    if (!tokensIntact(k.slice(idx + 2), v)) {
      delete cache[k];
      purged++;
    }
  }
  if (purged > 0) console.log(`cache: purged ${purged} token-corrupted entries`);

  const guidesL10n: Record<string, Record<string, string>> = fs.existsSync(GUIDES_L10N_FILE)
    ? JSON.parse(fs.readFileSync(GUIDES_L10N_FILE, 'utf8'))
    : {};
  const specsL10n: Record<string, Record<string, string>> = fs.existsSync(SPECS_L10N_FILE)
    ? JSON.parse(fs.readFileSync(SPECS_L10N_FILE, 'utf8'))
    : {};

  let totalFailed = 0;

  for (const lang of targets) {
    const pfx = `en>${lang}::`;

    // —— guides l10n ——
    const gDict = new Map<string, string>();
    for (const [k, v] of Object.entries(cache)) {
      if (k.startsWith(pfx)) gDict.set(k.slice(pfx.length), v);
    }
    const gCachePreloaded = gDict.size;
    const gRes = await fillDict(gDict, lang, guidesAll);
    totalFailed += gRes.failed;
    cacheHits += gCachePreloaded;
    for (const [k, v] of gDict.entries()) cache[`${pfx}${k}`] = v;
    saveCache();

    const gMisses: string[] = [];
    const gTr = (raw: string): string => {
      const { out, map } = protect(raw);
      const t = gDict.get(out);
      if (t === undefined) {
        gMisses.push(raw);
        return raw;
      }
      return applyUnitFix(lang, unprotect(t, map));
    };
    const gLangDict: Record<string, string> = {};
    for (const raw of [...new Set([...guidesContent, ...GUIDES_SHELL])]) {
      const t = gTr(raw);
      if (t !== raw) gLangDict[raw] = t;
    }
    guidesL10n[lang] = sortDeep(gLangDict);
    fs.writeFileSync(GUIDES_L10N_FILE, JSON.stringify(guidesL10n, null, 1) + '\n', 'utf8');

    // —— specs/compare l10n ——
    const sDict = new Map<string, string>();
    for (const [k, v] of Object.entries(cache)) {
      if (k.startsWith(pfx)) sDict.set(k.slice(pfx.length), v);
    }
    // 同键复用：guides 与 specs/compare 共享缓存命名空间，先剔除 guides
    // 已入库的键，避免 fillDict 重复计数（dict 命中即跳过）
    const sRes = await fillDict(sDict, lang, specsAll);
    totalFailed += sRes.failed;
    for (const [k, v] of sDict.entries()) cache[`${pfx}${k}`] = v;
    saveCache();

    const sMisses: string[] = [];
    const sTr = (raw: string): string => {
      const { out, map } = protect(raw);
      const t = sDict.get(out);
      if (t === undefined) {
        sMisses.push(raw);
        return raw;
      }
      return applyUnitFix(lang, unprotect(t, map));
    };
    const sLangDict: Record<string, string> = {};
    for (const raw of [
      ...new Set([...specsContent, ...SPECS_COMPARE_SHELL, COMPARE_INTERACTIVE_INTRO, ...PRODUCT_SPEC_VALUES]),
    ]) {
      const t = sTr(raw);
      if (t !== raw) sLangDict[raw] = t;
    }
    specsL10n[lang] = sortDeep(sLangDict);
    fs.writeFileSync(SPECS_L10N_FILE, JSON.stringify(specsL10n, null, 1) + '\n', 'utf8');

    const gUntranslated = guidesAll.filter((s) => !gDict.has(s.preserved)).length;
    const sUntranslated = specsAll.filter((s) => !sDict.has(s.preserved)).length;
    if (gMisses.length > 0) {
      console.warn(`  !! ${lang}: ${gMisses.length} guides dict misses rendered as EN (samples):`);
      gMisses.slice(0, 5).forEach((s) => console.warn(`     ${JSON.stringify(s.slice(0, 90))}`));
    }
    if (sMisses.length > 0) {
      console.warn(`  !! ${lang}: ${sMisses.length} specs dict misses rendered as EN (samples):`);
      sMisses.slice(0, 5).forEach((s) => console.warn(`     ${JSON.stringify(s.slice(0, 90))}`));
    }
    console.log(
      `  ${lang}: guidesKeys=${Object.keys(gLangDict).length} specsKeys=${Object.keys(sLangDict).length} (gCache=${gCachePreloaded} gNew=${gRes.pending - gRes.failed} gFailed=${gRes.failed} gFossil=${gRes.fossilEvicted}/${gRes.keptFossil} sNew=${sRes.pending - sRes.failed} sFailed=${sRes.failed} sFossil=${sRes.fossilEvicted}/${sRes.keptFossil}${gUntranslated + sUntranslated > 0 ? ` untranslatedEN=${gUntranslated + sUntranslated}` : ''})`
    );
  }

  console.log(`done. apiCalls=${apiCalls} cacheHits=${cacheHits} totalFailed=${totalFailed}`);
  if (totalFailed > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
