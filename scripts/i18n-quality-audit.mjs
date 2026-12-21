#!/usr/bin/env node
/**
 * i18n quality audit — UI key parity, hreflang coverage and SKU invariance.
 *
 * Complements scripts/check-translations.mjs (which gates page/product gaps):
 * this report is a quality baseline, not a build gate unless --fail is passed.
 *
 * Usage:
 *   node scripts/i18n-quality-audit.mjs
 *   node scripts/i18n-quality-audit.mjs --json
 *   node scripts/i18n-quality-audit.mjs --fail
 */
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const args = process.argv.slice(2);
const jsonOnly = args.includes('--json');
const shouldFail = args.includes('--fail');
const errors = [];

function read(relative) {
  try {
    return readFileSync(path.join(ROOT, relative), 'utf8');
  } catch {
    return '';
  }
}

function locales() {
  const yaml = read('src/data/site/languages.yaml');
  const codes = [...yaml.matchAll(/locale:\s*(\w+)/g)].map((match) => match[1].toLowerCase());
  const enabled = [...yaml.matchAll(/enabled:\s*(true|false)/g)].map((match) => match[1] === 'true');
  return codes.filter((_, index) => enabled[index]);
}

function keysOf(locale) {
  const source = read(`src/i18n/generated/ui/${locale}.ts`);
  const match = /export default (\{[\s\S]*\});?\s*$/.exec(source);
  if (!match) return null;
  try {
    return new Set(Object.keys(JSON.parse(match[1])));
  } catch {
    return null;
  }
}

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else if (entry.endsWith('.html')) files.push(full);
  }
  return files;
}

const report = { generatedAt: new Date().toISOString(), locales: [], hreflang: {}, skuMismatches: [] };
const allLocales = locales();
const enKeys = keysOf('en');
if (!enKeys) errors.push('Could not parse src/i18n/generated/ui/en.ts');

for (const locale of allLocales) {
  const keys = keysOf(locale);
  if (!keys) {
    errors.push(`Could not parse UI dictionary for ${locale}`);
    continue;
  }
  const missing = enKeys ? [...enKeys].filter((key) => !keys.has(key)) : [];
  const extra = enKeys ? [...keys].filter((key) => !enKeys.has(key)) : [];
  report.locales.push({
    locale,
    keys: keys.size,
    missing: missing.length,
    extra: extra.length,
    missingSample: missing.slice(0, 10),
  });
  if (missing.length > 0) errors.push(`${locale}: ${missing.length} missing UI keys`);
}

const productPages = new Map();
for (const file of walk(DIST)) {
  const rel = file.slice(DIST.length).replace(/\\/g, '/');
  if (rel.startsWith('/en/')) continue;
  if (!/\/products\/[^/]+\/index\.html$/.test(rel)) continue;
  const urlPath = rel.replace(/index\.html$/, '');
  const html = readFileSync(file, 'utf8');
  const skus = [...html.matchAll(/\b(FZ-[A-Z0-9-]{3,})\b/g)].map((match) => match[1]);
  const unique = [...new Set(skus)].sort();
  productPages.set(urlPath, unique);
}

const enProducts = [...productPages.keys()].filter((urlPath) => urlPath.startsWith('/products/'));
for (const enPath of enProducts) {
  const slug = enPath.split('/').filter(Boolean).pop();
  const expected = productPages.get(enPath) ?? [];
  if (expected.length === 0) continue;
  for (const locale of allLocales) {
    const localized = `/${locale}/products/${slug}/`;
    if (!productPages.has(localized)) continue;
    const actual = productPages.get(localized) ?? [];
    const missing = expected.filter((sku) => !actual.includes(sku));
    if (missing.length > 0) {
      report.skuMismatches.push({ locale, slug, expected, actual, missing });
    }
  }
}

for (const file of walk(DIST)) {
  const rel = file.slice(DIST.length).replace(/\\/g, '/');
  if (!rel.endsWith('/index.html') && rel !== '/index.html') continue;
  const urlPath = rel === '/index.html' ? '/' : rel.replace(/index\.html$/, '');
  if (/^\/(keystatic|admin|login|register|cart|checkout|order-confirmation)\//.test(urlPath)) continue;
  const html = readFileSync(file, 'utf8');
  const alternates = [...html.matchAll(/<link\b[^>]*rel="alternate"[^>]*hreflang="([^"]+)"[^>]*href="([^"]+)"/gi)];
  if (alternates.length === 0) continue;
  const locale = urlPath.split('/').filter(Boolean)[0] ?? 'en';
  const bucket = (report.hreflang[locale] ??= { pages: 0, alternates: 0 });
  bucket.pages++;
  bucket.alternates += alternates.length;
}

if (report.skuMismatches.length > 0) {
  errors.push(`${report.skuMismatches.length} product pages publish a different SKU set across locales`);
}

mkdirSync(path.join(ROOT, 'tools/_work'), { recursive: true });
writeFileSync(path.join(ROOT, 'tools/_work/i18n-quality.json'), `${JSON.stringify(report, null, 2)}\n`);

if (jsonOnly) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const parity = report.locales.filter((item) => item.missing > 0);
  console.log(`[i18n-audit] ${report.locales.length} UI dictionaries · ${parity.length} with missing keys`);
  console.log(`[i18n-audit] SKU mismatches: ${report.skuMismatches.length}`);
  console.log(
    `[i18n-audit] hreflang pages: ${Object.entries(report.hreflang)
      .slice(0, 8)
      .map(([locale, value]) => `${locale}=${value.pages}`)
      .join(', ')}`
  );
  console.log('[i18n-audit] full report: tools/_work/i18n-quality.json');
}

if (shouldFail && errors.length > 0) {
  console.error('[i18n-audit] FAILED');
  for (const error of errors) console.error(`  ✗ ${error}`);
  process.exit(1);
}
