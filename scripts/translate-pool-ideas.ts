#!/usr/bin/env tsx
/**
 * scripts/translate-pool-ideas.ts
 *
 * 翻译 Pool Ideas 场景页（§19.46）到全部非 EN 语言：
 *   1. 结构化数据 —— src/data/pool-ideas.ts 的文本字段
 *      （navTitle/eyebrow/title/imageAlt/intro/conditions/matches[].reason/
 *       tableNote/safety/cta）→ src/data/pool-ideas.l10n.json
 *      （lang → { EN 原文 → 译文 }，消费方 src/lib/pool-ideas-l10n.ts）
 *   2. 页面外壳 —— [lang]/pool-ideas 路由的硬编码 EN 字符串
 *      （与结构化字符串同存于 l10n.json）
 *   3. 深读 MD —— src/data/pool-idea-detail/*.md（frontmatter + 正文 +
 *      表格单元格）→ src/data/pool-idea-detail-l10n/{lang}/{slug}.md
 *      （消费方 content collection 'pool-idea-detail-l10n'，getEntry id
 *       为 `{lang}/{slug}`）
 *
 * 翻译以 Google 批量端点为主（translate_a/t，~30 段/批），批量失败逐段回退
 * （translate_a/single + MyMemory，>450 字符跳过 MyMemory 防静默截断）。
 * 缓存 .cache/pool-ideas-cache.json（键 `en>{lang}::{preserved}`，幂等可重跑）。
 * 术语经占位符保护（Drop-Stitch/Felizbay/OEM/ODM/PVC/PSI/SPA/DINK/型号代码/
 * 数字+单位/链接 URL/行内代码），与 AGENTS.md i18n 规则一致：技术术语在所有
 * 语言保留原文。slug/series id/relatedGuides 等程序字段绝不翻译。
 *
 * 用法：
 *   npx tsx scripts/translate-pool-ideas.ts --dry-run   # 统计待译段，不联网不写
 *   npx tsx scripts/translate-pool-ideas.ts             # 全部语言
 *   npx tsx scripts/translate-pool-ideas.ts --lang=de   # 单语言
 */

import fs from 'node:fs';
import path from 'node:path';
import { POOL_IDEAS } from '../src/data/pool-ideas';
import { applyUnitFix } from './unit-words.mjs';
import { isFossil } from './translate-quality.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const MD_SRC_DIR = path.join(ROOT, 'src/data/pool-idea-detail');
const MD_OUT_DIR = path.join(ROOT, 'src/data/pool-idea-detail-l10n');
const L10N_FILE = path.join(ROOT, 'src/data/pool-ideas.l10n.json');
const CACHE_FILE = path.join(ROOT, '.cache/pool-ideas-cache.json');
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

// [lang]/pool-ideas 路由的硬编码 EN 外壳字符串（index + [slug] 页）
const SHELL_STRINGS = [
  'Pool Ideas',
  'Pool Ideas & Inspiration',
  'Real backyard scenarios for Felizbay drop-stitch inflatable pools — families, small spaces, gatherings, soaking, cold plunge, pets, rentals, glamping, and hospitality.',
  'Find the Right Pool for Your Life',
  "Every backyard is different. Start from your situation — family, space, or project — and we'll show you the products, sizes, and safety basics that fit.",
  'Explore this idea',
  'Round',
  'Rectangular',
  'Square SPA',
  'SPA Tub',
  'Not sure where to start?',
  'Answer three simple questions about your space and plans, and narrow the range down to the right model.',
  'Find Your Pool',
  'Shop All Pools',
  'Is this the right fit?',
  'Recommended Felizbay products',
  'Item',
  'Size (m)',
  'Wall',
  'Retail models',
  'Round Blue Pool',
  'Round Grey Pool',
  'Rectangular Pool',
  'Round SPA Tub',
  'Square / Rect SPA Tub',
  // pool-catalog 系列（详情页推荐卡渲染 name/sizeRange）
  'Classic Round Pool',
  'Rectangular / Square Pool',
  'Square / Rectangular Drop-Stitch Soaking Pool',
  'Round Drop-Stitch Soaking Pool',
  'Diameter 2.0 m – 10.0 m',
  'Diameter 1.8 m / 2.0 m / 2.3 m',
  'The table above is the factory size ladder — retail models, photos, and full specs live on each product page.',
  'Safety notes',
  'Guides & Care',
  'Read guide',
  'More pool ideas',
  'Read more',
];

