import { guides, type GuideRecord } from '~/data/guides';
import { procurementGuides, type ProcurementGuide } from '~/data/procurement-guides';
import l10nData from '~/data/guides-l10n.json';

// Guides tree localization (2026-12 §19.51): flat per-language dictionary
// (EN source string -> translation) from src/data/guides-l10n.json, applied
// to the shared EN guide records and to the page-shell strings of the
// /{lang}/guides routes. Slugs, clusters, dates, readMinutes, hrefs and
// relatedProducts/relatedGuides references stay untranslated. Missing
// entries fall back to the EN source. Applied by
// scripts/translate-guides-l10n.ts.
const L10N = l10nData as Record<string, Record<string, string>>;

function getDict(lang: string | undefined): Record<string, string> {
  if (!lang || lang === 'en') return {};
  return L10N[lang] ?? {};
}

/** Translate one EN shell/data string for the guides routes (EN falls back). */
export function tGuide(lang: string | undefined, en: string): string {
  return getDict(lang)[en] ?? en;
}

/** Localize one consumer guide record — display text only, structure untouched. */
export function localizeConsumerGuide(guide: GuideRecord, lang: string | undefined): GuideRecord {
  const dict = getDict(lang);
  const tr = (s: string): string => dict[s] ?? s;
  return {
    ...guide,
    title: tr(guide.title),
    description: tr(guide.description),
    tldr: tr(guide.tldr),
    problem: tr(guide.problem),
    solution: tr(guide.solution),
    steps: guide.steps.map(tr),
    faq: guide.faq.map((f) => ({ q: tr(f.q), a: tr(f.a) })),
  };
}

/** Localize one procurement guide record — display text only, hrefs untouched. */
export function localizeProcurementGuide(guide: ProcurementGuide, lang: string | undefined): ProcurementGuide {
  const dict = getDict(lang);
  const tr = (s: string): string => dict[s] ?? s;
  return {
    ...guide,
    title: tr(guide.title),
    seoTitle: tr(guide.seoTitle),
    description: tr(guide.description),
    tldr: tr(guide.tldr),
    sections: guide.sections.map((s) => ({
      heading: tr(s.heading),
      paragraphs: s.paragraphs.map(tr),
      bullets: s.bullets ? s.bullets.map(tr) : undefined,
    })),
    faq: guide.faq.map((f) => ({ q: tr(f.q), a: tr(f.a) })),
    related: guide.related.map((r) => ({ label: tr(r.label), href: r.href })),
  };
}

export function getGuidesForLang(lang: string | undefined): GuideRecord[] {
  return guides.map((g) => localizeConsumerGuide(g, lang));
}

export function getProcurementGuidesForLang(lang: string | undefined): ProcurementGuide[] {
  return procurementGuides.map((g) => localizeProcurementGuide(g, lang));
}

/** Find and localize both guide kinds for one slug (either side may miss). */
export function findGuidesForLang(
  slug: string,
  lang: string | undefined
): { consumer?: GuideRecord; procurement?: ProcurementGuide } {
  const consumer = guides.find((g) => g.slug === slug);
  const procurement = procurementGuides.find((g) => g.slug === slug);
  return {
    consumer: consumer ? localizeConsumerGuide(consumer, lang) : undefined,
    procurement: procurement ? localizeProcurementGuide(procurement, lang) : undefined,
  };
}
