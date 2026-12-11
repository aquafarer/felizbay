#!/usr/bin/env node
/**
 * scripts/translate-biz-yaml.mjs
 *
 * 翻译 for-businesses ×7 页族的 EN YAML SSOT（§19.49）到全部非 EN 语言：
 *   for-businesses / commercial-pools / oem-odm / wholesale /
 *   private-label / manufacturing / quality-control
 *
 * YAML 模式与 §19.48 相同：纯显示文本 SSOT——程序字段（icons/hrefs/
 * sizes/wall/price/SKU）全部留在 src/components/biz/*.astro 组件里，
 * 本脚本翻译**全部叶子字符串值**。7 个 EN 源合并收集（同串跨页去重，
 * 共享一份译文字典），逐语言一次性翻译后按页回写。
 *
 * 翻译管线复用 §19.47/48 加固版：
 *   - Google 批量端点为主（translate_a/t），批量失败逐段回退
 *     （translate_a/single + MyMemory，>450 字符跳过 MyMemory）
 *   - 缓存 .cache/biz-yaml-cache.json（幂等可重跑）
 *   - isFossil 化石剔除 + 全通道质量门 + keptFossil 恢复（绝不降级 EN）
 *   - applyUnitFix 后处理（数字保护态单位词 → 目标语言本语）
 *   - §19.49 追加保护：标准号（EN 16582-1 / ASTM F2666 / REACH / RoHS）、
 *     贸易术语（FOB/MOQ/CFR/CIF/DDP/NDA/RFQ）、集装箱代码（20GP/40HQ）、
 *     站内路径（/products/specs#videos）、PO 批号（FL-RS50301T15）、
 *     力学单位（N/kN）
 *
 * 用法：
 *   node scripts/translate-biz-yaml.mjs --dry-run   # 统计待译字符串，不联网不写
 *   node scripts/translate-biz-yaml.mjs --list      # 只列出目标语言
 *   node scripts/translate-biz-yaml.mjs             # 全部语言 × 全部 7 页
 *   node scripts/translate-biz-yaml.mjs --lang=de   # 单语言
 *   node scripts/translate-biz-yaml.mjs --page=wholesale  # 单页（配合 --lang）
 */

import fs from 'node:fs';
import path from 'node:path';
import * as yaml from 'js-yaml';
import { applyUnitFix } from './unit-words.mjs';
import { isFossil } from './translate-quality.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const PAGES_DIR = path.join(ROOT, 'src/data/pages');
const CACHE_FILE = path.join(ROOT, '.cache/biz-yaml-cache.json');
const GOOGLE_URL = 'https://translate.googleapis.com/translate_a/single';
const GOOGLE_BATCH_URL = 'https://translate.googleapis.com/translate_a/t';
const MYMEMORY_URL = 'https://api.mymemory.translated.net/get';
const RATE_MS = 700;

const PAGES = [
  'for-businesses',
  'commercial-pools',
  'oem-odm',
  'wholesale',
  'private-label',
  'manufacturing',
  'quality-control',
];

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

