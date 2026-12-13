import l10nData from '~/data/specs-compare.l10n.json';

// /products/specs + /products/compare localization (2026-12 §19.51): flat
// per-language dictionary (EN source string -> translation) from
// src/data/specs-compare.l10n.json covering the page shells, the pool-catalog
// display strings (series names/headings/highlights/inclusions, accessory
// names/specs, pressure specs, production steps, key features, business
// advantages, price-basis note) and the product spec values shown in the
// retail comparison table. Numbers, item codes, sizes and prices stay
// untranslated. Missing entries fall back to the EN source. Applied by
// scripts/translate-guides-l10n.ts.
const L10N = l10nData as Record<string, Record<string, string>>;

function getDict(lang: string | undefined): Record<string, string> {
  if (!lang || lang === 'en') return {};
  return L10N[lang] ?? {};
}

/** Translate one EN shell/data string for the specs/compare routes (EN falls back). */
export function tSpecs(lang: string | undefined, en: string): string {
  return getDict(lang)[en] ?? en;
}
