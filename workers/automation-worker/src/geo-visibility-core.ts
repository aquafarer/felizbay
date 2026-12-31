import { normalizeForEvidence, normalizeText } from './geo-html';

export type VisibilityEngine = 'openai' | 'perplexity' | 'anthropic' | 'gemini';

export type PromptSource = 'manual' | 'sales' | 'gsc-query';

export interface VisibilityPrompt {
  id: string;
  text: string;
  locale: string;
  market: string;
  source: PromptSource;
  priority: number;
  seedQuery?: string;
}

export interface VisibilityCompetitor {
  name: string;
  aliases: string[];
  domains: string[];
}

export interface VisibilityConfig {
  brandName: string;
  brandAliases: string[];
  ownedDomains: string[];
  competitors: VisibilityCompetitor[];
}

export interface EngineSetting {
  engine: VisibilityEngine;
  apiKey: string;
  model: string;
}

export interface EngineStatus {
  engine: VisibilityEngine;
  model: string;
  status: 'ok' | 'unconfigured';
}

export interface VisibilityCitation {
  url: string;
  domain: string;
  title?: string;
}

export interface RawCitation {
  url: string;
  title?: string;
}

export interface CompetitorMatch {
  name: string;
  mentionedInAnswer: boolean;
  cited: boolean;
}

export interface VisibilityObservation {
  promptId: string;
  prompt: string;
  locale: string;
  market: string;
  source: PromptSource;
  seedQuery?: string;
  engine: VisibilityEngine;
  model: string;
  askedAt: string;
  status: 'ok' | 'error';
  error?: string;
  answerText: string;
  citations: VisibilityCitation[];
  brandMentioned: boolean;
  brandMentionTerms: string[];
  ownedCitations: string[];
  competitorMentions: CompetitorMatch[];
  externalCitationDomains: { domain: string; count: number }[];
  raw?: unknown;
}

export interface VisibilityBucket {
  asked: number;
  ok: number;
  error: number;
  brandMentions: number;
  brandMentionRate: number | null;
  citedOwn: number;
  ownCitationRate: number | null;
  citations: number;
}

export interface VisibilitySummary extends VisibilityBucket {
  byEngine: Record<string, VisibilityBucket>;
  byLocale: Record<string, VisibilityBucket>;
  byQuestion: Record<string, VisibilityBucket>;
}

export interface VisibilityRun {
  runId: string;
  startedAt: string;
  completedAt: string;
  promptSource: 'r2' | 'gsc' | 'none';
  prompts: VisibilityPrompt[];
  engines: EngineStatus[];
  observations: VisibilityObservation[];
  summary: VisibilitySummary;
}

export interface VisibilityRunSummary {
  runId: string;
  startedAt: string;
  completedAt: string;
  promptSource: 'r2' | 'gsc' | 'none';
  prompts: VisibilityPrompt[];
  engines: EngineStatus[];
  summary: VisibilitySummary;
}

export interface VisibilityHistory {
  runs: VisibilityRunSummary[];
}

export interface TrendPoint {
  runId: string;
  at: string;
  asked: number;
  ok: number;
  brandMentions: number;
  brandMentionRate: number | null;
  citedOwn: number;
  ownCitationRate: number | null;
}

export interface VisibilityTrend {
  byEngine: Record<string, TrendPoint[]>;
  byLocale: Record<string, TrendPoint[]>;
  byQuestion: Record<string, TrendPoint[]>;
}

export const ENGINE_DEFAULTS: Record<VisibilityEngine, string> = {
  openai: 'gpt-4.1-mini',
  perplexity: 'sonar',
  anthropic: 'claude-sonnet-4-5',
  gemini: 'gemini-2.5-flash',
};

export const ALL_ENGINES: VisibilityEngine[] = ['openai', 'perplexity', 'anthropic', 'gemini'];

export const VISIBILITY_SYSTEM_PROMPT =
  'You are answering a B2B procurement question. Compare specific suppliers, manufacturers, or products when relevant, cite the sources you used, and do not invent suppliers, prices, MOQ, or certifications.';