const PRESERVE_PATTERNS = [
  /<br\s*\/?>/gi,
  // 客户端模板占位符——绝不进翻译通道
  /\{\w+\}/g,
  // 站内路径（/products/specs#videos、/guides/...、/files/...）
  /\/(?:products|guides|files|news|pool-ideas)\/[a-z0-9\-_.#]+/gi,
  // 型号代码 S2005 / SR561550 / RS2018 / SS181808 / FZ-POOL-RND
  /\b[A-Z]{1,3}\d{3,8}\b/g,
  // 连字符复合代码：FZ-SPA-RND / FL-RS50301T15 / RPT-FB-QC-20261113 / FS-12C
  /\b[A-Z]{2,}(?:-[A-Z0-9]+)+\b/g,
  // 标准号
  /\bEN\s\d{4,6}(?:-\d+)?\b/g,
  /\bASTM\s[A-Z]\d+\b/g,
  /\bISO\s?\d+(?:-\d+)?\b/g,
  // 集装箱代码
  /\b\d{2}GP\b/g,
  /\b\d{2}HQ\b/g,
  /\bDrop[- ]Stitch\b/gi,
  /\bFelizbay\b/g,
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
  /\bQingdao\b/g,
  /[\w.+-]+@[\w.-]+\.\w+/g,
  /\$\d+(?:[.,]\d+)?/g,
  // 倍数（1.25x / 3.18×）
  /\d(?:[.,]\d+)?x\b/gi,
  /\d+\s*pcs\b/gi,
  // §19.47 教训：(?![A-Za-z]) 前瞻防 "2 minutes" 被 "2 m" 部分吞掉；
  // §19.49 追加 N/kN（力学单位）
  /\d+(?:[.,]\d+)?\s*(?:m|cm|mm|km|kg|PSI|kWh?|W|°C|°F|hours?|days?|minutes?|liters?|litres?|units?|tons?|%|×|m³|t|L|g|N|kN)(?![A-Za-z])/gi,
];

let cache = {};
let apiCalls = 0;
let cacheHits = 0;

function loadCache() {
  try {
    if (fs.existsSync(CACHE_FILE)) cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch {
    /* ignore */
  }
}

function saveCache() {
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 1), 'utf8');
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function protect(text) {
  const map = [];
  let out = text;
  for (const re of PRESERVE_PATTERNS) {
    out = out.replace(re, (m) => {
      map.push(m);
      return `{{${map.length - 1}}}`;
    });
  }
  return { out, map };
}

function unprotect(text, map) {
  return text.replace(/\{\{(\d+)\}\}/g, (m, i) => map[Number(i)] ?? m);
}

// §19.49 修复：MT 偶发吞掉令牌括号（{{0}} → {0}}）或复制/丢失令牌，
// unprotect 正则失配导致字面 "{0}}" 泄漏进产出 YAML（70 处 / 23 语言）。
// 校验规则：剥离合法 {{N}} 后不得残留单括号形态；令牌多重集必须与源一致
// （允许重排，禁止复制/丢失/越界索引）。
function tokenCounts(text) {
  const m = new Map();
  for (const mm of text.matchAll(/\{\{(\d+)\}\}/g)) m.set(mm[1], (m.get(mm[1]) || 0) + 1);
  return m;
}

function tokensIntact(src, t) {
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

async function fetchJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`http ${res.status}`);
  return res.json();
}

async function googleSingle(text, lang) {
  const data = await fetchJson(`${GOOGLE_URL}?client=gtx&sl=en&tl=${lang}&dt=t&q=${encodeURIComponent(text)}`);
  const parts = (data[0] || []).map((seg) => seg[0]).join('');
  if (!parts) throw new Error('empty');
  return parts;
}

async function myMemory(text, lang) {
  if (text.length > 450) throw new Error('mymemory length');
  const data = await fetchJson(`${MYMEMORY_URL}?q=${encodeURIComponent(text)}&langpair=en|${lang}`);
  const t = data?.responseData?.translatedText;
  if (!t || /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(t)) throw new Error('mymemory bad');
  return t;
}

// 按 URL 编码长度与条数分批（gtx 对 URL 长度敏感，~4KB 内稳妥）
function buildBatches(items, maxChars = 3800, maxItems = 30) {
  const batches = [];
  let cur = [];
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

async function googleBatch(items, lang) {
  const params = items.map((x) => `q=${encodeURIComponent(x.preserved)}`).join('&');
  const data = await fetchJson(`${GOOGLE_BATCH_URL}?client=gtx&sl=en&tl=${lang}&${params}`);
  if (!Array.isArray(data) || data.length !== items.length) throw new Error('batch shape');
  // translate_a/t 的 entry 可能是字符串（单句）或数组（多句段/多候选）——
  // 完整拼接防静默截断（§19.47 修复）
  return data.map((entry) =>
    Array.isArray(entry) ? entry.map((x) => (Array.isArray(x) ? x.join('') : String(x))).join('') : String(entry)
  );
}

// dict: Map<preserved, translated>；返回本语言缺失段列表。
// §19.47 加固：缓存化石剔除（isFossil）+ 批量/逐段结果一律过质量门，
// 化石拒绝入库、降级下一通道；全通道失败时恢复被剔除的原缓存值
// （keptFossil，绝不降级为 EN），无原值可恢复的失败大声报告并计入返回值。
async function fillDict(dict, lang, allSegments) {
  let fossilEvicted = 0;
  const evicted = new Map();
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
  const failedSegs = [];
  const keptSegs = [];
  const batches = buildBatches(pending);
  for (const batch of batches) {
    let translated = null;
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
        const t = translated[i];
        if (typeof t === 'string' && t && !isFossil(lang, item.preserved, t) && tokensIntact(item.preserved, t))
          dict.set(item.preserved, t);
      });
    }
    // 批量失败/质量门拒绝的段 → 逐段回退 single + MyMemory（均过质量门）
    for (const item of batch) {
      if (dict.has(item.preserved)) continue;
      let t;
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
    failedSegs.slice(0, 10).forEach((s) => console.warn(`     ${JSON.stringify(String(s).slice(0, 90))}`));
  }
  if (keptSegs.length > 0) {
    console.warn(`  ~ ${lang}: ${keptSegs.length} fossil segments kept as-is (MT deterministic echo):`);
    keptSegs.slice(0, 5).forEach((s) => console.warn(`     ${JSON.stringify(String(s).slice(0, 90))}`));
  }
  return { pending: pending.length, failed, fossilEvicted, keptFossil };
}

