#!/usr/bin/env node
/**
 * scripts/build-unit-words.mjs
 *
 * 构建 36 语言 × 单位词 的本地化对照表 scripts/unit-words.json。
 * 探针法：翻译 "7 {unit-plural}" / "2 {unit-plural}" / "1 {unit-singular}" 取
 * 数词后语法形式（Slavic 属格复数、2-4 few 形等，引用形会错）。
 * translate_a/t 批量端点（带 entry-join 修复），失败逐条 translate_a/single
 * 回退，缓存 .cache/unit-words-cache.json。
 *
 * 用法：node scripts/build-unit-words.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT_FILE = path.join(ROOT, 'scripts/unit-words.json');
const CACHE_FILE = path.join(ROOT, '.cache/unit-words-cache.json');
const GOOGLE_URL = 'https://translate.googleapis.com/translate_a/single';
const GOOGLE_BATCH_URL = 'https://translate.googleapis.com/translate_a/t';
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

// 人工审订覆盖（§19.47 审表结果，2026-12-10）。Google 探针的问题分类：
//   - 缺重音/变音符号：es day（día）、ro week/month（săptămână/lună）
//   - 数词语义漂移（货币≠重量/容量≠重量）：ro pound（lire sterline=意大利语!）、
//     it pound.one（sterlina=英镑）、fi pound.many/kilogram（kiloa）、
//     ar pound（جنيه=埃及镑）、sv/no/he gallon（→liter）
//   - 肢体词误译：bg foot（крак=腿）、uz/az foot.one（oyoq/ayaq=腿）、
//     sl foot（stopalo=脚掌）、tr foot.many（feet=英文回显）
//   - 缩写/形容词形：th hour.many（ชม）、lt month.many（mėn）、lt inch.one（colio=属格）、
//     et inch.one（tolline=形容词）、kk kilogram.many（келі=研钵）、ar centimeter（سم）
//   - 单数形修正：fr/ro year.one（an）、ro day.one（zi）、sl hour（ura/ur）
const OVERRIDES = {
  fr: { year: { one: 'an' } },
  es: { day: { one: 'día', many: 'días' } },
  ar: { pound: { one: 'باوند', many: 'باوند' }, centimeter: { one: 'سنتيمتر', many: 'سنتيمتر' } },
  it: { pound: { one: 'libbra' } },
  fi: { pound: { one: 'punta', many: 'puntaa' }, kilogram: { one: 'kilogramma', many: 'kilogrammaa' } },
  sv: { gallon: { many: 'gallon' } },
  no: { gallon: { many: 'gallon' } },
  he: { gallon: { one: 'גלון', many: 'גלונים' } },
  ro: {
    day: { one: 'zi' },
    year: { one: 'an' },
    week: { one: 'săptămână', many: 'săptămâni' },
    month: { one: 'lună' },
    pound: { one: 'livră', many: 'livre' },
    unit: { few: 'unități', many: 'unități' },
  },
  th: { hour: { many: 'ชั่วโมง' } },
  tr: { foot: { many: 'ayak' } },
  bg: { foot: { one: 'фут', many: 'фута' } },
  sl: { foot: { one: 'čevelj', many: 'čevljev' }, hour: { one: 'ura', many: 'ur' } },
  lt: { inch: { one: 'colis' }, month: { many: 'mėnesiai' } },
  et: { inch: { one: 'toll' } },
  kk: { kilogram: { many: 'килограмм' } },
  uz: { foot: { one: 'fut' } },
  az: { foot: { one: 'fut' }, gallon: { one: 'galon' } },
};

// 探针译文 one 形里混入的数词「一」（ar واحد/واحدة、he אחד/אחת），剥离
const ONE_WORD_STRIP = { ar: /\s+واحدة?$/, he: /\s+אח[דת]$/ };

// [单数, 复数]
const UNITS = [
  ['minute', 'minutes'],
  ['hour', 'hours'],
  ['day', 'days'],
  ['week', 'weeks'],
  ['month', 'months'],
  ['year', 'years'],
  ['liter', 'liters'],
  ['gallon', 'gallons'],
  ['meter', 'meters'],
  ['centimeter', 'centimeters'],
  ['inch', 'inches'],
  ['foot', 'feet'],
  ['pound', 'pounds'],
  ['kilogram', 'kilograms'],
  ['ton', 'tons'],
  ['unit', 'units'],
];

let cache = {};
try {
  cache = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
} catch {
  /* ignore */
}
function saveCache() {
  fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(cache, null, 1), 'utf8');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

