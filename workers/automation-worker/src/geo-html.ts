const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  apos: "'",
  gt: '>',
  lt: '<',
  nbsp: ' ',
  quot: '"',
};

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/&#(\d+);/g, (match, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/&([a-z]+);/gi, (match, name: string) => NAMED_ENTITIES[name.toLowerCase()] ?? match);
}

export function normalizeText(input: string): string {
  return decodeHtmlEntities(input)
    .replace(/[\u200b-\u200d\ufeff]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeForEvidence(input: string): string {
  return normalizeText(input).toLowerCase();
}

export function extractVisibleText(html: string): string {
  const withoutHidden = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template|svg|canvas)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
  return normalizeText(withoutHidden);
}

export function countWords(text: string): number {
  const thai = (text.match(/[\u0e00-\u0e7f]/g) || []).length;
  const cjk = (text.match(/[\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  const latinText = text.replace(/[\u0e00-\u0e7f\u3400-\u4dbf\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, ' ');
  return latinText.split(/\s+/).filter(Boolean).length + Math.floor(thai / 5) + Math.floor(cjk / 2);
}
