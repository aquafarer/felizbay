import { extractVisibleText, normalizeForEvidence } from './geo-html';

interface Env {
  DATA_BUCKET: R2Bucket;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

interface GroundedQuestion {
  q: string;
  a: string;
  evidence: string;
}

interface GroundedFaq {
  type: 'faq';
  slug: string;
  sourceUrl: string;
  generatedAt: string;
  verifiedAt: string;
  questions: GroundedQuestion[];
  markdown: string;
}

interface SkippedTemplate {
  slug: string | null;
  type: string | null;
  reason: string;
  details?: string;
}

const DEFAULT_ALLOWED_HOSTS = ['felizbay.com', 'www.felizbay.com'];

function asTrimmedString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeQuestions(value: unknown): GroundedQuestion[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const questions: GroundedQuestion[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') return null;
    const record = raw as Record<string, unknown>;
    const q = asTrimmedString(record.q);
    const a = asTrimmedString(record.a);
    const evidence = asTrimmedString(record.evidence);
    if (!q || !a || evidence.length < 12) return null;
    questions.push({ q, a, evidence });
  }
  return questions;
}

function renderMarkdown(slug: string, sourceUrl: string, generatedAt: string, questions: GroundedQuestion[]): string {
  const lines: string[] = [`# FAQ: ${slug}`, '', `Source: ${sourceUrl}`, `Verified: ${generatedAt}`, ''];
  for (const item of questions) {
    lines.push(`## ${item.q}`, '', item.a, '', `Evidence: "${item.evidence}"`, '');
  }
  return lines.join('\n').trim();
}

export async function generateGroundedFaq(
  templates: unknown,
  fetchImpl: FetchLike,
  generatedAt: string,
  allowedHosts: string[] = DEFAULT_ALLOWED_HOSTS
): Promise<{ items: GroundedFaq[]; skipped: SkippedTemplate[] }> {
  const items: GroundedFaq[] = [];
  const skipped: SkippedTemplate[] = [];

  if (!Array.isArray(templates)) {
    return {
      items,
      skipped: [{ slug: null, type: null, reason: 'invalid_template_index', details: 'Expected an array.' }],
    };
  }

  const hostAllowList = new Set(allowedHosts.map((host) => host.toLowerCase()));

  for (const raw of templates) {
    if (!raw || typeof raw !== 'object') {
      skipped.push({ slug: null, type: null, reason: 'invalid_template', details: 'Template is not an object.' });
      continue;
    }
    const tpl = raw as Record<string, unknown>;
    const slug = asTrimmedString(tpl.slug) || null;
    const type = asTrimmedString(tpl.type) || null;
    if (type !== 'faq') {
      skipped.push({ slug, type, reason: 'unsupported_type', details: 'Only evidence-grounded FAQ templates are emitted.' });
      continue;
    }
    if (!slug) {
      skipped.push({ slug, type, reason: 'missing_slug' });
      continue;
    }

    const sourceUrl = asTrimmedString(tpl.sourceUrl);
    let parsedSource: URL;
    if (!sourceUrl) {
      skipped.push({ slug, type, reason: 'missing_source_url' });
      continue;
    }
    try {
      parsedSource = new URL(sourceUrl);
    } catch {
      skipped.push({ slug, type, reason: 'invalid_source_url', details: sourceUrl });
      continue;
    }
    if (!/^https?:$/.test(parsedSource.protocol) || !hostAllowList.has(parsedSource.hostname.toLowerCase())) {
      skipped.push({ slug, type, reason: 'source_url_not_allowed', details: sourceUrl });
      continue;
    }

    const questions = normalizeQuestions(tpl.questions);
    if (!questions) {
      skipped.push({
        slug,
        type,
        reason: 'invalid_questions',
        details: 'Each question needs q, a, and an evidence quote of at least 12 characters.',
      });
      continue;
    }

    let sourceText: string;
    try {
      const response = await fetchImpl(sourceUrl, {
        headers: { Accept: 'text/html,text/markdown,text/plain;q=0.9,*/*;q=0.5' },
        redirect: 'follow',
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) {
        skipped.push({ slug, type, reason: 'source_unreachable', details: `HTTP ${response.status}` });
        continue;
      }
      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (!/text\/html|text\/markdown|text\/plain/.test(contentType)) {
        skipped.push({ slug, type, reason: 'source_not_text', details: contentType || 'unknown content-type' });
        continue;
      }
      sourceText = normalizeForEvidence(extractVisibleText(await response.text()));
    } catch (error) {
      skipped.push({
        slug,
        type,
        reason: 'source_unreachable',
        details: error instanceof Error ? error.message : String(error),
      });
      continue;
    }

    const missingEvidence = questions.filter((item) => !sourceText.includes(normalizeForEvidence(item.evidence)));
    if (missingEvidence.length > 0) {
      skipped.push({
        slug,
        type,
        reason: 'evidence_not_found',
        details: missingEvidence.map((item) => item.evidence).slice(0, 3).join(' | '),
      });
      continue;
    }

    items.push({
      type: 'faq',
      slug,
      sourceUrl,
      generatedAt,
      verifiedAt: generatedAt,
      questions,
      markdown: renderMarkdown(slug, sourceUrl, generatedAt, questions),
    });
  }

  return { items, skipped };
}

export async function geoGenerator(env: Env): Promise<Response> {
  const generated = new Date().toISOString();

  try {
    const templatesObj = await env.DATA_BUCKET.get('geo/templates/index.json');
    let templates: unknown = [];
    if (templatesObj) {
      const parsed: unknown = await templatesObj.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const record = parsed as Record<string, unknown>;
        templates = Array.isArray(record.templates) ? record.templates : parsed;
      } else {
        templates = parsed;
      }
    }

    const { items, skipped } = await generateGroundedFaq(templates, (input, init) => fetch(input, init), generated);

    await env.DATA_BUCKET.put(
      'geo/generated/index.json',
      JSON.stringify({
        generated,
        count: items.length,
        skippedCount: skipped.length,
        items,
        skipped,
      })
    );

    return new Response(
      JSON.stringify({
        success: true,
        generated,
        count: items.length,
        skippedCount: skipped.length,
        skipped,
      }),
      {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      }
    );
  } catch (e) {
    return new Response(JSON.stringify({ success: false, error: e instanceof Error ? e.message : 'Unknown' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
}
