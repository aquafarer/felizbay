#!/usr/bin/env node
/**
 * scripts/translate-rq-yaml.mjs
 *
 * 翻译 src/data/pages/request-quotation.yaml（EN 源）到全部非 EN 语言的
 * src/data/pages/{lang}/request-quotation.yaml（2026-12 §19.45：request-quotation
 * 升级为 localized 路由后，20 个语言副本仍是英文 sameAsEn、16 个语言缺文件）。
 *
 * key-aware 规则（表单 YAML 里程序字段与显示文本混杂，必须区分）：
 *   - 原样保留键：type / icon / variant / href / required
 *   - name 特判：form_quick|form_standard|form_project 的 fields[].name 是 API
 *     标识符（fullName/buyerType...），绝不翻译；content_form.fields[].name 是
 *     显示标签，翻译
 *   - options 数组元素、tagline/title/subtitle/description/label/placeholder/
 *     content/text/value 等字符串值翻译
 *
 * 翻译以 Google 批量端点为主（translate_a/t 一次最多 ~30 段 / ~4KB，请求数降一个
 * 数量级，绕开 gtx 对高频 IP 的 429 硬限速），批量失败逐段回退（translate_a/single
 * + MyMemory，>450 字符跳过 MyMemory 防 500 字符静默截断）。结果缓存
 * .cache/rq-yaml-cache.json（幂等可重跑）。技术术语经占位符保护（Drop-Stitch/
 * Felizbay/OEM/ODM/邮箱/HTML/<br />/数字单位），与 AGENTS.md i18n 规则一致：
 * 技术术语在所有语言保留原文。
 *
 * 用法：
 *   node scripts/translate-rq-yaml.mjs --dry-run   # 统计待译字符串，不联网不写
 *   node scripts/translate-rq-yaml.mjs --list      # 只列出目标语言
 *   node scripts/translate-rq-yaml.mjs             # 全部语言
 *   node scripts/translate-rq-yaml.mjs --lang=de   # 单语言
 */

import fs from 'node:fs';
import path from 'node:path';
import * as yaml from 'js-yaml';
import { applyUnitFix } from './unit-words.mjs';
import { isFossil } from './translate-quality.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'src/data/pages/request-quotation.yaml');
const PAGES_DIR = path.join(ROOT, 'src/data/pages');
const CACHE_FILE = path.join(ROOT, '.cache/rq-yaml-cache.json');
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

const FORM_API_SECTIONS = new Set(['form_quick', 'form_standard', 'form_project']);
const KEEP_KEYS = new Set(['type', 'icon', 'variant', 'href', 'required']);

