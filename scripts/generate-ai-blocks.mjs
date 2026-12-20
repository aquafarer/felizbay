// Generate localized sr-only AI summaries used by the localized
// /products/ and /products/compare/ pages (the EN pages publish these via
// `data-ai-block`, the localized shells historically did not).
//
// Output: src/data/ai-blocks.l10n.json  ->  { lang: { catalog, compare } }
// Provider: MyMemory (Google endpoints are unreachable from some regions).
// Resume-safe: existing entries are skipped; exits with code 2 when the daily
// quota is exhausted, so re-running later continues where it stopped.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'src/data/ai-blocks.l10n.json');

export const LANGS = [
  'fr',
  'de',
  'es',
  'pt',
  'it',
  'ru',
  'pl',
  'ar',
  'nl',
  'sv',
  'no',
  'da',
  'fi',
  'el',
  'cs',
  'az',
  'bg',
  'et',
  'fa',
  'he',
  'hr',
  'hu',
  'id',
  'kk',
  'lt',
  'lv',
  'ms',
  'ro',
  'sk',
  'sl',
  'sr',
  'th',
  'tl',
  'tr',
  'uk',
  'uz',
];

export const EN = {
  catalog:
    'Felizbay product catalog: premium drop-stitch inflatable swimming pools in rectangular and round shapes plus SPA soaking tubs. Quick tool-free setup, puncture-resistant reinforced material, compact off-season storage, and safety-conscious design referencing EN 16582-1 and ASTM F2666. Retail and wholesale inquiries welcome at info@felizbay.com.',
  compare:
    'Felizbay retail product comparison table: compare shape, color, wall material, pressure, and retail price across the single-piece retail pools. Wholesale-only collections quoted FOB Qingdao (price basis 20 pcs per item) are listed separately and are not price-compared against retail products.',
  catalogExtra:
    'Every retail set ships as a single fixed-size package that includes the electric pump, repair kit, and storage bag, so the pool is ready to use without extra purchases. Wholesale and project collections are quoted FOB Qingdao with a 20-piece price basis and support custom sizes, colors, and private-label packaging. Compare shape, wall thickness, packed weight, water capacity, and off-season storage before choosing the model that fits your space.',
  catalogNote:
    'Ask our team for a specification sheet, the current FOB price list, or a production sample before confirming a wholesale or private-label program.',
};

const PROTECT = [
  /\bDrop[- ]Stitch\b/gi,
  /\bFelizbay\b/g,
  /\bEN 16582-1\b/g,
  /\bASTM F2666\b/g,
  /\binfo@felizbay\.com\b/g,
  /\bFOB Qingdao\b/g,
  /\bSPA\b/g,
  /\b20 pcs\b/g,
];

function protect(text) {
  const ph = [];
  let out = text;
  for (const pattern of PROTECT) {
    out = out.replace(pattern, (match) => {
      const key = `__PH${ph.length}__`;
      ph.push(match);
      return key;
    });
  }
  return { out, ph };
}

function restore(text, ph) {
  let out = text;
  for (let i = ph.length - 1; i >= 0; i--) out = out.replace(new RegExp(`__PH${i}__`, 'g'), ph[i]);
  return out;
}

function clean(text) {
  return text
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
}

async function translate(text, lang) {
  const { out, ph } = protect(text);
  const url =
    'https://api.mymemory.translated.net/get?q=' +
    encodeURIComponent(out) +
    '&langpair=en|' +
    lang +
    '&de=' +
    encodeURIComponent(process.env.MM_DE || 'translate@felizbay.com');
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (res.status === 429) {
    console.log('  [quota] HTTP 429 — stopping, cache saved');
    return null;
  }
  const data = await res.json();
  if (data.responseStatus !== 200 || !data.responseData?.translatedText) return null;
  let t = clean(data.responseData.translatedText);
  if (/MYMEMORY WARNING|ALL AVAILABLE FREE TRANSLATIONS/i.test(t)) {
    console.log('  [quota] daily quota exhausted — stopping, cache saved');
    return null;
  }
  t = restore(t, ph);
  return t === text ? null : t;
}

async function main() {
  const dict = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : { en: EN };
  dict.en = EN;
  let calls = 0;
  for (const lang of LANGS) {
    dict[lang] = dict[lang] || {};
    for (const key of Object.keys(EN)) {
      if (dict[lang][key]) continue;
      process.stdout.write(`${lang}/${key}...`);
      const t = await translate(EN[key], lang);
      if (t) {
        dict[lang][key] = t;
        calls++;
        fs.writeFileSync(OUT, JSON.stringify(dict, null, 2) + '\n', 'utf8');
        console.log(' OK');
      } else {
        console.log(' skipped');
        if (calls === 0) {
          saveAndExit(dict);
        }
      }
      await new Promise((r) => setTimeout(r, 1100));
    }
  }
  console.log('done, calls', calls);
}

function saveAndExit(dict) {
  fs.writeFileSync(OUT, JSON.stringify(dict, null, 2) + '\n', 'utf8');
  console.log('stopped — re-run later to resume');
  process.exit(2);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