async function googleBatch(items, lang) {
  const params = items.map((x) => `q=${encodeURIComponent(x)}`).join('&');
  const data = await fetchJson(`${GOOGLE_BATCH_URL}?client=gtx&sl=en&tl=${lang}&${params}`);
  if (!Array.isArray(data) || data.length !== items.length) throw new Error('batch shape');
  return data.map((entry) =>
    Array.isArray(entry) ? entry.map((x) => (Array.isArray(x) ? x.join('') : x)).join('') : entry
  );
}

// 从 "7 Minuten" / "٧ دقائق" 提取单位词（去掉前导数字/空白/标点）
function extractWord(probeAnswer, probeSource) {
  let t = probeAnswer.trim();
  t = t.replace(/^[\s\d.,、，\-–—:：()（）]+/u, '').trim();
  t = t.replace(/[.,;:、，。\s]+$/u, '').trim();
  if (!t || t === probeSource) return null;
  if (/^[A-Za-z]$/.test(t)) return null; // 过短（单字母多为缩写垃圾；二字母词 ay/oy/il 为真实单词）
  return t;
}

async function probe(probes, lang) {
  // probes: ["7 minutes", ...] → { 'minutes': word }
  const out = {};
  const pending = probes.filter((p) => !cache[`en>${lang}::${p}`]);
  if (pending.length > 0) {
    let batched = null;
    try {
      await sleep(RATE_MS);
      batched = await googleBatch(pending, lang);
    } catch {
      batched = null;
    }
    if (batched) {
      pending.forEach((p, i) => {
        if (batched[i]) cache[`en>${lang}::${p}`] = batched[i];
      });
    }
    for (const p of pending) {
      if (cache[`en>${lang}::${p}`]) continue;
      try {
        await sleep(RATE_MS);
        cache[`en>${lang}::${p}`] = await googleSingle(p, lang);
      } catch {
        /* leave missing */
      }
    }
    saveCache();
  }
  for (const p of probes) {
    const ans = cache[`en>${lang}::${p}`];
    if (!ans) continue;
    const w = extractWord(ans, p);
    if (w) out[p.replace(/^\d+\s+/, '')] = w;
  }
  return out;
}

const table = {};
for (const lang of LANGS) {
  // 三组探针：7 {复数}（many，Slavic 属格复数）、2 {复数}（few，Slavic 2-4
  // 形/阿拉伯 3-10 复数语境）、1 {单数}（one）。数词写进探针，取"数词后的
  // 语法形式"，避免引用形（主格单数）在数词语境出错。
  const pluralProbes = UNITS.map(([, plur]) => `7 ${plur}`);
  const fewProbes = UNITS.map(([, plur]) => `2 ${plur}`);
  const singularProbes = UNITS.map(([sing]) => `1 ${sing}`);
  const many = await probe(pluralProbes, lang);
  const few = await probe(fewProbes, lang);
  const one = await probe(singularProbes, lang);
  const entry = {};
  for (const [sing, plur] of UNITS) {
    if (many[plur] || one[sing] || few[plur])
      entry[sing] = {
        one: one[sing] ?? many[plur] ?? few[plur] ?? null,
        few: few[plur] ?? many[plur] ?? null,
        many: many[plur] ?? few[plur] ?? one[sing] ?? null,
      };
  }
  const stripOne = ONE_WORD_STRIP[lang];
  if (stripOne) {
    for (const u of Object.keys(entry)) {
      if (entry[u].one) entry[u].one = entry[u].one.replace(stripOne, '');
    }
  }
  const ov = OVERRIDES[lang];
  if (ov) {
    for (const [u, patch] of Object.entries(ov)) {
      entry[u] = { one: entry[u]?.one ?? null, few: entry[u]?.few ?? null, many: entry[u]?.many ?? null, ...patch };
    }
  }
  table[lang] = entry;
  console.log(lang, JSON.stringify(entry));
}
fs.writeFileSync(OUT_FILE, JSON.stringify(table, null, 1) + '\n', 'utf8');
console.log('written', OUT_FILE);