const PRESERVE_PATTERNS = [
  /<br\s*\/?>/gi,
  /\bDrop[- ]Stitch\b/gi,
  /\bFelizbay\b/g,
  /\bOEM\b/g,
  /\bODM\b/g,
  /\bPVC\b/g,
  /\bCE\b/g,
  /\bISO\b/g,
  /\bPSI\b/g,
  /\bUV\b/g,
  /\bPDF\b/g,
  /\bEPS\b/g,
  /\bPNG\b/g,
  /\bUAE\b/g,
  /\bUSA\b/g,
  /[\w.+-]+@[\w.-]+\.\w+/g,
  // §19.50 移植（必须排在单值单位模式之前）：数值范围整体成令牌
  // （"30-60 days" / "60-90 days"）——否则残留 "30-{{N}}" 连字符邻接令牌，
  // MT 确定性吞括号（cs/sk/sr/fa "30-{0}}"，20 语言历史污染）
  /\d+(?:[.,]\d+)?\s*[–-]\s*\d+(?:[.,]\d+)?\s*(?:m|cm|mm|km|kg|PSI|kWh?|W|°C|°F|hours?|days?|minutes?|liters?|litres?|units?|tons?|%|×|m³|t|L|g)(?![A-Za-z])/gi,
  // §19.47 修复：补 (?![A-Za-z]) 前瞻——旧版 "2 minutes" 里 "2 m" 被吞成占位符，
  // 译者拿到 "{{n}}inutes" 垃圾源文，unprotect 后拼出 "2 mMinuten" 类拼接垃圾
  //（de/ru/el/kk/sr/bg 实测中招）。加前瞻后 minutes/months/seconds 不再被
  // 部分匹配，整体交给译者直译（Google 语法正确），hours/days/units 仍整体保护
  // → applyUnitFix 后处理。
  /\d+(?:[.,]\d+)?\s*(?:m|cm|mm|kg|units?|hours?|days?|PSI|%|×)(?![A-Za-z])/gi,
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

// §19.50 移植（自 translate-support-yaml.mjs）：MT 偶发吞令牌括号
// （"30-{{0}}" → "30-{0}}"，cs/da/et/... 20 语言实测中招）或复制/丢失
// 令牌。校验：剥离合法 {{N}} 后不得残留单括号形态；令牌多重集必须与源
// 一致（允许重排，禁止复制/丢失/越界索引）。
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
  // 旧实现取 entry[0] 会静默截断多句段，这里完整拼接（§19.47 修复）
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

// 遍历 YAML 树收集待译字符串（去重、跳过程序字段）
function collectStrings(node, inFormApi, acc) {
  if (Array.isArray(node)) {
    for (const item of node) collectStrings(item, inFormApi, acc);
    return;
  }
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      if (KEEP_KEYS.has(k)) continue;
      if (k === 'name' && inFormApi) continue;
      const childFormApi = FORM_API_SECTIONS.has(k) || inFormApi;
      collectStrings(v, childFormApi, acc);
    }
    return;
  }
  if (typeof node === 'string') acc.add(node);
}

// 用 dict 重建翻译树；dict 缺失时保留 EN 原文。
// §19.47：unprotect 之后做单位词修复（"48 hours" 在占位符内被整体保护，
// 翻译通道不触碰，还原后替换为目标语言单位词，数字不动）
function applyDict(node, inFormApi, dict, lang) {
  if (Array.isArray(node)) return node.map((v) => applyDict(v, inFormApi, dict, lang));
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (KEEP_KEYS.has(k) || (k === 'name' && inFormApi)) {
        out[k] = v;
        continue;
      }
      const childFormApi = FORM_API_SECTIONS.has(k) || inFormApi;
      out[k] = applyDict(v, childFormApi, dict, lang);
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
  const targets = langArg ? [langArg.slice(7)] : LANGS;

  if (listOnly) {
    console.log('target languages:', targets.join(', '));
    return;
  }

  const srcData = yaml.load(fs.readFileSync(SRC, 'utf8'));
  const rawStrings = new Set();
  collectStrings(srcData, false, rawStrings);
  const segments = [...rawStrings].map((s) => {
    const { out, map } = protect(s);
    return { raw: s, preserved: out, map };
  });
  console.log(`EN source: ${segments.length} unique translatable strings, ${targets.length} target languages`);

  if (dryRun) {
    segments.slice(0, 10).forEach((s) => console.log('  e.g. ' + JSON.stringify(s.raw.slice(0, 70))));
    return;
  }

  loadCache();

  // §19.50 移植：清除令牌损坏的缓存条目（"30-{{0}}" → "30-{0}}" 类 MT 吞
  // 括号历史污染，20 语言 request-quotation 实测），剔除后由 fillDict
  // 走 single + MyMemory 重译；全通道失败安全回退 EN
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

    const result = applyDict(srcData, false, dict, lang);
    const dst = path.join(PAGES_DIR, lang, 'request-quotation.yaml');
    const dumped = yaml.dump(result, { lineWidth: 120, noRefs: true });
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, dumped + '\n', 'utf8');
    const untranslated = segments.filter((s) => !dict.has(s.preserved)).length;
    console.log(
      `  ${lang}: wrote (cache=${cachePreloaded} new=${pending - failed} failed=${failed} fossilEvicted=${fossilEvicted} keptFossil=${keptFossil}${untranslated > 0 ? ` untranslatedEN=${untranslated}` : ''})`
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