const PRESERVE_PATTERNS = [
  /<br\s*\/?>/gi,
  /`[^`]*`/g,
  /\]\([^)]*\)/g, // markdown link tail ](url) — label 仍随正文翻译
  /\b[A-Z]{1,3}\d{3,8}\b/g, // 型号代码 S2005 / SR230815 / RS2018
  /\bDrop[- ]Stitch\b/gi,
  /\bFelizbay\b/g,
  /\bDINK\b/g,
  /\bOEM\b/g,
  /\bODM\b/g,
  /\bPVC\b/g,
  /\bCE\b/g,
  /\bISO\b/g,
  /\bPSI\b/g,
  /\bUV\b/g,
  /\bPDF\b/g,
  /\bSPA\b/g,
  /[\w.+-]+@[\w.-]+\.\w+/g,
  /\d+(?:[.,]\d+)?\s*(?:cm|mm|km|kg|PSI|kWh?|°C|°F|hours?|days?|minutes?|liters?|litres?|units?|tons?|%|×|m|L|g|t)(?![A-Za-z])/gi,
];

let cache: Record<string, string> = {};
let apiCalls = 0;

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
function buildBatches(items: string[], maxChars = 3800, maxItems = 30): string[][] {
  const batches: string[][] = [];
  let cur: string[] = [];
  let curLen = 0;
  for (const item of items) {
    const enc = encodeURIComponent(item).length + 3;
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

async function googleBatch(items: string[], lang: string): Promise<string[]> {
  const params = items.map((x) => `q=${encodeURIComponent(x)}`).join('&');
  const data = await fetchJson(`${GOOGLE_BATCH_URL}?client=gtx&sl=en&tl=${lang}&${params}`);
  if (!Array.isArray(data) || data.length !== items.length) throw new Error('batch shape');
  // translate_a/t 的 entry 可能是字符串（单句）或数组（多句段/多候选）——
  // 旧实现取 entry[0] 会静默截断多句段，这里完整拼接（§19.47 修复）
  return data.map((entry: unknown) =>
    Array.isArray(entry)
      ? entry.map((x: unknown) => (Array.isArray(x) ? x.join('') : String(x))).join('')
      : String(entry)
  );
}

// dict: Map<preserved, translated>；翻译缺失段。
// §19.47 加固：
//   1. 缓存预载后先剔除化石条目（MyMemory 静默部分翻译/整段回显，isFossil 判定）
//   2. 批量与逐段结果一律过质量门（isFossil），化石拒绝入库、降级下一通道
//   3. 全通道失败时恢复被剔除的原缓存值（keptFossil，绝不降级为 EN——
//      MT 栈对 Cold Plunge 类借词是确定性回显，重译不可能更好，保留现状）
//   4. 无原值可恢复的失败大声报告并计入返回值（主流程据此置非零退出码）
async function fillDict(
  dict: Map<string, string>,
  lang: string,
  allSegments: string[]
): Promise<{ pending: number; failed: number; fossilEvicted: number; keptFossil: number }> {
  let fossilEvicted = 0;
  const evicted = new Map<string, string>();
  for (const s of allSegments) {
    const v = dict.get(s);
    if (v !== undefined && isFossil(lang, s, v)) {
      dict.delete(s);
      evicted.set(s, v);
      fossilEvicted++;
    }
  }
  const pending = allSegments.filter((s) => !dict.has(s));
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
        if (typeof t === 'string' && t && !isFossil(lang, item, t)) dict.set(item, t);
      });
    }
    for (const item of batch) {
      if (dict.has(item)) continue;
      let t: string | null;
      try {
        await sleep(RATE_MS);
        t = await googleSingle(item, lang);
        apiCalls++;
        if (isFossil(lang, item, t)) t = null;
      } catch {
        apiCalls++;
        t = null;
      }
      if (!t) {
        try {
          await sleep(RATE_MS);
          t = await myMemory(item, lang);
          apiCalls++;
          if (isFossil(lang, item, t)) t = null;
        } catch {
          apiCalls++;
          t = null;
        }
      }
      if (!t) {
        const orig = evicted.get(item);
        if (orig !== undefined) {
          dict.set(item, orig);
          keptFossil++;
          keptSegs.push(item);
        } else {
          failed++;
          failedSegs.push(item);
        }
      } else dict.set(item, t);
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

// ---------- 结构化字符串收集 ----------

function collectStructured(): string[] {
  const acc = new Set<string>();
  for (const idea of POOL_IDEAS) {
    acc.add(idea.navTitle);
    acc.add(idea.eyebrow);
    acc.add(idea.title);
    if (idea.imageAlt) acc.add(idea.imageAlt);
    idea.intro.forEach((p) => acc.add(p));
    idea.conditions.forEach((c) => acc.add(c));
    idea.matches.forEach((m) => acc.add(m.reason));
    if (idea.tableNote) acc.add(idea.tableNote);
    idea.safety.forEach((s) => acc.add(s));
    acc.add(idea.cta);
  }
  return [...acc];
}

// ---------- MD 解析 / 重建 ----------

interface MdFile {
  slug: string;
  srcPath: string;
  frontmatter: { title: string; description?: string };
  bodyLines: string[]; // frontmatter 之外的原始行
}

const FM_LINE_RE = /^(title|description):\s*'(.*)'\s*$/;
const MARKER_RE = /^(\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)+)(.*)$/;
const ALIGN_RE = /^[-\s|:]+$/;

function readMdFiles(): MdFile[] {
  const files = fs
    .readdirSync(MD_SRC_DIR)
    .filter((f) => f.endsWith('.md'))
    .sort();
  return files.map((f) => {
    const srcPath = path.join(MD_SRC_DIR, f);
    const raw = fs.readFileSync(srcPath, 'utf8');
    const lines = raw.split('\n');
    const frontmatter: { title: string; description?: string } = { title: '' };
    let i = 0;
    if (lines[0]?.trim() === '---') {
      i = 1;
      while (i < lines.length && lines[i].trim() !== '---') {
        const m = lines[i].match(FM_LINE_RE);
        if (m) {
          if (m[1] === 'title') frontmatter.title = m[2];
          else frontmatter.description = m[2];
        }
        i++;
      }
      i++; // 跳过闭合 ---
    }
    return { slug: f.replace(/\.md$/, ''), srcPath, frontmatter, bodyLines: lines.slice(i) };
  });
}

// 提取一条 MD 行的可译段（null = 整行保持原样）
function lineSegment(line: string): { prefix: string; text: string } | { table: string[] } | null {
  if (!line.trim()) return null;
  if (line.trim().startsWith('|')) {
    const cells = line.split('|');
    const translatable = cells.some(
      (cell, idx) => idx > 0 && idx < cells.length - 1 && /[A-Za-z]{3}/.test(cell) && !ALIGN_RE.test(cell)
    );
    return translatable ? { table: cells } : null;
  }
  const m = line.match(MARKER_RE);
  const rest = m ? m[2] : line;
  if (!/[A-Za-z]{3}/.test(rest)) return null; // 纯符号/数字行
  return { prefix: m ? m[1] : '', text: rest };
}

function collectMdSegments(files: MdFile[]): string[] {
  const acc = new Set<string>();
  for (const f of files) {
    if (f.frontmatter.title) acc.add(f.frontmatter.title);
    if (f.frontmatter.description) acc.add(f.frontmatter.description);
    for (const line of f.bodyLines) {
      const seg = lineSegment(line);
      if (!seg) continue;
      if ('table' in seg) {
        seg.table.forEach((cell, idx) => {
          if (idx === 0 || idx === seg.table.length - 1) return;
          const t = cell.trim();
          if (t && /[A-Za-z]{3}/.test(t) && !ALIGN_RE.test(t)) acc.add(t);
        });
      } else {
        acc.add(seg.text);
      }
    }
  }
  return [...acc];
}

// 用 dict 重建一行的译文
function trLine(line: string, tr: (s: string) => string): string {
  const seg = lineSegment(line);
  if (!seg) return line;
  if ('table' in seg) {
    return seg.table
      .map((cell, idx) => {
        if (idx === 0 || idx === seg.table.length - 1) return cell;
        const t = cell.trim();
        if (!t || !/[A-Za-z]{3}/.test(t) || ALIGN_RE.test(t)) return cell;
        const lead = cell.match(/^\s*/)![0];
        const trail = cell.match(/\s*$/)![0];
        return lead + tr(t) + trail;
      })
      .join('|');
  }
  return seg.prefix + tr(seg.text);
}

function writeMdForLang(file: MdFile, lang: string, tr: (s: string) => string): void {
  const fmTitle = file.frontmatter.title ? tr(file.frontmatter.title) : file.frontmatter.title;
  const fmDesc = file.frontmatter.description ? tr(file.frontmatter.description) : file.frontmatter.description;
  const out: string[] = ['---', `title: ${JSON.stringify(fmTitle)}`];
  if (fmDesc !== undefined) out.push(`description: ${JSON.stringify(fmDesc)}`);
  out.push('---', '');
  for (const line of file.bodyLines) out.push(trLine(line, tr));
  const dst = path.join(MD_OUT_DIR, lang, `${file.slug}.md`);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(
    dst,
    out
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trimEnd() + '\n',
    'utf8'
  );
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

  const mdFiles = readMdFiles();
  const structured = collectStructured();
  const mdSegs = collectMdSegments(mdFiles);
  const shell = SHELL_STRINGS;
  const all = [...new Set([...structured, ...shell, ...mdSegs])].map(mkSeg);
  const allPreserved = all.map((s) => s.preserved);

  console.log(
    `EN source: ${all.length} unique segments (structured=${structured.length} shell=${shell.length} md=${mdSegs.length}) × ${targets.length} languages, ${mdFiles.length} MD files`
  );

  if (dryRun) {
    all.slice(0, 8).forEach((s) => console.log('  e.g. ' + JSON.stringify(s.raw.slice(0, 70))));
    return;
  }

  loadCache();

  const l10n: Record<string, Record<string, string>> = fs.existsSync(L10N_FILE)
    ? JSON.parse(fs.readFileSync(L10N_FILE, 'utf8'))
    : {};

  let totalFailed = 0;

  for (const lang of targets) {
    const dict = new Map<string, string>();
    const pfx = `en>${lang}::`;
    for (const [k, v] of Object.entries(cache)) {
      if (k.startsWith(pfx)) dict.set(k.slice(pfx.length), v);
    }
    const cachePreloaded = dict.size;
    const { pending, failed, fossilEvicted, keptFossil } = await fillDict(dict, lang, allPreserved);
    totalFailed += failed;
    for (const [k, v] of dict.entries()) cache[`${pfx}${k}`] = v;
    saveCache();

    const dictMisses: string[] = [];
    // §19.47：unprotect 之后做单位词修复（"48 hours" 在占位符内被整体保护，
    // 翻译通道不触碰，还原后替换为目标语言单位词，数字不动）
    const tr = (raw: string): string => {
      const { out, map } = protect(raw);
      const t = dict.get(out);
      if (t === undefined) {
        dictMisses.push(raw);
        return raw;
      }
      return applyUnitFix(lang, unprotect(t, map));
    };

    // 3. MD 深读文件
    for (const f of mdFiles) writeMdForLang(f, lang, tr);

    // 1+2. l10n.json（结构化 + 外壳，存未保护的 EN 原文 → 译文）
    const langDict: Record<string, string> = {};
    for (const raw of [...new Set([...structured, ...shell])]) {
      const t = tr(raw);
      if (t !== raw) langDict[raw] = t;
    }
    l10n[lang] = sortDeep(langDict);
    fs.writeFileSync(L10N_FILE, JSON.stringify(l10n, null, 1) + '\n', 'utf8');

    const untranslated = allPreserved.filter((s) => !dict.has(s)).length;
    if (dictMisses.length > 0) {
      console.warn(`  !! ${lang}: ${dictMisses.length} dict misses rendered as EN (samples):`);
      dictMisses.slice(0, 5).forEach((s) => console.warn(`     ${JSON.stringify(s.slice(0, 90))}`));
    }
    console.log(
      `  ${lang}: md=${mdFiles.length} l10nKeys=${Object.keys(langDict).length} (cache=${cachePreloaded} new=${pending - failed} failed=${failed} fossilEvicted=${fossilEvicted} keptFossil=${keptFossil}${untranslated > 0 ? ` untranslatedEN=${untranslated}` : ''})`
    );
  }

  console.log(`done. apiCalls=${apiCalls} totalFailed=${totalFailed}`);
  if (totalFailed > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