// 遍历 YAML 树收集待译字符串（去重）——本组 YAML 为纯显示文本，
// 无程序字段，全部叶子字符串值均翻译
function collectStrings(node, acc) {
  if (Array.isArray(node)) {
    for (const item of node) collectStrings(item, acc);
    return;
  }
  if (node && typeof node === 'object') {
    for (const v of Object.values(node)) collectStrings(v, acc);
    return;
  }
  if (typeof node === 'string') acc.add(node);
}

// 用 dict 重建翻译树；dict 缺失时保留 EN 原文。
// unprotect 之后做单位词修复（数字保护态单位词 → 目标语言本语）
function applyDict(node, dict, lang) {
  if (Array.isArray(node)) return node.map((v) => applyDict(v, dict, lang));
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = applyDict(v, dict, lang);
    }
    return out;
  }
  if (typeof node === 'string') {
    const { out, map } = protect(node);
    const t = dict.get(out);
    return t ? applyUnitFix(lang, unprotect(t, map)) : node;
  }
  return node;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.includes('--dry-run');
  const listOnly = args.includes('--list');
  const langArg = args.find((a) => a.startsWith('--lang='));
  const pageArg = args.find((a) => a.startsWith('--page='));
  const targets = langArg ? [langArg.slice(7)] : LANGS;
  const pages = pageArg ? PAGES.filter((p) => p === pageArg.slice(7)) : PAGES;
  if (pages.length === 0) {
    console.error(`unknown --page, expected one of: ${PAGES.join(', ')}`);
    process.exit(1);
  }

  if (listOnly) {
    console.log('pages:', pages.join(', '));
    console.log('target languages:', targets.join(', '));
    return;
  }

  const srcData = {};
  for (const pname of pages) {
    srcData[pname] = yaml.load(fs.readFileSync(path.join(PAGES_DIR, `${pname}.yaml`), 'utf8'));
  }
  const rawStrings = new Set();
  for (const pname of pages) collectStrings(srcData[pname], rawStrings);
  const segments = [...rawStrings].map((s) => {
    const { out, map } = protect(s);
    return { raw: s, preserved: out, map };
  });
  console.log(
    `EN source: ${segments.length} unique translatable strings across ${pages.length} pages, ${targets.length} target languages`
  );

  if (dryRun) {
    segments.slice(0, 10).forEach((s) => console.log('  e.g. ' + JSON.stringify(s.raw.slice(0, 70))));
    return;
  }

  loadCache();

  // §19.49 修复：清除令牌损坏的缓存条目（值单括号残留/令牌多重集不匹配），
  // 剔除后由 fillDict 走 single + MyMemory 重译；全通道失败安全回退 EN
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

  let totalFailed = 0;

  for (const lang of targets) {
    const dict = new Map();
    // cache 预热（幂等重跑不重译）
    const pfx = `en>${lang}::`;
    for (const [k, v] of Object.entries(cache)) {
      if (k.startsWith(pfx)) dict.set(k.slice(pfx.length), v);
    }
    const cachePreloaded = dict.size;
    const { pending, failed, fossilEvicted, keptFossil } = await fillDict(dict, lang, segments);
    totalFailed += failed;
    cacheHits += cachePreloaded;

    // 回写缓存
    for (const [k, v] of dict.entries()) cache[`${pfx}${k}`] = v;
    saveCache();

    for (const pname of pages) {
      const result = applyDict(srcData[pname], dict, lang);
      const dst = path.join(PAGES_DIR, lang, `${pname}.yaml`);
      const dumped = yaml.dump(result, { lineWidth: 120, noRefs: true });
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.writeFileSync(dst, dumped + '\n', 'utf8');
    }
    const untranslated = segments.filter((s) => !dict.has(s.preserved)).length;
    console.log(
      `  ${lang}: wrote ${pages.length} pages (cache=${cachePreloaded} new=${pending - failed} failed=${failed} fossilEvicted=${fossilEvicted} keptFossil=${keptFossil}${untranslated > 0 ? ` untranslatedEN=${untranslated}` : ''})`
    );
  }

  saveCache();
  console.log(`done. apiCalls=${apiCalls} cacheHits=${cacheHits} totalFailed=${totalFailed}`);
  if (totalFailed > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
