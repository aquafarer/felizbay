/**
 * scripts/unit-words.mjs
 *
 * 单位词修复共享模块（§19.47）：
 *   - loadUnitWords(): 读取 scripts/unit-words.json（build-unit-words.mjs 产物）
 *   - applyUnitFix(lang, text): 把译文里残留的英文单位词替换为目标语言形式
 *
 * 设计要点：
 *   - 数词感知：a / an / one / per / each / every → 单数形（one）；数字按
 *     数词一致规则选形——Slavic（ru/uk/pl/cs/sk/hr/sr/sl/lt/lv）2-4 → few、
 *     末位 1 非 11 → one、12-14 → many；阿拉伯语 3-10 → many 其余 → one；
 *     其他语言 1 → one、其余 → many。只替换单位词，绝不改动数字本身
 *     （防数值被改写是单位词保护的原始动机）。
 *   - 先塌缩「EN 单位词 + 本语单位词」相邻重复（de "minutes Minuten"），
 *     再替换独立的 EN 单位词，避免产生 "Minuten Minuten"。
 *   - SKIP 表：EN 词形与本语词形不同、但 EN 词形在本语里另有合法用法
 *     的组合不做替换（fr "week"＝week-end / "tons"、nl "week"、pt "tons"
 *     ＝色彩义、lv "kilograms"＝单数形、et "gallon"、tl "pounds/gallons"
 *     ＝英语借词、sk/sl "meter"＝主格）。
 *   - 本语同形词（fr/lt "minutes"、nl/da/no/sv/hu/id/ms "liter/meter/
 *     centimeter"、da "tons" 等）替换为恒等操作，天然无副作用，无需跳过。
 *   - 词边界用 Unicode 环视：\b 基于 [A-Za-z0-9_]，对泰文/西里尔/
 *     希伯来/阿拉伯等非 ASCII 文字无效。
 *   - 大小写保持：EN 词首大写时替换词同样首字母大写。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TABLE_FILE = path.join(__dirname, 'unit-words.json');

/**
 * @typedef {{ one: string | null, many: string | null }} UnitForms
 * @typedef {Record<string, Record<string, UnitForms>>} UnitWordsTable
 */

/** @type {UnitWordsTable | null} */
let table = null;

/** @returns {UnitWordsTable} */
export function loadUnitWords() {
  if (!table) {
    table = /** @type {UnitWordsTable} */ (JSON.parse(fs.readFileSync(TABLE_FILE, 'utf8')));
  }
  return table;
}

// EN 词形（含英式变体）→ 单位键；匹配用正则按长度降序拼接
/** @type {Record<string, string>} */
const EN_FORMS = {
  minute: 'minute',
  minutes: 'minute',
  hour: 'hour',
  hours: 'hour',
  day: 'day',
  days: 'day',
  week: 'week',
  weeks: 'week',
  month: 'month',
  months: 'month',
  year: 'year',
  years: 'year',
  liter: 'liter',
  liters: 'liter',
  litre: 'liter',
  litres: 'liter',
  gallon: 'gallon',
  gallons: 'gallon',
  meter: 'meter',
  meters: 'meter',
  metre: 'meter',
  metres: 'meter',
  centimeter: 'centimeter',
  centimeters: 'centimeter',
  centimetre: 'centimeter',
  centimetres: 'centimeter',
  inch: 'inch',
  inches: 'inch',
  foot: 'foot',
  feet: 'foot',
  pound: 'pound',
  pounds: 'pound',
  kilogram: 'kilogram',
  kilograms: 'kilogram',
  ton: 'ton',
  tons: 'ton',
  unit: 'unit',
  units: 'unit',
};

// EN 词形 ≠ 本语词形、但 EN 词形在该语言里另有合法用法的组合（2026-11 缺陷
// 盘点假阳性清单），替换会破坏合法文本，跳过
/** @type {Record<string, Set<string>>} */
const SKIP = {
  fr: new Set(['week', 'tons']),
  nl: new Set(['week']),
  pt: new Set(['tons']),
  lv: new Set(['kilograms']),
  et: new Set(['gallon']),
  tl: new Set(['pounds', 'gallon', 'gallons']),
  sk: new Set(['meter']),
  sl: new Set(['meter']),
};

const BOUNDARY_PRE = '(?<![\\p{L}\\p{N}_])';
const BOUNDARY_POST = '(?![\\p{L}\\p{N}_])';

