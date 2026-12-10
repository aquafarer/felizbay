import { POOL_IDEAS, type PoolIdea } from '~/data/pool-ideas';
import l10nData from '~/data/pool-ideas.l10n.json';

// Pool Ideas localization (2026-12 §19.46): flat per-language dictionary
// (EN source string -> translation) from src/data/pool-ideas.l10n.json,
// applied to the shared EN PoolIdea set and to the page-shell strings of the
// /{lang}/pool-ideas routes. Slugs, series ids, images, and related-guide
// references stay untranslated. Missing entries fall back to the EN source.
const L10N = l10nData as Record<string, Record<string, string>>;

function getDict(lang: string | undefined): Record<string, string> {
  if (!lang || lang === 'en') return {};
  return L10N[lang] ?? {};
}

/** Translate one EN shell/data string for the pool-ideas routes (EN falls back). */
export function tPoolIdea(lang: string | undefined, en: string): string {
  return getDict(lang)[en] ?? en;
}

/** Localize one scenario record — text fields only, structure untouched. */
export function localizePoolIdea(idea: PoolIdea, lang: string | undefined): PoolIdea {
  const dict = getDict(lang);
  const tr = (s: string): string => dict[s] ?? s;
  return {
    ...idea,
    navTitle: tr(idea.navTitle),
    eyebrow: tr(idea.eyebrow),
    title: tr(idea.title),
    imageAlt: idea.imageAlt ? tr(idea.imageAlt) : undefined,
    intro: idea.intro.map(tr),
    conditions: idea.conditions.map(tr),
    matches: idea.matches.map((m) => ({ ...m, reason: tr(m.reason) })),
    tableNote: idea.tableNote ? tr(idea.tableNote) : undefined,
    safety: idea.safety.map(tr),
    cta: tr(idea.cta),
  };
}

export function getPoolIdeasForLang(lang: string | undefined): PoolIdea[] {
  return POOL_IDEAS.map((i) => localizePoolIdea(i, lang));
}

export function findPoolIdeaForLang(slug: string, lang: string | undefined): PoolIdea | undefined {
  const idea = POOL_IDEAS.find((i) => i.slug === slug);
  return idea ? localizePoolIdea(idea, lang) : undefined;
}
