#!/usr/bin/env node
/**
 * Static performance audit + budget gate.
 *
 * This measures build output (JS/CSS/fonts/images and image dimensions). It
 * cannot measure field LCP/INP/CLS; Lighthouse/field data must be run separately.
 *
 * Usage:
 *   node scripts/performance-audit.mjs
 *   node scripts/performance-audit.mjs --budget
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const args = process.argv.slice(2);
const budgetMode = args.includes('--budget');

if (!existsSync(DIST)) {
  console.error('[performance] dist/ missing — run npm run build first.');
  process.exit(1);
}

const BUDGET = {
  jsTotalBytes: 500_000,
  cssTotalBytes: 250_000,
  imageMaxBytes: 600_000,
  imageTotalBytes: 8_000_000,
  imageMissingDimensions: 0,
};

function walk(directory) {
  const files = [];
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

function summarize(files, pattern) {
  const rows = files
    .filter((file) => pattern.test(file))
    .map((file) => ({ file: path.relative(ROOT, file).replace(/\\/g, '/'), bytes: statSync(file).size }))
    .sort((a, b) => b.bytes - a.bytes);
  return { count: rows.length, totalBytes: rows.reduce((sum, row) => sum + row.bytes, 0), largest: rows.slice(0, 10) };
}

const files = walk(DIST);
const js = summarize(files, /\.js$/i);
const css = summarize(files, /\.css$/i);
const fonts = summarize(files, /\.(woff2?|ttf|otf)$/i);
const images = summarize(files, /\.(avif|webp|png|jpe?g|gif|svg)$/i);

let imageTags = 0;
let missingDimensions = 0;
let eagerImages = 0;
let lazyImages = 0;
let renderBlockingCss = 0;
let renderBlockingJs = 0;
const htmlFiles = files.filter((file) => file.endsWith('.html'));
for (const file of htmlFiles) {
  const rel = path.relative(DIST, file).replace(/\\/g, '/');
  if (rel.startsWith('keystatic/') || rel.startsWith('admin/')) continue;
  const html = readFileSync(file, 'utf8');
  const head = /<head\b[^>]*>([\s\S]*?)<\/head>/i.exec(html)?.[1] ?? '';
  const visibleHtml = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  renderBlockingCss += (head.match(/<link\b[^>]*rel="stylesheet"/gi) ?? []).length;
  renderBlockingJs += (head.match(/<script\b[^>]*src="[^"]+"(?![^>]*\b(?:async|defer)\b)/gi) ?? []).length;
  for (const tag of visibleHtml.matchAll(/<img\b[^>]*>/gi)) {
    const value = tag[0];
    const src = /\bsrc="([^"]*)"/.exec(value)?.[1] ?? '';
    if (!src || src.includes("'") || src.includes('+') || src.includes('{')) continue;
    imageTags++;
    if (!/\bwidth="\d+"/.test(value) || !/\bheight="\d+"/.test(value)) missingDimensions++;
    if (/\bloading="eager"/.test(value)) eagerImages++;
    if (/\bloading="lazy"/.test(value)) lazyImages++;
  }
}

const report = {
  generatedAt: new Date().toISOString(),
  fieldMetricsNote: 'LCP/INP/CLS must come from Lighthouse/field data (75th percentile); this is a static build audit.',
  pages: htmlFiles.length,
  js,
  css,
  fonts,
  images,
  htmlImages: { tags: imageTags, missingDimensions, eager: eagerImages, lazy: lazyImages },
  renderBlocking: { stylesheets: renderBlockingCss, scripts: renderBlockingJs },
};

mkdirSync(path.join(ROOT, 'reports'), { recursive: true });
writeFileSync(path.join(ROOT, 'reports/performance-audit.json'), `${JSON.stringify(report, null, 2)}\n`);

console.log(
  `[performance] pages=${report.pages} js=${(js.totalBytes / 1024).toFixed(1)}KiB css=${(css.totalBytes / 1024).toFixed(1)}KiB images=${(images.totalBytes / 1024 / 1024).toFixed(2)}MiB fonts=${(fonts.totalBytes / 1024).toFixed(1)}KiB`
);
console.log(
  `[performance] img tags=${imageTags} missingDimensions=${missingDimensions} eager=${eagerImages} lazy=${lazyImages} blockingCss=${renderBlockingCss} blockingJs=${renderBlockingJs}`
);
console.log('[performance] report: reports/performance-audit.json');

if (budgetMode) {
  const failures = [];
  if (js.totalBytes > BUDGET.jsTotalBytes) failures.push(`JS total ${js.totalBytes} > ${BUDGET.jsTotalBytes}`);
  if (css.totalBytes > BUDGET.cssTotalBytes) failures.push(`CSS total ${css.totalBytes} > ${BUDGET.cssTotalBytes}`);
  if (images.largest[0] && images.largest[0].bytes > BUDGET.imageMaxBytes) {
    failures.push(`largest image ${images.largest[0].file} ${images.largest[0].bytes} > ${BUDGET.imageMaxBytes}`);
  }
  if (images.totalBytes > BUDGET.imageTotalBytes)
    failures.push(`images total ${images.totalBytes} > ${BUDGET.imageTotalBytes}`);
  if (missingDimensions > BUDGET.imageMissingDimensions) {
    failures.push(`images missing width/height: ${missingDimensions} > ${BUDGET.imageMissingDimensions}`);
  }
  if (failures.length > 0) {
    console.error('[performance] BUDGET FAILED');
    for (const failure of failures) console.error(`  ✗ ${failure}`);
    process.exit(1);
  }
  console.log('[performance] budget OK');
}
