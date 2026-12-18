// Fill the remaining product-detail dictionaries for one product:
//   - src/data/product-page-content.l10n.json  (PDP assurance / fit / setup / support)
//   - src/data/product-fields.l10n.json        (definition / audience / ai_comparison / use cases)
//   - src/data/product-strings.l10n.json       (spec labels/values, gallery alts, safety rules)
//   - src/lib/product-l10n.ts                  (product card title + summary)
//
// Source of truth: the EN records in src/data/products.ts,
// src/data/product-page-content.ts and the product MDX frontmatter.
//
// Usage:
//   npx tsx scripts/translate-product-details.ts --report
//   npx tsx scripts/translate-product-details.ts --product=drop-stitch-dog-pool --lang=de
//   npx tsx scripts/translate-product-details.ts --product=drop-stitch-dog-pool
//
// Providers: Google first (reachable from CI runners), MyMemory fallback.
// MyMemory's free daily quota is per IP; the script exits with code 2 when it
// runs out, and resuming later only fetches the strings still missing.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import { PRODUCT_PAGE_DETAILS } from '../src/data/product-page-content';
import { products } from '../src/data/products';
import { poolAccessories } from '../src/data/pool-catalog';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGE_L10N = path.join(ROOT, 'src/data/product-page-content.l10n.json');
const FIELDS_L10N = path.join(ROOT, 'src/data/product-fields.l10n.json');
const STRINGS_L10N = path.join(ROOT, 'src/data/product-strings.l10n.json');
const FAQ_L10N = path.join(ROOT, 'src/data/faq.l10n.json');
const PRODUCT_L10N_TS = path.join(ROOT, 'src/lib/product-l10n.ts');
const MDX_L10N_JSON = path.join(ROOT, 'src/data/product-mdx.l10n.json');
const CACHE_PATH = path.join(ROOT, '.cache/product-details-cache.json');
const MDX_DIR = path.join(ROOT, 'src/content/products');
const GOOGLE_URL = 'https://translate.googleapis.com/translate_a/single';
const MYMEMORY_URL = 'https://api.mymemory.translated.net/get';
const RATE_MS = 1100;

const PRESERVE = [
  /\bDrop[- ]Stitch\b/gi,
  /\bFelizbay\b/g,
  /\bFOB\b/g,
  /\bOEM\/ODM\b/g,
  /\bOEM\b/g,
  /\bODM\b/g,
  /\bSKU\b/g,
  /\bMOQ\b/g,
  /\bPSI\b/g,
  /\bPVC\b/g,
  /\bEVA\b/g,
  /\bUV\b/g,
  /\bCE\b/g,
  /\b20GP\b/g,
  /\b40HQ\b/g,
  /\b[A-Z]{1,3}\d{3,8}\b/g,
  /\b\d+(?:[.,]\d+)?\s?(?:mm|cm|kg|m|L|lbs|pcs|dtex|PSI|hours|days)\b/g,
  /\b\d+(?:[.,]\d+)?\s?[–-]\s?\d+(?:[.,]\d+)?\s?(?:mm|cm|kg|m|L|hours|days|PSI)\b/g,
  /\$\d+(?:[.,]\d+)?/g,
];

let cache: Record<string, string> = {};
let apiCalls = 0;
let cacheHits = 0;
let googleFailStreak = 0;
let googleDownUntil = 0;

function loadJson(file: string): Record<string, Record<string, string>> {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function saveJson(file: string, data: Record<string, unknown>): void {
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

function loadCache(): void {
  try {
    cache = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
  } catch {
    cache = {};
  }
}

function saveCache(): void {
  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2), 'utf8');
}

function clean(text: string): string {
  return text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
}

function preserveTerms(text: string): { text: string; placeholders: string[] } {
  const placeholders: string[] = [];
  let out = text;
  for (const pattern of PRESERVE) {
    out = out.replace(pattern, (match) => {
      const ph = `__PH${placeholders.length}__`;
      placeholders.push(match);
      return ph;
    });
  }
  return { text: out, placeholders };
}

function restoreTerms(text: string, placeholders: string[]): string {
  let out = text;
  for (let i = placeholders.length - 1; i >= 0; i--) {
    out = out.replace(new RegExp(`__PH${i}__`, 'g'), placeholders[i]);
  }
  return out;
}