/** @param {string} w 正则字面量转义（' 不是正则特殊字符，u 模式下 \' 为非法转义） */
function reEsc(w) {
  return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 匹配所有 EN 单位词形（长形优先防前缀吞并） */
const WORD_RE = new RegExp(
  `${BOUNDARY_PRE}(${Object.keys(EN_FORMS)
    .sort((a, b) => b.length - a.length)
    .map(reEsc)
    .join('|')})${BOUNDARY_POST}`,
  'giu'
);

// 单数触发：紧邻的前文是数字 1、不定冠词/数词 one、或 per/each/every
const SINGULAR_RE = /(?:^|[\s([\]>])(?:1|a|an|one)\s*$/i;
const PER_RE = /(?:^|[\s([])(?:per|each|every)\s+$/i;
// 前导数字捕获（不含 per/a 等词），如 "…48 "、"(1,500 "、"15–30 "
const NUM_RE = /(\d[\d.,–—/-]*)\s*$/;

// 数词一致规则：
//   - FEW_RULE（Slavic）：2-4 → few 形；末位 1 且非 11 → one 形（21 минута）；
//     12-14 → many 形。few 缺失时回退 many。
//   - ARABIC_RULE：3-10 → 复数（many），其余（11-99、100+）→ 单数（one）。
//   - 其他语言：数字不变形（many），1 → one。
const FEW_RULE = new Set(['ru', 'uk', 'pl', 'cs', 'sk', 'hr', 'sr', 'sl', 'lt', 'lv']);
const ARABIC_RULE = new Set(['ar']);

/**
 * 按前导数字选择本语形。numStr 为 NUM_RE 捕获的数字串或 null（无数字）。
 *
 * @param {string} lang
 * @param {{ one: string | null, few: string | null, many: string | null }} forms
 * @param {string | null} numStr
 * @returns {string | null}
 */
function pickForm(lang, forms, numStr) {
  if (numStr === null) return forms.many ?? forms.one ?? forms.few;
  // 千分位逗号去掉后解析；范围（含 – — / -）取尾数判定（"15–30"→30→many）
  const cleaned = numStr.replace(/[.,](?=\d{3}\b)/g, '');
  const n = Number(cleaned.replace(/[.,–—/-].*$/, ''));
  if (Number.isFinite(n)) {
    if (n === 1) return forms.one ?? forms.many ?? forms.few;
    if (FEW_RULE.has(lang)) {
      const m10 = n % 10;
      const m100 = n % 100;
      if (m10 === 1 && m100 !== 11) return forms.one ?? forms.many ?? forms.few;
      if (m10 >= 2 && m10 <= 4 && !(m100 >= 12 && m100 <= 14)) return forms.few ?? forms.many ?? forms.one;
    }
    if (ARABIC_RULE.has(lang)) {
      // 3-10 → 复数（many）；2/11-99/100+ → 单数（one，双数形近似）
      if (n >= 3 && n <= 10) return forms.many ?? forms.one ?? forms.few;
      return forms.one ?? forms.many ?? forms.few;
    }
  }
  return forms.many ?? forms.one ?? forms.few;
}

/**
 * 塌缩「EN 形 + 本语形」相邻重复对（大小写不敏感，保留本语形，
 * 大小写跟随首个词）。仅处理 15 个已知单位的词形，避免误伤正常重复词。
 *
 * @param {string} text
 * @param {string} lang
 * @returns {string}
 */
function collapseDuplicates(text, lang) {
  const langTable = loadUnitWords()[lang];
  if (!langTable) return text;
  let out = text;
  for (const forms of Object.values(langTable)) {
    for (const nat of [forms.many, forms.one]) {
      if (!nat) continue;
      // EN 词形集合：与该本语形对应的单位所有 EN 词形
      const unit = Object.keys(EN_FORMS).filter((f) => {
        const key = EN_FORMS[f];
        return langTable[key] && (langTable[key].many === nat || langTable[key].one === nat);
      });
      for (const en of unit) {
        // "en nat" / "nat en" / "nat nat" → nat
        const pair = new RegExp(
          `${BOUNDARY_PRE}(?:${reEsc(en)}\\s+(${reEsc(nat)})|(${reEsc(nat)})\\s+${reEsc(en)}|(${reEsc(nat)})\\s+\\3)${BOUNDARY_POST}`,
          'giu'
        );
        out = out.replace(pair, (m, g1, g2, g3) => {
          const keep = g1 || g2 || g3;
          return /^[A-Z]/.test(m) ? keep.charAt(0).toUpperCase() + keep.slice(1) : keep;
        });
      }
    }
  }
  return out;
}

/**
 * 把译文里残留的英文单位词替换为 lang 的本语形式。
 * 数词感知选择单/复数形；SKIP 表优先；恒等替换自动跳过。
 *
 * @param {string} lang 目标语言码（ISO 小写，非 'en'）
 * @param {string} text 已还原占位符的译文
 * @returns {string}
 */
export function applyUnitFix(lang, text) {
  if (!text || lang === 'en') return text;
  const langTable = loadUnitWords()[lang];
  if (!langTable) return text;
  const skip = SKIP[lang] ?? new Set();
  let collapsed = collapseDuplicates(text, lang);
  if (collapsed !== text) collapsed = collapseDuplicates(collapsed, lang); // 二次塌缩防御
  return collapsed.replace(WORD_RE, (match, form, offset, full) => {
    const unit = EN_FORMS[/** @type {string} */ (form).toLowerCase()];
    const forms = langTable[unit];
    if (!forms) return match;
    if (skip.has(/** @type {string} */ (form).toLowerCase())) return match;
    const before = full.slice(0, /** @type {number} */ (offset));
    if (SINGULAR_RE.test(before) || PER_RE.test(before)) {
      const native = forms.one;
      if (!native || native.toLowerCase() === /** @type {string} */ (form).toLowerCase()) return match;
      return /^[A-Z]/.test(match) ? native.charAt(0).toUpperCase() + native.slice(1) : native;
    }
    const numMatch = before.match(NUM_RE);
    // 无数字、无单数触发词（a/one/per/each/every）的裸单位词（"heating unit"、
    // "filtration units"）不替换——many 形可能含独立语法词（tl "mga yunit"），
    // 无数词语境硬替会产生 "heating mga yunit" 类语法垃圾；保守保留原文
    if (!numMatch) return match;
    const native = pickForm(lang, forms, numMatch[1]);
    if (!native || native.toLowerCase() === /** @type {string} */ (form).toLowerCase()) return match;
    return /^[A-Z]/.test(match) ? native.charAt(0).toUpperCase() + native.slice(1) : native;
  });
}
