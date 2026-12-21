#!/usr/bin/env node
/**
 * SEO quality audit (internal score, never a Google ranking factor).
 *
 * Scans dist/ HTML, skips admin / transactional / noindex pages, and reports
 * a 100-point checklist per page: title, description, single H1, main-content
 * words, canonical, JSON-LD, image alt text and internal links.
 *
 * Usage:
 *   node scripts/seo-quality-audit.mjs
 *   node scripts/seo-quality-audit.mjs --json
 *   node scripts/seo-quality-audit.mjs --fail-under=70
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const args = process.argv.slice(2);
const jsonOnly = args.includes('--json');
const failUnderArg = args.find((arg) => arg.startsWith('--fail-under='));
const failUnder = failUnderArg ? Number(failUnderArg.split('=')[1]) : 0;

if (!existsSync(DIST)) {
  console.error('[seo-audit] dist/ missing — run npm run build first.');
  process.exit(1);
}

const SKIP = [
  '/keystatic/',
  '/admin/',
  '/login/',
  '/register/',
  '/cart/',
  '/checkout/',
  '/order-confirmation/',
  '/404',
  '/500',
  '/search/',
];

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else if (entry.endsWith('.html')) files.push(full);
  }
  return files;
}

function textOf(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function scorePage(html, urlPath) {
  const title = /<title>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? '';
  const description = /<meta\s+name="description"\s+content="([^"]*)"/i.exec(html)?.[1]?.trim() ?? '';
  const canonical = /<link\s+rel="canonical"\s+href="([^"]*)"/i.exec(html)?.[1]?.trim() ?? '';
  const robots = /<meta\s+name="robots"\s+content="([^"]*)"/i.exec(html)?.[1]?.toLowerCase() ?? '';
  const h1Count = (html.match(/<h1\b/gi) ?? []).length;
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html)?.[1] ?? html;
  const words = textOf(main).split(/\s+/).filter(Boolean).length;
  const images = [...html.matchAll(/<img\b[^>]*>/gi)].map((match) => match[0]);
  const imagesMissingAlt = images.filter((tag) => !/\balt\s*=/.test(tag)).length;
  const internalLinks = [...html.matchAll(/<a\b[^>]*href="([^"]+)"/gi)].filter((match) =>
    match[1].startsWith('/')
  ).length;
  const jsonLdBlocks = [...html.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)];
  let jsonLdValid = jsonLdBlocks.length > 0;
  for (const block of jsonLdBlocks) {
    try {
      JSON.parse(block[1]);
    } catch {
      jsonLdValid = false;
    }
  }

  const checks = {
    title: title.length >= 25 && title.length <= 110,
    description: description.length >= 50 && description.length <= 190,
    h1: h1Count === 1,
    words: words >= 250,
    canonical: canonical.startsWith('https://felizbay.com/'),
    jsonLd: jsonLdValid,
    imageAlt: images.length === 0 || imagesMissingAlt === 0,
    internalLinks: internalLinks >= 3,
  };
  const weights = {
    title: 15,
    description: 15,
    h1: 10,
    words: 20,
    canonical: 10,
    jsonLd: 10,
    imageAlt: 10,
    internalLinks: 10,
  };
  let score = 0;
  for (const [key, pass] of Object.entries(checks)) if (pass) score += weights[key];

  return {
    urlPath,
    titleLength: title.length,
    descriptionLength: description.length,
    h1Count,
    words,
    images: images.length,
    imagesMissingAlt,
    internalLinks,
    jsonLdBlocks: jsonLdBlocks.length,
    noindex: robots.includes('noindex'),
    score,
    failed: Object.entries(checks)
      .filter(([, pass]) => !pass)
      .map(([key]) => key),
  };
}

const pages = [];
for (const file of walk(DIST)) {
  const rel = file.slice(DIST.length).replace(/\\/g, '/');
  if (!rel.endsWith('/index.html') && rel !== '/index.html') continue;
  const urlPath = rel === '/index.html' ? '/' : rel.replace(/index\.html$/, '');
  if (SKIP.some((prefix) => urlPath.startsWith(prefix))) continue;
  if (urlPath.startsWith('/en/')) continue;
  const html = readFileSync(file, 'utf8');
  const result = scorePage(html, urlPath);
  if (!result.noindex) pages.push(result);
}

pages.sort((a, b) => a.score - b.score);
const average = pages.reduce((sum, page) => sum + page.score, 0) / (pages.length || 1);
const failing = pages.filter((page) => page.score < 70);
const issueCounts = {};
for (const page of pages) for (const issue of page.failed) issueCounts[issue] = (issueCounts[issue] ?? 0) + 1;

const report = {
  generatedAt: new Date().toISOString(),
  pages: pages.length,
  averageScore: Math.round(average * 10) / 10,
  below70: failing.length,
  issueCounts,
  lowest: pages.slice(0, 20),
};

mkdirSync(path.join(ROOT, 'tools/_work'), { recursive: true });
writeFileSync(path.join(ROOT, 'tools/_work/seo-quality.json'), `${JSON.stringify(report, null, 2)}\n`);

if (jsonOnly) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(
    `[seo-audit] ${report.pages} indexable pages · average ${report.averageScore}/100 · ${report.below70} below 70`
  );
  console.log(
    `[seo-audit] issues: ${
      Object.entries(issueCounts)
        .map(([k, v]) => `${k}=${v}`)
        .join(', ') || 'none'
    }`
  );
  console.log('[seo-audit] lowest:');
  for (const page of report.lowest.slice(0, 10)) {
    console.log(`  ${page.score.toString().padStart(3)} ${page.urlPath} — ${page.failed.join(', ') || 'ok'}`);
  }
  console.log('[seo-audit] full report: tools/_work/seo-quality.json');
}

if (failUnder > 0 && average < failUnder) {
  console.error(`[seo-audit] average ${average.toFixed(1)} is below --fail-under=${failUnder}`);
  process.exit(1);
}