async function translateText(text: string, lang: string): Promise<string | null> {
  const ck = `${lang}::${text}`;
  if (cache[ck] && cache[ck] !== text) {
    cacheHits++;
    return cache[ck];
  }
  const { text: preserved, placeholders } = preserveTerms(text);

  if (Date.now() >= googleDownUntil) {
    try {
      const url = `${GOOGLE_URL}?client=gtx&sl=en&tl=${lang}&dt=t&q=${encodeURIComponent(preserved)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      const data = await res.json();
      if (Array.isArray(data) && data[0]) {
        const out = clean(data[0].map((seg: string[]) => seg[0]).join(''));
        if (out && out !== preserved) {
          const done = restoreTerms(out, placeholders);
          if (done !== text && !(/[A-Za-z]/.test(done) && done.toUpperCase() === done && /[a-z]/.test(preserved))) {
            googleFailStreak = 0;
            cache[ck] = done;
            apiCalls++;
            saveCache();
            return done;
          }
        }
      }
    } catch {
      googleFailStreak++;
      if (googleFailStreak >= 3) {
        googleDownUntil = Date.now() + 15 * 60 * 1000;
        console.log('  [circuit] Google unreachable, skipping it for 15 min');
      }
    }
  }

  const email = process.env.MM_DE || 'translate@felizbay.com';
  const url = `${MYMEMORY_URL}?q=${encodeURIComponent(preserved)}&langpair=en|${lang}&de=${encodeURIComponent(email)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (res.status === 429) {
    console.log('  [quota] HTTP 429 — stopping, cache saved');
    saveCache();
    process.exit(2);
  }
  const data = await res.json();
  if (data.responseStatus !== 200 || !data.responseData?.translatedText) {
    console.log(`  [skip] MyMemory responseStatus=${data.responseStatus}`);
    return null;
  }
  let out = clean(data.responseData.translatedText);
  if (/MYMEMORY WARNING|ALL AVAILABLE FREE TRANSLATIONS/i.test(out)) {
    console.log('  [quota] daily quota exhausted — stopping, cache saved');
    saveCache();
    process.exit(2);
  }
  if (!out || out === preserved) return null;
  out = restoreTerms(out, placeholders);
  // Check the restored text: placeholders contain Latin letters and would
  // otherwise trip the all-caps guard for scripts without letter case (ar/th/he).
  if (out === text) return null;
  if (/[A-Za-z]/.test(out) && out.toUpperCase() === out && /[a-z]/.test(preserved)) return null;
  cache[ck] = out;
  apiCalls++;
  saveCache();
  return out;
}

function collectStrings(value: unknown, out: Set<string>): void {
  if (typeof value === 'string') {
    const s = value.trim();
    // UI keys (product.assuranceIncluded, …), internal hrefs (/guides/) and
    // pure symbols are rendered through other dictionaries or stay as-is.
    if (s && !s.startsWith('product.') && !s.startsWith('/') && !/^[^\p{L}\p{N}]+$/u.test(s)) out.add(s);
  } else if (Array.isArray(value)) {
    value.forEach((v) => collectStrings(v, out));
  } else if (value && typeof value === 'object') {
    Object.values(value as Record<string, unknown>).forEach((v) => collectStrings(v, out));
  }
}

function mdxFrontmatter(slug: string): Record<string, unknown> {
  const file = path.join(MDX_DIR, `${slug}.mdx`);
  if (!fs.existsSync(file)) return {};
  return matter(fs.readFileSync(file, 'utf8')).data as Record<string, unknown>;
}

function ensureEntry(
  file: string,
  dict: Record<string, Record<string, string>>,
  lang: string,
  key: string,
  value: string
): void {
  dict[lang] = dict[lang] || {};
  dict[lang][key] = value;
  saveJson(file, dict);
}

/** Insert `'<slug>': '<value>'` into a titled section of product-l10n.ts. */
function insertProductL10n(lang: string, section: 'titles' | 'summaries', slug: string, value: string): boolean {
  let src = fs.readFileSync(PRODUCT_L10N_TS, 'utf8');
  const langIdx = src.indexOf(`\n  ${lang}: {`);
  if (langIdx === -1) return false;
  const langEnd = src.indexOf('\n  },', langIdx);
  if (langEnd === -1) return false;
  const sectionIdx = src.indexOf(`    ${section}: {`, langIdx);
  if (sectionIdx === -1 || sectionIdx > langEnd) return false;
  const end = src.indexOf('    },', sectionIdx);
  if (end === -1) return false;
  // Scope the duplicate check to this section: a title entry must not block
  // the matching summary insertion in the same language block.
  if (src.slice(sectionIdx, end).includes(`'${slug}':`)) return false;
  const escaped = value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const entry = section === 'titles' ? `      '${slug}': '${escaped}',\n` : `      '${slug}':\n        '${escaped}',\n`;
  src = src.slice(0, end) + entry + src.slice(end);
  fs.writeFileSync(PRODUCT_L10N_TS, src, 'utf8');
  return true;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const flag = (name: string): string | null => {
    const found = args.find((a) => a.startsWith(`--${name}=`));
    return found ? found.split('=')[1] : null;
  };
  const REPORT = args.includes('--report');
  const slug = flag('product') || 'drop-stitch-dog-pool';
  const pageDict = loadJson(PAGE_L10N);
  const fieldDict = loadJson(FIELDS_L10N);
  const stringDict = loadJson(STRINGS_L10N);
  const faqDict = loadJson(FAQ_L10N);
  const langs = Object.keys(pageDict);
  const onlyLang = flag('lang');
  const targets = onlyLang ? [onlyLang] : langs;

  const rec = products.find((p) => p.id === slug);
  if (!rec) {
    console.error(`Unknown product '${slug}'`);
    process.exit(1);
  }
  const fm = mdxFrontmatter(slug);

  const pageStrings = new Set<string>();
  if (PRODUCT_PAGE_DETAILS[slug]) collectStrings(PRODUCT_PAGE_DETAILS[slug], pageStrings);

  const fieldStrings = new Set<string>();
  for (const key of ['definition', 'audience', 'ai_comparison']) {
    const v = (rec as unknown as Record<string, unknown>)[key];
    if (typeof v === 'string') fieldStrings.add(v);
  }
  if (Array.isArray(rec.ai_use_cases)) rec.ai_use_cases.forEach((u) => fieldStrings.add(u));

  const stringStrings = new Set<string>();
  if (Array.isArray(rec.safety_rules)) rec.safety_rules.forEach((s) => stringStrings.add(s));
  const specs = Array.isArray(fm.specs) ? (fm.specs as Array<{ label: string; value: string }>) : [];
  for (const spec of specs) {
    stringStrings.add(spec.label);
    stringStrings.add(String(spec.value));
  }
  const gallery = Array.isArray(fm.gallery) ? (fm.gallery as Array<{ alt?: string }>) : [];
  for (const g of gallery) if (g.alt) stringStrings.add(g.alt);
  for (const acc of poolAccessories) {
    stringStrings.add(acc.name);
    stringStrings.add(acc.spec);
  }

  const faqStrings = new Set<string>();
  if (Array.isArray(rec.ai_faq)) {
    for (const item of rec.ai_faq) {
      faqStrings.add(item.q);
      faqStrings.add(item.a);
    }
  }

  const title = String(fm.title || rec.name);
  const summary = String(fm.summary || rec.desc || '');

  // Apply a hand-translated review pack (no network): JSON of the shape
  // { "lang": "de", "page": { "<EN>": "<DE>" }, "fields": {…}, "strings": {…} }.
  // Existing entries are never overwritten, so reviewed translations win.
  const applyPack = flag('apply-pack');
  if (applyPack) {
    const pack = JSON.parse(fs.readFileSync(path.resolve(ROOT, applyPack), 'utf8')) as {
      lang: string;
      page?: Record<string, string>;
      fields?: Record<string, string>;
      strings?: Record<string, string>;
      faq?: Record<string, string>;
    };
    const lang = pack.lang;
    let applied = 0;
    const put = (file: string, dict: Record<string, Record<string, string>>, entries?: Record<string, string>) => {
      for (const [en, tr] of Object.entries(entries || {})) {
        if ((dict[lang] || {})[en]) continue;
        ensureEntry(file, dict, lang, en, tr);
        applied++;
      }
    };
    put(PAGE_L10N, pageDict, pack.page);
    put(FIELDS_L10N, fieldDict, pack.fields);
    put(STRINGS_L10N, stringDict, pack.strings);
    put(FAQ_L10N, faqDict, pack.faq);
    console.log(`[product-details] applied ${applied} hand translation(s) for ${lang}`);
    return;
  }

  // Offline seeding: reuse already-translated MDX blocks for the product card
  // (heading -> title, first intro sentence -> summary), so newly localized
  // products do not keep an English card while the detail pipeline waits for
  // translation quota.
  if (args.includes('--seed-cards')) {
    const mdxL10n = JSON.parse(fs.readFileSync(MDX_L10N_JSON, 'utf8')) as Record<string, Record<string, string>>;
    const body = matter(fs.readFileSync(path.join(MDX_DIR, `${slug}.mdx`), 'utf8')).content.trim();
    const blocks = body
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);
    const headingKey = `## ${title}`;
    const introKey = blocks.find((b) => !b.startsWith('#') && !b.startsWith('-'));
    const firstSentence = (text: string): string => {
      const match = text.match(/^[\s\S]*?[.!?。！？](?=\s|$)/);
      return (match ? match[0] : text).trim();
    };
    let seeded = 0;
    for (const lang of targets) {
      const dict = mdxL10n[lang] || {};
      const heading = dict[headingKey];
      const intro = introKey ? dict[introKey] : undefined;
      const cardTitle = heading ? heading.replace(/^#+\s*/, '').trim() : null;
      const cardSummary = intro ? firstSentence(intro) : null;
      if (cardTitle && insertProductL10n(lang, 'titles', slug, cardTitle)) seeded++;
      if (cardSummary && insertProductL10n(lang, 'summaries', slug, cardSummary)) seeded++;
    }
    console.log(`[product-details] seeded ${seeded} card field(s) from MDX translations`);
    return;
  }

  const report = (lang: string): string => {
    const page = [...pageStrings].filter((s) => !(pageDict[lang] || {})[s]).length;
    const fields = [...fieldStrings].filter((s) => !(fieldDict[lang] || {})[s]).length;
    const strings = [...stringStrings].filter((s) => !(stringDict[lang] || {})[s]).length;
    const faq = [...faqStrings].filter((s) => !(faqDict[lang] || {})[s]).length;
    const l10n = fs.readFileSync(PRODUCT_L10N_TS, 'utf8');
    const block = l10n.slice(l10n.indexOf(`\n  ${lang}: {`), l10n.indexOf('\n  },', l10n.indexOf(`\n  ${lang}: {`)));
    const hasTitle = block.includes(`'${slug}':`);
    return `${lang}: page=${page}/${pageStrings.size} fields=${fields}/${fieldStrings.size} strings=${strings}/${stringStrings.size} faq=${faq}/${faqStrings.size} card=${hasTitle ? 'ok' : 'missing'}`;
  };

  if (REPORT) {
    console.log(`[product-details] ${slug}`);
    for (const lang of targets) console.log('  ' + report(lang));
    return;
  }

  loadCache();

  for (const lang of targets) {
    const missingPage = [...pageStrings].filter((s) => !(pageDict[lang] || {})[s]);
    const missingFields = [...fieldStrings].filter((s) => !(fieldDict[lang] || {})[s]);
    const missingStrings = [...stringStrings].filter((s) => !(stringDict[lang] || {})[s]);
    const missingFaq = [...faqStrings].filter((s) => !(faqDict[lang] || {})[s]);
    console.log(
      `\n--- ${lang}: page=${missingPage.length} fields=${missingFields.length} strings=${missingStrings.length} faq=${missingFaq.length} ---`
    );

    for (const text of missingPage) {
      process.stdout.write('  page...');
      const t = await translateText(text, lang);
      if (t) {
        ensureEntry(PAGE_L10N, pageDict, lang, text, t);
        console.log(' OK');
      } else {
        console.log(' skipped');
      }
      await new Promise((r) => setTimeout(r, RATE_MS));
    }
    for (const text of missingFields) {
      process.stdout.write('  field...');
      const t = await translateText(text, lang);
      if (t) {
        ensureEntry(FIELDS_L10N, fieldDict, lang, text, t);
        console.log(' OK');
      } else {
        console.log(' skipped');
      }
      await new Promise((r) => setTimeout(r, RATE_MS));
    }
    for (const text of missingStrings) {
      process.stdout.write('  string...');
      const t = await translateText(text, lang);
      if (t) {
        ensureEntry(STRINGS_L10N, stringDict, lang, text, t);
        console.log(' OK');
      } else {
        console.log(' skipped');
      }
      await new Promise((r) => setTimeout(r, RATE_MS));
    }
    for (const text of missingFaq) {
      process.stdout.write('  faq...');
      const t = await translateText(text, lang);
      if (t) {
        ensureEntry(FAQ_L10N, faqDict, lang, text, t);
        console.log(' OK');
      } else {
        console.log(' skipped');
      }
      await new Promise((r) => setTimeout(r, RATE_MS));
    }

    if (insertProductL10n(lang, 'titles', slug, title)) console.log('  card title added');
    if (summary && insertProductL10n(lang, 'summaries', slug, summary)) console.log('  card summary added');
  }

  console.log(`\n[product-details] done — API calls ${apiCalls}, cache hits ${cacheHits}`);
}

main().catch((error) => {
  console.error(error);
  saveCache();
  process.exit(1);
});
