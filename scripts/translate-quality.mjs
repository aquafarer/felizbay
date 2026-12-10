/**
 * scripts/translate-quality.mjs
 *
 * 机翻结果质量校验共享模块（§19.47）：
 *   - isFossil(lang, source, value): 判定一条译文是否为「化石」——
 *     MyMemory/Google 偶发静默部分翻译（首句译 + 余文 EN 回显，无警告标记，
 *     曾计入"成功"入库）或整段 EN 回显。
 *
 * 三类检测（source/value 均为占位符保护后的段文本，{{n}} 占位符先剥离）：
 *   1. 整段回显：归一化后与源文全等，且源文 ≥5 个含字母词（短技术串
 *      sameAsEn 如 "Drop-Stitch"/"SPA Tub" 不误伤）。
 *   2. 部分翻译：源文任意连续 5 个 EN 词（合计 ≥25 字符）逐字保留在译文
 *      里（Latin 语言适用；正常译文不会整句保留 EN 原文）。
 *   3. 非拉丁文字语言（ar/he/ru/el/th/bg/sr/uk/kk/fa）：译文里任何
 *      ≥4 字母的 ASCII 残词都视为化石（可译词已被占位符保护，占位符
 *      剥离后仍残留的 ASCII 词即未翻译残留，如 th "สระ data"）。
 *
 * 占位符形态与 translate-*.mjs/ts 管线一致：{{0}}、{{1}} …
 */

// 非拉丁文字语言集（译文正文不应出现连续的英文短语）
const NON_LATIN = new Set(['ar', 'he', 'ru', 'el', 'th', 'bg', 'sr', 'uk', 'kk', 'fa']);

// ≥4 个连续英文词（每词 ≥3 字母，词间允许 & ' - – — / 等）——
// MyMemory 静默部分翻译的 EN 回显段全是长 EN 串；而 1-2 词的借词
//（Cold Plunge / Glamping / E-mail / Hospitality）是 MT 栈确定性行为，
// 重译不会改善，只降级为"保留现状"的化妆性问题（§19.48 术语表轮处理）
const EN_RUN_RE = /[A-Za-z]{3,}(?:[ \t&'’\-–—/]+[A-Za-z]{3,}){3,}/;

/** @param {string} s 剥离 {{n}} 占位符 */
export function stripPlaceholders(s) {
  return s.replace(/\{\{\d+\}\}/g, ' ');
}

/** @param {string} s 归一化（剥占位符 + 小写 + 压空白） */
export function normalizeSeg(s) {
  return stripPlaceholders(s).toLowerCase().replace(/\s+/g, ' ').trim();
}

/**
 * @param {string} lang 目标语言码
 * @param {string} source EN 源段（占位符保护形态）
 * @param {string} value 候选译文（占位符保护形态）
 * @returns {boolean} true = 化石/低质量，应拒绝入库
 */
export function isFossil(lang, source, value) {
  if (!value) return true;
  const srcStripped = stripPlaceholders(source);
  const valStripped = stripPlaceholders(value);
  const words = srcStripped.split(/\s+/).filter((w) => /[A-Za-z]{2}/.test(w));
  // 1. 整段回显
  if (words.length >= 5 && normalizeSeg(source) === normalizeSeg(value)) return true;
  // 2. 部分翻译：源文任意连续 5 个 EN 词（合计 ≥25 字符）逐字保留在译文里
  for (let i = 0; i + 5 <= words.length; i++) {
    const gram = words.slice(i, i + 5).join(' ');
    if (gram.length >= 25 && valStripped.includes(gram)) return true;
  }
  // 3. 非拉丁文字语言：连续 ≥4 个英文词残留
  if (NON_LATIN.has(lang) && EN_RUN_RE.test(valStripped)) return true;
  return false;
}