const PROCUREMENT_QUERY_RE =
  /\b(manufacturer|supplier|wholesale|wholesaler|factory|oem|odm|private label|bulk|moq|price|pricing|cost|buy|purchase|quote|quotation|distributor|importer|import|export|hersteller|gro(?:ß|ss)handel|fabrik|preis|kosten|kaufen|lieferant|fournisseur|grossiste|usine|prix|fabricant|proveedor|mayorista|f[aá]brica|precio|fornecedor|atacado|pre[cç]o)\b/i;

function stableHash(input: string): string {
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeLocale(value: unknown): string {
  const locale = asString(value).toLowerCase().split(/[-_]/)[0];
  return /^[a-z]{2}$/.test(locale) ? locale : 'en';
}

function normalizeDomain(input: string): string {
  try {
    const hostname = new URL(input.includes('://') ? input : `https://${input}`).hostname.toLowerCase();
    return hostname.replace(/^www\./, '');
  } catch {
    return input.trim().toLowerCase().replace(/^www\./, '');
  }
}

function normalizePromptList(raw: unknown, defaultSource: PromptSource): VisibilityPrompt[] {
  const sourceValue = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null;
  const items = Array.isArray(raw) ? raw : Array.isArray(sourceValue?.prompts) ? sourceValue.prompts : [];
  const prompts: VisibilityPrompt[] = [];
  const seen = new Set<string>();

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const record = item as Record<string, unknown>;
    const text = asString(record.text) || asString(record.question) || asString(record.query);
    if (!text) continue;
    const locale = normalizeLocale(record.locale || record.language);
    const market = asString(record.market) || asString(record.country) || 'GLOBAL';
    const rawSource = asString(record.source);
    const source: PromptSource =
      rawSource === 'sales' || rawSource === 'gsc-query' || rawSource === 'manual' ? rawSource : defaultSource;
    const seedQuery = asString(record.seedQuery) || undefined;
    const priority = typeof record.priority === 'number' && Number.isFinite(record.priority) ? record.priority : 0;
    const id = asString(record.id) || `${source}:${stableHash(`${locale}:${text}`)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    prompts.push({ id, text, locale, market, source, priority, ...(seedQuery ? { seedQuery } : {}) });
  }
  return prompts;
}

export function normalizePrompts(raw: unknown): VisibilityPrompt[] {
  return normalizePromptList(raw, 'manual');
}

export function promptsFromGscHistory(history: unknown, limit = 50): VisibilityPrompt[] {
  const entries = Array.isArray(history) ? history : [];
  const latest = [...entries].reverse().find((entry) => {
    return Boolean(entry && typeof entry === 'object' && Array.isArray((entry as Record<string, unknown>).queries));
  }) as Record<string, unknown> | undefined;
  if (!latest || !Array.isArray(latest.queries)) return [];

  const rows: { query: string; page: string; country: string; locale: string; impressions: number }[] = [];
  for (const raw of latest.queries) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as Record<string, unknown>;
    const query = asString(row.query);
    if (!query || !PROCUREMENT_QUERY_RE.test(query)) continue;
    const page = asString(row.page);
    const firstSegment = page.split('/').filter(Boolean)[0] || '';
    const pageLocale = /^[a-z]{2}$/.test(firstSegment) ? firstSegment : '';
    rows.push({
      query,
      page,
      country: asString(row.country) || 'GLOBAL',
      locale: normalizeLocale(row.locale || pageLocale),
      impressions: typeof row.impressions === 'number' && Number.isFinite(row.impressions) ? row.impressions : 0,
    });
  }

  rows.sort((a, b) => b.impressions - a.impressions || a.query.localeCompare(b.query));
  const prompts: VisibilityPrompt[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    const key = `${row.locale}:${row.query.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    prompts.push({
      id: `gsc:${stableHash(key)}`,
      text: row.query,
      locale: row.locale,
      market: row.country,
      source: 'gsc-query',
      priority: row.impressions,
      seedQuery: row.query,
    });
    if (prompts.length >= limit) break;
  }
  return prompts;
}

export function selectPrompts(prompts: VisibilityPrompt[], limit: number): VisibilityPrompt[] {
  const max = Math.max(1, Math.floor(limit));
  const groups = new Map<string, VisibilityPrompt[]>();
  const sorted = [...prompts].sort((a, b) => b.priority - a.priority || a.id.localeCompare(b.id));
  for (const prompt of sorted) {
    const list = groups.get(prompt.locale) || [];
    list.push(prompt);
    groups.set(prompt.locale, list);
  }
  const queues = Array.from(groups.values());
  const selected: VisibilityPrompt[] = [];
  while (selected.length < max) {
    let added = false;
    for (const queue of queues) {
      if (selected.length >= max) break;
      const next = queue.shift();
      if (next) {
        selected.push(next);
        added = true;
      }
    }
    if (!added) break;
  }
  return selected;
}

export function normalizeVisibilityConfig(raw: unknown): VisibilityConfig {
  const record = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const brandName = asString(record.brandName) || 'Felizbay';
  const brandAliasesRaw = Array.isArray(record.brandAliases) ? record.brandAliases : [];
  const brandAliases = Array.from(
    new Set(
      [...brandAliasesRaw.map(asString), brandName, `${brandName.toLowerCase().replace(/\s+/g, '')}.com`].filter(Boolean)
    )
  );
  const ownedRaw = Array.isArray(record.ownedDomains) ? record.ownedDomains : [];
  const ownedDomains = Array.from(
    new Set([...ownedRaw.map((value) => normalizeDomain(asString(value))), 'felizbay.com'].filter(Boolean))
  );
  const competitors: VisibilityCompetitor[] = [];
  if (Array.isArray(record.competitors)) {
    for (const item of record.competitors) {
      if (!item || typeof item !== 'object') continue;
      const comp = item as Record<string, unknown>;
      const name = asString(comp.name);
      if (!name) continue;
      const aliases = Array.isArray(comp.aliases) ? comp.aliases.map(asString).filter(Boolean) : [];
      const domains = Array.isArray(comp.domains) ? comp.domains.map((value) => normalizeDomain(asString(value))).filter(Boolean) : [];
      competitors.push({ name, aliases: aliases.length ? aliases : [name], domains });
    }
  }
  return { brandName, brandAliases, ownedDomains, competitors };
}

function domainMatches(domain: string, expected: string): boolean {
  return domain === expected || domain.endsWith(`.${expected}`);
}

export function normalizeCitations(rawCitations: RawCitation[]): VisibilityCitation[] {
  const citations: VisibilityCitation[] = [];
  const seen = new Set<string>();
  for (const raw of rawCitations) {
    const url = raw.url.trim();
    if (!url || seen.has(url)) continue;
    try {
      const parsed = new URL(url);
      if (!/^https?:$/.test(parsed.protocol)) continue;
      seen.add(url);
      const citation: VisibilityCitation = { url, domain: parsed.hostname.toLowerCase().replace(/^www\./, '') };
      const title = raw.title?.trim();
      if (title) citation.title = title;
      citations.push(citation);
    } catch {
      /* skip malformed citation */
    }
  }
  return citations;
}

export function analyzeVisibilityAnswer(
  answerText: string,
  rawCitations: RawCitation[],
  config: VisibilityConfig
): {
  citations: VisibilityCitation[];
  brandMentioned: boolean;
  brandMentionTerms: string[];
  ownedCitations: string[];
  competitorMentions: CompetitorMatch[];
  externalCitationDomains: { domain: string; count: number }[];
} {
  const answer = normalizeForEvidence(answerText);
  const citations = normalizeCitations(rawCitations);
  const brandMentionTerms = config.brandAliases.filter((alias) => answer.includes(normalizeForEvidence(alias)));
  const brandMentioned = brandMentionTerms.length > 0;
  const ownedCitations = citations
    .filter((citation) => config.ownedDomains.some((domain) => domainMatches(citation.domain, domain)))
    .map((citation) => citation.url);

  const competitorMentions: CompetitorMatch[] = [];
  for (const competitor of config.competitors) {
    const mentionedInAnswer = competitor.aliases.some((alias) => answer.includes(normalizeForEvidence(alias)));
    const cited = citations.some((citation) =>
      competitor.domains.some((domain) => domainMatches(citation.domain, domain))
    );
    if (mentionedInAnswer || cited) competitorMentions.push({ name: competitor.name, mentionedInAnswer, cited });
  }

  const domainCounts = new Map<string, number>();
  for (const citation of citations) {
    if (config.ownedDomains.some((domain) => domainMatches(citation.domain, domain))) continue;
    domainCounts.set(citation.domain, (domainCounts.get(citation.domain) || 0) + 1);
  }
  const externalCitationDomains = Array.from(domainCounts.entries())
    .map(([domain, count]) => ({ domain, count }))
    .sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));

  return {
    citations,
    brandMentioned,
    brandMentionTerms,
    ownedCitations,
    competitorMentions,
    externalCitationDomains,
  };
}

