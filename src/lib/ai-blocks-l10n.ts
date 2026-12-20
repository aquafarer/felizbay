// Localized sr-only AI summaries for pages whose EN version publishes a
// `data-ai-block` definition but whose localized shell omits it
// (/products/ catalog paragraph, /products/compare/ table definition).
// Missing languages return undefined so the block is skipped entirely
// (never render EN sr-only text on a localized page).
import data from '~/data/ai-blocks.l10n.json';

export type AiBlockKey = 'catalog' | 'compare' | 'catalogExtra' | 'catalogNote';

const DICT = data as Record<string, Record<string, string>>;

export function tAiBlock(key: AiBlockKey, lang: string | undefined): string | undefined {
  if (!lang || lang === 'en') return undefined;
  return DICT[lang]?.[key] || undefined;
}
