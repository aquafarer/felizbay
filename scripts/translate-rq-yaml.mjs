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
  /\d+(?:[.,]\d+)?\s*(?:m|cm|mm|kg|units?|hours?|days?|PSI|%|×)/gi,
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
  return data.map((entry) => (Array.isArray(entry) ? entry[0] : entry));
}

// dict: Map<preserved, translated>；返回本语言缺失段列表
async function fillDict(dict, lang, allSegments) {
  const pending = allSegments.filter((s) => !dict.has(s.preserved));
  if (pending.length === 0) return { pending: 0, failed: 0 };

  let failed = 0;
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
      batch.forEach((item, i) => dict.set(item.preserved, translated[i]));
      continue;
    }
    // 批量失败 → 逐段回退 single + MyMemory
    for (const item of batch) {
      let t = null;
      try {
        await sleep(RATE_MS);
        t = await googleSingle(item.preserved, lang);
        apiCalls++;
      } catch {
        apiCalls++;
        try {
          await sleep(RATE_MS);
          t = await myMemory(item.preserved, lang);
          apiCalls++;
        } catch {
          apiCalls++;
        }
      }
      if (t === null || t === undefined || t === '') failed++;
      else dict.set(item.preserved, t);
    }
  }
  return { pending: pending.length, failed };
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

// 用 dict 重建翻译树；dict 缺失时保留 EN 原文
function applyDict(node, inFormApi, dict) {
  if (Array.isArray(node)) return node.map((v) => applyDict(v, inFormApi, dict));
  if (node && typeof node === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(node)) {
      if (KEEP_KEYS.has(k) || (k === 'name' && inFormApi)) {
        out[k] = v;
        continue;
      }
      const childFormApi = FORM_API_SECTIONS.has(k) || inFormApi;
      out[k] = applyDict(v, childFormApi, dict);
    }
    return out;
  }
  if (typeof node === 'string') {
    const { out, map } = protect(node);
    const t = dict.get(out);
    return t ? unprotect(t, map) : node;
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

  for (const lang of targets) {
    const dict = new Map();
    // cache 预热（幂等重跑不重译）
    const pfx = `en>${lang}::`;
    for (const [k, v] of Object.entries(cache)) {
      if (k.startsWith(pfx)) dict.set(k.slice(pfx.length), v);
    }
    const cachePreloaded = dict.size;
    const { pending, failed } = await fillDict(dict, lang, segments);
    cacheHits += cachePreloaded;

    // 回写缓存
    for (const [k, v] of dict.entries()) cache[`${pfx}${k}`] = v;
    saveCache();

    const result = applyDict(srcData, false, dict);
    const dst = path.join(PAGES_DIR, lang, 'request-quotation.yaml');
    const dumped = yaml.dump(result, { lineWidth: 120, noRefs: true });
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, dumped + '\n', 'utf8');
    const untranslated = segments.filter((s) => !dict.has(s.preserved)).length;
    console.log(
      `  ${lang}: wrote (cache=${cachePreloaded} new=${pending - failed} failed=${failed}${untranslated > 0 ? ` untranslatedEN=${untranslated}` : ''})`
    );
  }

  saveCache();
  console.log(`done. apiCalls=${apiCalls} cacheHits=${cacheHits}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