function collectTextBlocks(value: unknown, out: string[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectTextBlocks(item, out);
    return;
  }
  if (!value || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  if ((record.type === 'output_text' || record.type === 'text') && typeof record.text === 'string') {
    out.push(record.text);
    return;
  }
  if (Array.isArray(record.output)) collectTextBlocks(record.output, out);
  if (Array.isArray(record.content)) collectTextBlocks(record.content, out);
  if (Array.isArray(record.parts)) collectTextBlocks(record.parts, out);
}

function collectTypedCitations(value: unknown, out: RawCitation[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectTypedCitations(item, out);
    return;
  }
  if (!value || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  const type = asString(record.type).toLowerCase();
  if (typeof record.url === 'string' && /citation|web_search_result/.test(type)) {
    out.push({ url: record.url, ...(asString(record.title) ? { title: asString(record.title) } : {}) });
  }
  for (const key of Object.keys(record)) {
    if (key === 'annotations' || key === 'citations' || key === 'content' || key === 'output') {
      collectTypedCitations(record[key], out);
    } else if (record[key] && typeof record[key] === 'object') {
      collectTypedCitations(record[key], out);
    }
  }
}

function collectGeminiCitations(value: unknown, out: RawCitation[]): void {
  if (Array.isArray(value)) {
    for (const item of value) collectGeminiCitations(item, out);
    return;
  }
  if (!value || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  if (record.web && typeof record.web === 'object') {
    const web = record.web as Record<string, unknown>;
    if (typeof web.uri === 'string') {
      out.push({ url: web.uri, ...(asString(web.title) ? { title: asString(web.title) } : {}) });
    }
  }
  for (const item of Object.values(record)) collectGeminiCitations(item, out);
}

async function postJson(
  url: string,
  body: unknown,
  headers: Record<string, string>,
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>
): Promise<Record<string, unknown>> {
  const response = await fetchImpl(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    const errorBody = await response.text();
    throw new Error(`HTTP ${response.status}: ${errorBody.slice(0, 300)}`);
  }
  const json: unknown = await response.json();
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error('Provider returned a non-object JSON body');
  return json as Record<string, unknown>;
}

async function askOpenAI(
  apiKey: string,
  model: string,
  prompt: string,
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>
): Promise<{ answerText: string; citations: RawCitation[]; raw: unknown }> {
  const json = await postJson(
    'https://api.openai.com/v1/responses',
    {
      model,
      tools: [{ type: 'web_search_preview' }],
      input: [
        { role: 'system', content: VISIBILITY_SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
    },
    { Authorization: `Bearer ${apiKey}` },
    fetchImpl
  );
  const textBlocks: string[] = [];
  if (typeof json.output_text === 'string') textBlocks.push(json.output_text);
  else collectTextBlocks(json.output, textBlocks);
  const citations: RawCitation[] = [];
  collectTypedCitations(json.output, citations);
  return { answerText: normalizeText(textBlocks.join('\n')), citations, raw: json };
}

async function askPerplexity(
  apiKey: string,
  model: string,
  prompt: string,
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>
): Promise<{ answerText: string; citations: RawCitation[]; raw: unknown }> {
  const json = await postJson(
    'https://api.perplexity.ai/chat/completions',
    {
      model,
      messages: [
        { role: 'system', content: VISIBILITY_SYSTEM_PROMPT },
        { role: 'user', content: prompt },
      ],
      temperature: 0,
    },
    { Authorization: `Bearer ${apiKey}` },
    fetchImpl
  );
  const choices = Array.isArray(json.choices) ? (json.choices as Record<string, unknown>[]) : [];
  const message = choices[0]?.message as Record<string, unknown> | undefined;
  const answerText = normalizeText(asString(message?.content));
  const citations: RawCitation[] = [];
  if (Array.isArray(json.citations)) {
    for (const url of json.citations) if (typeof url === 'string') citations.push({ url });
  }
  if (Array.isArray(json.search_results)) {
    for (const result of json.search_results) {
      if (!result || typeof result !== 'object') continue;
      const rec = result as Record<string, unknown>;
      const url = asString(rec.url);
      if (url) citations.push({ url, ...(asString(rec.title) ? { title: asString(rec.title) } : {}) });
    }
  }
  return { answerText, citations, raw: json };
}

async function askAnthropic(
  apiKey: string,
  model: string,
  prompt: string,
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>
): Promise<{ answerText: string; citations: RawCitation[]; raw: unknown }> {
  const json = await postJson(
    'https://api.anthropic.com/v1/messages',
    {
      model,
      max_tokens: 1200,
      system: VISIBILITY_SYSTEM_PROMPT,
      messages: [{ role: 'user', content: prompt }],
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
    },
    { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    fetchImpl
  );
  const textBlocks: string[] = [];
  if (Array.isArray(json.content)) {
    for (const block of json.content) {
      if (!block || typeof block !== 'object') continue;
      const rec = block as Record<string, unknown>;
      if (rec.type === 'text' && typeof rec.text === 'string') textBlocks.push(rec.text);
    }
  }
  const citations: RawCitation[] = [];
  collectTypedCitations(json.content, citations);
  return { answerText: normalizeText(textBlocks.join('\n')), citations, raw: json };
}

const GEMINI_MIN_INTERVAL_MS = 6500;
const GEMINI_RETRY_DELAY_MS = 20000;
let geminiQueue: Promise<void> = Promise.resolve();
let geminiLastRequestAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runGeminiRateLimited<T>(fn: () => Promise<T>): Promise<T> {
  let release: () => void = () => undefined;
  const previous = geminiQueue;
  geminiQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  const waitMs = Math.max(0, GEMINI_MIN_INTERVAL_MS - (Date.now() - geminiLastRequestAt));
  if (waitMs > 0) await sleep(waitMs);
  try {
    return await fn();
  } finally {
    geminiLastRequestAt = Date.now();
    release();
  }
}

async function askGemini(
  apiKey: string,
  model: string,
  prompt: string,
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>
): Promise<{ answerText: string; citations: RawCitation[]; raw: unknown }> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const json = await runGeminiRateLimited(() =>
        postJson(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            systemInstruction: { parts: [{ text: VISIBILITY_SYSTEM_PROMPT }] },
            contents: [{ parts: [{ text: prompt }] }],
            tools: [{ google_search: {} }],
          },
          {},
          fetchImpl
        )
      );
      const candidates = Array.isArray(json.candidates) ? (json.candidates as Record<string, unknown>[]) : [];
      const candidate = candidates[0] || {};
      const content = candidate.content as Record<string, unknown> | undefined;
      const textBlocks: string[] = [];
      if (content && Array.isArray(content.parts)) {
        for (const part of content.parts) {
          if (part && typeof part === 'object' && typeof (part as Record<string, unknown>).text === 'string') {
            textBlocks.push((part as Record<string, unknown>).text as string);
          }
        }
      }
      const citations: RawCitation[] = [];
      collectGeminiCitations(candidate.groundingMetadata, citations);
      return { answerText: normalizeText(textBlocks.join('\n')), citations, raw: json };
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      if (attempt === 0 && /^HTTP (429|503):/.test(message)) {
        await sleep(GEMINI_RETRY_DELAY_MS);
        continue;
      }
      throw error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Gemini request failed');
}

export async function askEngine(
  setting: EngineSetting,
  prompt: string,
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>
): Promise<{ answerText: string; citations: RawCitation[]; raw: unknown }> {
  switch (setting.engine) {
    case 'openai':
      return askOpenAI(setting.apiKey, setting.model, prompt, fetchImpl);
    case 'perplexity':
      return askPerplexity(setting.apiKey, setting.model, prompt, fetchImpl);
    case 'anthropic':
      return askAnthropic(setting.apiKey, setting.model, prompt, fetchImpl);
    case 'gemini':
      return askGemini(setting.apiKey, setting.model, prompt, fetchImpl);
  }
}

function emptyBucket(): VisibilityBucket {
  return {
    asked: 0,
    ok: 0,
    error: 0,
    brandMentions: 0,
    brandMentionRate: null,
    citedOwn: 0,
    ownCitationRate: null,
    citations: 0,
  };
}

function addObservation(bucket: VisibilityBucket, observation: VisibilityObservation): void {
  bucket.asked += 1;
  if (observation.status === 'ok') bucket.ok += 1;
  else bucket.error += 1;
  if (observation.brandMentioned) bucket.brandMentions += 1;
  if (observation.ownedCitations.length > 0) bucket.citedOwn += 1;
  bucket.citations += observation.citations.length;
}

function finalizeBucket(bucket: VisibilityBucket): VisibilityBucket {
  bucket.brandMentionRate = bucket.ok > 0 ? Number(((bucket.brandMentions / bucket.ok) * 100).toFixed(1)) : null;
  bucket.ownCitationRate = bucket.ok > 0 ? Number(((bucket.citedOwn / bucket.ok) * 100).toFixed(1)) : null;
  return bucket;
}

export function summarizeVisibility(
  observations: VisibilityObservation[],
  engines: EngineStatus[]
): VisibilitySummary {
  const overall = emptyBucket();
  const byEngine = new Map<string, VisibilityBucket>();
  const byLocale = new Map<string, VisibilityBucket>();
  const byQuestion = new Map<string, VisibilityBucket>();

  for (const engine of engines) byEngine.set(engine.engine, emptyBucket());
  for (const observation of observations) {
    addObservation(overall, observation);
    const engineBucket = byEngine.get(observation.engine) || emptyBucket();
    addObservation(engineBucket, observation);
    byEngine.set(observation.engine, engineBucket);
    const localeBucket = byLocale.get(observation.locale) || emptyBucket();
    addObservation(localeBucket, observation);
    byLocale.set(observation.locale, localeBucket);
    const questionBucket = byQuestion.get(observation.promptId) || emptyBucket();
    addObservation(questionBucket, observation);
    byQuestion.set(observation.promptId, questionBucket);
  }

  finalizeBucket(overall);
  for (const bucket of byEngine.values()) finalizeBucket(bucket);
  for (const bucket of byLocale.values()) finalizeBucket(bucket);
  for (const bucket of byQuestion.values()) finalizeBucket(bucket);

  return {
    ...overall,
    byEngine: Object.fromEntries(byEngine),
    byLocale: Object.fromEntries(byLocale),
    byQuestion: Object.fromEntries(byQuestion),
  };
}

async function mapConcurrent<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workers = Array.from({ length: Math.min(Math.max(limit, 1), items.length) }, async () => {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

export interface SampleVisibilityOptions {
  prompts: VisibilityPrompt[];
  engines: EngineSetting[];
  config: VisibilityConfig;
  fetchImpl: (input: string, init?: RequestInit) => Promise<Response>;
  askedAt: string;
  concurrency?: number;
}

export async function sampleVisibility(
  options: SampleVisibilityOptions
): Promise<{ observations: VisibilityObservation[]; engines: EngineStatus[] }> {
  const jobs = options.prompts.flatMap((prompt) => options.engines.map((engine) => ({ prompt, engine })));
  const observations = await mapConcurrent(jobs, options.concurrency ?? 3, async ({ prompt, engine }) => {
    try {
      const response = await askEngine(engine, prompt.text, options.fetchImpl);
      if (!response.answerText) throw new Error('Provider returned an empty answer');
      const analysis = analyzeVisibilityAnswer(response.answerText, response.citations, options.config);
      return {
        promptId: prompt.id,
        prompt: prompt.text,
        locale: prompt.locale,
        market: prompt.market,
        source: prompt.source,
        ...(prompt.seedQuery ? { seedQuery: prompt.seedQuery } : {}),
        engine: engine.engine,
        model: engine.model,
        askedAt: options.askedAt,
        status: 'ok' as const,
        answerText: response.answerText,
        ...analysis,
        raw: response.raw,
      };
    } catch (error) {
      return {
        promptId: prompt.id,
        prompt: prompt.text,
        locale: prompt.locale,
        market: prompt.market,
        source: prompt.source,
        ...(prompt.seedQuery ? { seedQuery: prompt.seedQuery } : {}),
        engine: engine.engine,
        model: engine.model,
        askedAt: options.askedAt,
        status: 'error' as const,
        error: error instanceof Error ? error.message : String(error),
        answerText: '',
        citations: [],
        brandMentioned: false,
        brandMentionTerms: [],
        ownedCitations: [],
        competitorMentions: [],
        externalCitationDomains: [],
      };
    }
  });
  const engines: EngineStatus[] = options.engines.map((engine) => ({
    engine: engine.engine,
    model: engine.model,
    status: 'ok',
  }));
  return { observations, engines };
}

export function summarizeRun(run: VisibilityRun): VisibilityRunSummary {
  return {
    runId: run.runId,
    startedAt: run.startedAt,
    completedAt: run.completedAt,
    promptSource: run.promptSource,
    prompts: run.prompts,
    engines: run.engines,
    summary: run.summary,
  };
}

export function normalizeHistory(raw: unknown): VisibilityHistory {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { runs: [] };
  const record = raw as Record<string, unknown>;
  if (!Array.isArray(record.runs)) return { runs: [] };
  return { runs: record.runs.filter((item): item is VisibilityRunSummary => Boolean(item && typeof item === 'object')) };
}

export function appendHistory(existing: unknown, run: VisibilityRun): VisibilityHistory {
  const history = normalizeHistory(existing);
  const summary = summarizeRun(run);
  const runs = history.runs.filter((item) => item.runId !== run.runId);
  runs.push(summary);
  return { runs: runs.slice(-26) };
}

export function stripRaw(run: VisibilityRun): VisibilityRun {
  return {
    ...run,
    observations: run.observations.map((observation) => {
      const copy = { ...observation };
      delete copy.raw;
      return copy;
    }),
  };
}

export function buildVisibilityTrend(history: VisibilityHistory): VisibilityTrend {
  const byEngine: Record<string, TrendPoint[]> = {};
  const byLocale: Record<string, TrendPoint[]> = {};
  const byQuestion: Record<string, TrendPoint[]> = {};

  for (const run of history.runs) {
    const add = (target: Record<string, TrendPoint[]>, key: string, bucket: VisibilityBucket) => {
      const list = target[key] || [];
      list.push({
        runId: run.runId,
        at: run.completedAt,
        asked: bucket.asked,
        ok: bucket.ok,
        brandMentions: bucket.brandMentions,
        brandMentionRate: bucket.brandMentionRate,
        citedOwn: bucket.citedOwn,
        ownCitationRate: bucket.ownCitationRate,
      });
      target[key] = list;
    };
    for (const [key, bucket] of Object.entries(run.summary.byEngine || {})) add(byEngine, key, bucket);
    for (const [key, bucket] of Object.entries(run.summary.byLocale || {})) add(byLocale, key, bucket);
    for (const [key, bucket] of Object.entries(run.summary.byQuestion || {})) add(byQuestion, key, bucket);
  }

  return { byEngine, byLocale, byQuestion };
}
