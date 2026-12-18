// Fill missing product MDX body blocks in src/data/product-mdx.l10n.json.
// English source: src/content/products/*.mdx body (frontmatter stripped),
// split into blank-line separated blocks. A block is translated once per
// language and cached in .cache/product-mdx-cache.json, so re-runs only fetch
// what is still missing (e.g. after a new product MDX is added).
//
// Usage:
//   node scripts/translate-product-mdx.mjs                 # every product, every lang
//   node scripts/translate-product-mdx.mjs --lang=de
//   node scripts/translate-product-mdx.mjs --product=drop-stitch-dog-pool
//
// Provider: MyMemory (Google's translate endpoints are unreachable from some
// regions). Exits with code 2 when the daily quota is exhausted; the cache is
// saved, so a later run resumes where it stopped.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MDX_DIR = path.join(ROOT, 'src/content/products');
const DICT_PATH = path.join(ROOT, 'src/data/product-mdx.l10n.json');
const CACHE_PATH = path.join(ROOT, '.cache/product-mdx-cache.json');
const MYMEMORY_URL = 'https://api.mymemory.translated.net/get';
const GOOGLE_URL = 'https://translate.googleapis.com/translate_a/single';
const RATE_MS = 1100;

// Technical terms / units that MT must not translate or split.
const PRESERVE_PATTERNS = [
  /\bDrop[- ]Stitch\b/gi,
  /\bFelizbay\b/g,
  /\bFOB\b/g,
  /\bOEM\/ODM\b/g,
  /\bOEM\b/g,
  /\bODM\b/g,
  /\bSKU\b/g,
  /\bMOQ\b/g,
  /\bISO\b/g,
  /\bPSI\b/g,
  /\bCE\b/g,
  /\bUV\b/g,
  /\bEVA\b/g,
  /\bPVC\b/g,
  /\bCNC\b/g,
  /\b20GP\b/g,
  /\b40HQ\b/g,
  /\bAQHB\b/g,
  /\bAQMT\b/g,
  /\bAQDRB\b/g,
  /\b\d+(?:[.,]\d+)?\s?(?:mm|cm|kg|m|L|lbs|persons|pcs|dtex)\b/g,
  /\b\d+(?:[.,]\d+)?\s?[–-]\s?\d+(?:[.,]\d+)?\s?(?:PSI|mm|cm|kg|m|L|hours|days)\b/g,
  /\$\d+(?:[.,]\d+)?/g,
  /\b\d+GP\b/g,
];

let cache = {};
let apiCalls = 0;
let cacheHits = 0;
let googleFailStreak = 0;
let googleDownUntil = 0;

function loadJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

function saveCache() {
  fs.mkdirSync(path.dirname(CACHE_PATH), { recursive: true });
  fs.writeFileSync(CACHE_PATH, JSON.stringify(cache, null, 2), 'utf8');
}

function clean(text) {
  return text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
}

function preserveTerms(text) {
  const placeholders = [];
  let result = text;
  for (const pattern of PRESERVE_PATTERNS) {
    result = result.replace(pattern, (match) => {
      const ph = `__PH${placeholders.length}__`;
      placeholders.push(match);
      return ph;
    });
  }
  return { text: result, placeholders };
}

function restoreTerms(text, placeholders) {
  let result = text;
  for (let i = placeholders.length - 1; i >= 0; i--) {
    result = result.replace(new RegExp(`__PH${i}__`, 'g'), placeholders[i]);
  }
  return result;
}

async function translateBlock(block, lang) {
  const ck = `${lang}::${block}`;
  if (cache[ck] && cache[ck] !== block) {
    cacheHits++;
    return cache[ck];
  }
  const { text: preserved, placeholders } = preserveTerms(block);

  // 1) Google (reachable from CI runners; often blocked from mainland China).
  if (Date.now() >= googleDownUntil) {
    try {
      const url = `${GOOGLE_URL}?client=gtx&sl=en&tl=${lang}&dt=t&q=${encodeURIComponent(preserved)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      const data = await res.json();
      if (Array.isArray(data) && data[0]) {
        const out = clean(data[0].map((seg) => seg[0]).join(''));
        if (out && out !== preserved) {
          const done = restoreTerms(out, placeholders);
          if (done !== block && !(/[A-Za-z]/.test(done) && done.toUpperCase() === done && /[a-z]/.test(preserved))) {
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

  // 2) MyMemory (free daily quota per IP; exits with code 2 when exhausted).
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
  if (out === block) return null;
  if (/[A-Za-z]/.test(out) && out.toUpperCase() === out && /[a-z]/.test(preserved)) return null;
  cache[ck] = out;
  apiCalls++;
  saveCache();
  return out;
}

function bodyBlocks(mdx) {
  const match = mdx.match(/---\n[\s\S]*?\n---\n([\s\S]*)/);
  if (!match) return [];
  return match[1]
    .trim()
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean);
}

async function main() {
  const dict = loadJson(DICT_PATH, {});
  const langs = Object.keys(dict);
  const langFlag = process.argv.find((a) => a.startsWith('--lang='));
  const productFlag = process.argv.find((a) => a.startsWith('--product='));
  const onlyLang = langFlag ? langFlag.split('=')[1] : null;
  const onlyProduct = productFlag ? productFlag.split('=')[1] : null;
  const targets = onlyLang ? [onlyLang] : langs;
  if (onlyLang && !langs.includes(onlyLang)) {
    console.error(`Unknown lang '${onlyLang}'. Available: ${langs.join(', ')}`);
    process.exit(1);
  }

  const files = fs
    .readdirSync(MDX_DIR)
    .filter((f) => f.endsWith('.mdx'))
    .filter((f) => (onlyProduct ? f === `${onlyProduct}.mdx` : true))
    .sort();
  const blocks = [];
  for (const file of files) {
    const mdx = fs.readFileSync(path.join(MDX_DIR, file), 'utf8');
    for (const block of bodyBlocks(mdx)) blocks.push({ file, block });
  }
  console.log(`[mdx-l10n] ${files.length} product(s), ${blocks.length} source blocks, ${targets.length} lang(s)`);

  cache = loadJson(CACHE_PATH, {});

  for (const lang of targets) {
    const langDict = dict[lang] || (dict[lang] = {});
    const missing = blocks.filter(({ block }) => !langDict[block]);
    if (missing.length === 0) {
      console.log(`  ${lang}: up to date`);
      continue;
    }
    let added = 0;
    for (const { file, block } of missing) {
      process.stdout.write(`  ${lang}: ${file}...`);
      let out = null;
      try {
        out = await translateBlock(block, lang);
      } catch (error) {
        console.log(` network error (${error.message}), retrying next block`);
      }
      if (out) {
        langDict[block] = out;
        added++;
        fs.writeFileSync(DICT_PATH, JSON.stringify(dict, null, 2) + '\n', 'utf8');
        console.log(' OK');
      } else {
        console.log(' skipped (will retry on next run)');
      }
      await new Promise((r) => setTimeout(r, RATE_MS));
    }
    if (added > 0) {
      fs.writeFileSync(DICT_PATH, JSON.stringify(dict, null, 2) + '\n', 'utf8');
    }
    console.log(`  ${lang}: ${added}/${missing.length} blocks added`);
  }

  console.log(`[mdx-l10n] done — API calls: ${apiCalls}, cache hits: ${cacheHits}`);
}

main().catch((error) => {
  console.error(error);
  saveCache();
  process.exit(1);
});
