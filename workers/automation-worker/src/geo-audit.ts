import { countWords, decodeHtmlEntities, extractVisibleText, normalizeForEvidence, normalizeText } from './geo-html';

export type CheckStatus = 'pass' | 'fail' | 'unverifiable';

export interface GeoCheck {
  id: string;
  status: CheckStatus;
  evidence: Record<string, unknown>;
  recommendation?: string;
}

export interface GeoTargetResult {
  category: 'page' | 'machine';
  role: string;
  url: string;
  status: number | null;
  finalUrl: string | null;
  contentType: string | null;
  checkedAt: string;
  durationMs: number;
  error?: string;
  checks: GeoCheck[];
  summary: {
    pass: number;
    fail: number;
    unverifiable: number;
  };
}

export interface GeoAuditReport {
  schemaVersion: 2;
  generatedAt: string;
  baseUrl: string;
  siteUrl: string;
  policy: string;
  summary: {
    targets: number;
    checks: number;
    pass: number;
    fail: number;
    unverifiable: number;
    verifiablePassRate: number | null;
  };
  targets: GeoTargetResult[];
  recommendations: string[];
}

export interface PageTarget {
  path: string;
  lang: string;
  role: string;
  expectedSchema?: string[];
}

export type EndpointKind =
  | 'robots'
  | 'sitemap-index'
  | 'sitemap-products'
  | 'llms-manifest'
  | 'llms-full'
  | 'llms-index'
  | 'entity'
  | 'markdown-product';

export interface EndpointTarget {
  path: string;
  kind: EndpointKind;
  role: string;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface GeoAuditOptions {
  baseUrl?: string;
  siteUrl?: string;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  concurrency?: number;
  pageTargets?: PageTarget[];
  endpoints?: EndpointTarget[];
  now?: () => Date;
}

export const DEFAULT_PAGE_TARGETS: PageTarget[] = [
  { path: '/', lang: 'en', role: 'home' },
  { path: '/about/', lang: 'en', role: 'about' },
  { path: '/contact/', lang: 'en', role: 'contact' },
  { path: '/products/', lang: 'en', role: 'product-catalog', expectedSchema: ['ItemList'] },
  {
    path: '/products/round-blue-drop-stitch-pool/',
    lang: 'en',
    role: 'retail-product',
    expectedSchema: ['Product', 'ProductGroup'],
  },
  {
    path: '/products/rectangular-drop-stitch-pool/',
    lang: 'en',
    role: 'wholesale-product',
    expectedSchema: ['Product', 'ProductGroup'],
  },
  { path: '/products/compare/', lang: 'en', role: 'product-comparison' },
  { path: '/guides/how-to-choose-inflatable-pool/', lang: 'en', role: 'procurement-guide' },
  { path: '/de/', lang: 'de', role: 'localized-home' },
  { path: '/de/about/', lang: 'de', role: 'localized-about' },
  {
    path: '/de/products/round-blue-drop-stitch-pool/',
    lang: 'de',
    role: 'localized-retail-product',
    expectedSchema: ['Product', 'ProductGroup'],
  },
  { path: '/es/', lang: 'es', role: 'localized-home' },
  { path: '/es/about/', lang: 'es', role: 'localized-about' },
  {
    path: '/es/products/rectangular-drop-stitch-pool/',
    lang: 'es',
    role: 'localized-wholesale-product',
    expectedSchema: ['Product', 'ProductGroup'],
  },
  { path: '/fr/', lang: 'fr', role: 'localized-home' },
  { path: '/fr/about/', lang: 'fr', role: 'localized-about' },
  { path: '/ar/', lang: 'ar', role: 'localized-home' },
  { path: '/ar/about/', lang: 'ar', role: 'localized-about' },
];

export const DEFAULT_ENDPOINTS: EndpointTarget[] = [
  { path: '/robots.txt', kind: 'robots', role: 'robots' },
  { path: '/sitemap-index.xml', kind: 'sitemap-index', role: 'sitemap-index' },
  { path: '/sitemap-products.xml', kind: 'sitemap-products', role: 'sitemap-products' },
  { path: '/llms.txt', kind: 'llms-manifest', role: 'llms-manifest' },
  { path: '/llms-full.txt', kind: 'llms-full', role: 'llms-full' },
  { path: '/llms-index', kind: 'llms-index', role: 'llms-markdown-index' },
  { path: '/.well-known/entity.json', kind: 'entity', role: 'entity-graph' },
  {
    path: '/llms/products/round-blue-drop-stitch-pool',
    kind: 'markdown-product',
    role: 'markdown-product',
  },
];

interface ObservedResponse {
  status: number | null;
  finalUrl: string | null;
  contentType: string | null;
  body: string;
  error?: string;
  durationMs: number;
}

function check(
  id: string,
  status: CheckStatus,
  evidence: Record<string, unknown>,
  recommendation?: string
): GeoCheck {
  return status === 'pass' || !recommendation
    ? { id, status, evidence }
    : { id, status, evidence, recommendation };
}

function summarizeChecks(checks: GeoCheck[]): GeoTargetResult['summary'] {
  return {
    pass: checks.filter((c) => c.status === 'pass').length,
    fail: checks.filter((c) => c.status === 'fail').length,
    unverifiable: checks.filter((c) => c.status === 'unverifiable').length,
  };
}

function joinUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

async function fetchObserved(url: string, fetchImpl: FetchLike, timeoutMs: number): Promise<ObservedResponse> {
  const startedAt = Date.now();
  try {
    const response = await fetchImpl(url, {
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/json,text/plain,application/xml,*/*',
        'User-Agent': 'Felizbay-GEO-Audit/2.0 (+https://felizbay.com)',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
    const body = await response.text();
    return {
      status: response.status,
      finalUrl: response.url || url,
      contentType: response.headers.get('content-type'),
      body,
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      status: null,
      finalUrl: null,
      contentType: null,
      body: '',
      error: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
    };
  }
}

function parseAttributes(tag: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRe = /([a-z_:][-a-z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
  let match: RegExpExecArray | null;
  while ((match = attrRe.exec(tag)) !== null) {
    attrs[match[1].toLowerCase()] = decodeHtmlEntities(match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attrs;
}

function extractLinkTags(html: string): Record<string, string>[] {
  return (html.match(/<link\b[^>]*>/gi) || []).map((tag) => parseAttributes(tag));
}

function extractMetaTags(html: string): Record<string, string>[] {
  return (html.match(/<meta\b[^>]*>/gi) || []).map((tag) => parseAttributes(tag));
}

function extractTitle(html: string): string {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return match ? normalizeText(match[1]) : '';
}

function extractMetaDescription(html: string): string {
  const tag = extractMetaTags(html).find((attrs) => (attrs.name || '').toLowerCase() === 'description');
  return normalizeText(tag?.content || '');
}

function extractHtmlLang(html: string): string {
  const match = html.match(/<html\b([^>]*)>/i);
  return (match ? parseAttributes(`<html ${match[1]}>`).lang || '' : '').trim();
}

function normalizeLang(lang: string): string {
  return lang.trim().toLowerCase().split(/[-_]/)[0] || '';
}

function extractCanonical(html: string): string {
  const tag = extractLinkTags(html).find((attrs) => (attrs.rel || '').toLowerCase().split(/\s+/).includes('canonical'));
  return (tag?.href || '').trim();
}

function extractAlternates(html: string): { hreflang: string; href: string }[] {
  return extractLinkTags(html)
    .filter((attrs) => (attrs.rel || '').toLowerCase().split(/\s+/).includes('alternate') && Boolean(attrs.hreflang))
    .map((attrs) => ({ hreflang: (attrs.hreflang || '').trim(), href: (attrs.href || '').trim() }));
}

function normalizeUrlForCompare(raw: string, baseUrl: string): string | null {
  try {
    const url = new URL(raw, baseUrl);
    url.hash = '';
    if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/, '');
    return url.href;
  } catch {
    return null;
  }
}

function extractRobotsMeta(html: string): string {
  const tag = extractMetaTags(html).find((attrs) => (attrs.name || '').toLowerCase() === 'robots');
  return normalizeText(tag?.content || '').toLowerCase();
}

function collectSchemaTypes(value: unknown, types: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value) collectSchemaTypes(item, types);
    return;
  }
  if (!value || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  const typeValue = record['@type'];
  if (typeof typeValue === 'string') types.add(typeValue);
  else if (Array.isArray(typeValue)) {
    for (const item of typeValue) if (typeof item === 'string') types.add(item);
  }
  for (const key of Object.keys(record)) {
    if (key !== '@type') collectSchemaTypes(record[key], types);
  }
}

function extractJsonLd(html: string): { blockCount: number; validBlocks: number; types: string[]; errors: string[] } {
  const types = new Set<string>();
  const errors: string[] = [];
  let blockCount = 0;
  let validBlocks = 0;
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRe.exec(html)) !== null) {
    const attrs = parseAttributes(`<script ${match[1]}>`);
    if ((attrs.type || '').toLowerCase().split(';')[0].trim() !== 'application/ld+json') continue;
    blockCount += 1;
    try {
      collectSchemaTypes(JSON.parse(match[2]), types);
      validBlocks += 1;
    } catch (error) {
      errors.push(error instanceof Error ? error.message : 'Invalid JSON-LD');
    }
  }
  return { blockCount, validBlocks, types: Array.from(types), errors: errors.slice(0, 3) };
}

function extractXmlLocs(xml: string): string[] {
  return Array.from(xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)).map((match) => match[1].trim());
}

function httpStatusCheck(observed: ObservedResponse): GeoCheck {
  if (observed.status === null) {
    return check(
      'http-status',
      'unverifiable',
      {
        error: observed.error || 'Network or timeout error',
        requestDurationMs: observed.durationMs,
      },
      'Retry the audit from a Worker with outbound access; confirm DNS/TLS and that the site is reachable.'
    );
  }
  if (observed.status === 200) {
    return check('http-status', 'pass', {
      status: observed.status,
      finalUrl: observed.finalUrl,
      durationMs: observed.durationMs,
    });
  }
  return check(
    'http-status',
    'fail',
    {
      status: observed.status,
      finalUrl: observed.finalUrl,
      bodySample: normalizeText(observed.body).slice(0, 180),
    },
    `Return HTTP 200 for ${observed.finalUrl || 'this URL'}; current status is ${observed.status}.`
  );
}

function contentTypeCheck(observed: ObservedResponse, accepted: string[], fix: string): GeoCheck {
  const contentType = (observed.contentType || '').toLowerCase();
  const passed = accepted.some((value) => contentType.includes(value));
  return check(
    'content-type',
    passed ? 'pass' : 'fail',
    { contentType: observed.contentType },
    passed ? undefined : fix
  );
}

function finishTarget(
  target: { category: 'page' | 'machine'; role: string; url: string },
  observed: ObservedResponse,
  checks: GeoCheck[],
  checkedAt: string
): GeoTargetResult {
  return {
    category: target.category,
    role: target.role,
    url: target.url,
    status: observed.status,
    finalUrl: observed.finalUrl,
    contentType: observed.contentType,
    checkedAt,
    durationMs: observed.durationMs,
    ...(observed.error ? { error: observed.error } : {}),
    checks,
    summary: summarizeChecks(checks),
  };
}

export async function auditPageTarget(
  baseUrl: string,
  target: PageTarget,
  fetchImpl: FetchLike,
  timeoutMs: number,
  checkedAt: string,
  siteUrl: string = baseUrl
): Promise<GeoTargetResult> {
  const url = joinUrl(baseUrl, target.path);
  const observed = await fetchObserved(url, fetchImpl, timeoutMs);
  const checks: GeoCheck[] = [httpStatusCheck(observed)];
  const identity = { category: 'page' as const, role: target.role, url };

  if (observed.status !== 200) return finishTarget(identity, observed, checks, checkedAt);

  checks.push(
    contentTypeCheck(
      observed,
      ['text/html', 'application/xhtml+xml'],
      'Serve HTML with Content-Type: text/html; charset=utf-8 for this page.'
    )
  );
  if (!/html/i.test(observed.contentType || '')) return finishTarget(identity, observed, checks, checkedAt);

  const html = observed.body;
  const lang = extractHtmlLang(html);
  checks.push(
    check(
      'lang-attribute',
      normalizeLang(lang) === normalizeLang(target.lang) ? 'pass' : 'fail',
      { expected: target.lang, actual: lang || null },
      `Set <html lang="${target.lang}"> to match the URL locale.`
    )
  );

  const title = extractTitle(html);
  const titleLength = title.length;
  const titlePass = titleLength >= 10 && titleLength <= 70;
  checks.push(
    check(
      'title',
      titlePass ? 'pass' : 'fail',
      { length: titleLength, text: title.slice(0, 120) },
      title
        ? `Rewrite the title to 10-70 characters (currently ${titleLength}).`
        : 'Add a unique <title> for this page.'
    )
  );

  const description = extractMetaDescription(html);
  const descriptionLength = description.length;
  const descriptionPass = descriptionLength >= 50 && descriptionLength <= 160;
  checks.push(
    check(
      'meta-description',
      descriptionPass ? 'pass' : 'fail',
      { length: descriptionLength, text: description.slice(0, 200) },
      description
        ? `Rewrite the meta description to 50-160 characters (currently ${descriptionLength}).`
        : 'Add a unique meta description of 50-160 characters.'
    )
  );

  const robotsMeta = extractRobotsMeta(html);
  const indexable = !/(^|[\s,])noindex($|[\s,])/.test(robotsMeta);
  checks.push(
    check(
      'indexability',
      indexable ? 'pass' : 'fail',
      { robotsMeta: robotsMeta || null },
      'Remove noindex from this core page so it can appear in search and AI retrieval.'
    )
  );

  const canonical = extractCanonical(html);
  const expectedCanonical = normalizeUrlForCompare(joinUrl(siteUrl, target.path), url);
  const canonicalNormalized = canonical ? normalizeUrlForCompare(canonical, url) : null;
  const canonicalPass = Boolean(canonicalNormalized && canonicalNormalized === expectedCanonical);
  checks.push(
    check(
      'canonical',
      canonicalPass ? 'pass' : 'fail',
      { canonical: canonical || null, expected: expectedCanonical },
      canonical
        ? 'Point rel=canonical at the page’s own final URL.'
        : 'Add a self-referencing rel=canonical link.'
    )
  );

  const alternates = extractAlternates(html);
  const uniqueLanguages = new Set(alternates.map((item) => item.hreflang.toLowerCase()));
  const selfAlternate = alternates.some(
    (item) =>
      normalizeLang(item.hreflang) === normalizeLang(target.lang) &&
      normalizeUrlForCompare(item.href, url) === expectedCanonical
  );
  const xDefaultAlternate = alternates.find((item) => item.hreflang.toLowerCase() === 'x-default');
  const hasXDefault = Boolean(xDefaultAlternate && normalizeUrlForCompare(xDefaultAlternate.href, url));
  const hreflangPass = alternates.length >= 2 && uniqueLanguages.size >= 2 && selfAlternate && hasXDefault;
  checks.push(
    check(
      'hreflang',
      hreflangPass ? 'pass' : 'fail',
      {
        count: alternates.length,
        uniqueLanguages: uniqueLanguages.size,
        selfAlternate,
        hasXDefault,
        xDefaultHref: xDefaultAlternate?.href || null,
        sample: alternates.slice(0, 6),
      },
      !alternates.length
        ? 'Add reciprocal hreflang links (including x-default) for this page and its translations.'
        : 'Ensure hreflang includes this locale pointing at the canonical URL, x-default, and reciprocal alternates.'
    )
  );

  const jsonLd = extractJsonLd(html);
  const schemaPass = jsonLd.errors.length === 0 && jsonLd.validBlocks > 0 && jsonLd.types.length > 0;
  checks.push(
    check(
      'schema-jsonld',
      schemaPass ? 'pass' : 'fail',
      {
        blockCount: jsonLd.blockCount,
        validBlocks: jsonLd.validBlocks,
        types: jsonLd.types.slice(0, 20),
        errors: jsonLd.errors,
      },
      jsonLd.errors.length > 0
        ? 'Fix malformed JSON-LD blocks; JSON.parse failed on at least one block.'
        : 'Add valid schema.org JSON-LD describing this page (Organization, WebSite, Product, FAQPage, etc.).'
    )
  );

  if (target.expectedSchema && target.expectedSchema.length > 0) {
    const matched = target.expectedSchema.filter((type) => jsonLd.types.includes(type));
    checks.push(
      check(
        'schema-expected',
        matched.length > 0 ? 'pass' : 'fail',
        { expected: target.expectedSchema, matched, observedTypes: jsonLd.types.slice(0, 20) },
        `Add a ${target.expectedSchema.join(' or ')} JSON-LD node for this page type.`
      )
    );
  }

  const hasMain = /<main\b/i.test(html);
  checks.push(
    check(
      'main-landmark',
      hasMain ? 'pass' : 'fail',
      { hasMain },
      'Wrap the primary content in a <main> landmark so parsers can separate it from navigation.'
    )
  );

  const visibleText = extractVisibleText(html);
  const words = countWords(visibleText);
  checks.push(
    check(
      'visible-text',
      words >= 60 ? 'pass' : 'fail',
      { words, sample: visibleText.slice(0, 240) },
      `Add substantive visible body copy (at least 60 words; observed ${words}).`
    )
  );

  return finishTarget(identity, observed, checks, checkedAt);
}

export async function auditEndpointTarget(
  baseUrl: string,
  target: EndpointTarget,
  fetchImpl: FetchLike,
  timeoutMs: number,
  checkedAt: string,
  siteUrl: string = baseUrl
): Promise<GeoTargetResult> {
  const url = joinUrl(baseUrl, target.path);
  const observed = await fetchObserved(url, fetchImpl, timeoutMs);
  const checks: GeoCheck[] = [httpStatusCheck(observed)];
  const identity = { category: 'machine' as const, role: target.role, url };

  if (observed.status !== 200) return finishTarget(identity, observed, checks, checkedAt);

  const body = observed.body;
  const bodyText = normalizeForEvidence(body);

  switch (target.kind) {
    case 'robots': {
      checks.push(
        contentTypeCheck(
          observed,
          ['text/plain'],
          'Serve robots.txt as text/plain; charset=utf-8.'
        )
      );
      const expectedSitemap = `${siteUrl.replace(/\/+$/, '')}/sitemap-index.xml`;
      const sitemapLine = `sitemap: ${expectedSitemap.toLowerCase()}`;
      const hasSitemap = bodyText.includes(sitemapLine);
      checks.push(
        check(
          'robots-sitemap',
          hasSitemap ? 'pass' : 'fail',
          { expected: expectedSitemap, sitemapLines: body.split(/\r?\n/).filter((line) => /^sitemap\s*:/i.test(line.trim())).slice(0, 5) },
          `Declare "Sitemap: ${expectedSitemap}" in robots.txt.`
        )
      );
      const bots = ['GPTBot', 'ClaudeBot', 'PerplexityBot'];
      const presentBots = bots.filter((bot) => bodyText.includes(`user-agent: ${bot.toLowerCase()}`));
      const aiAllowed = presentBots.length === bots.length && bodyText.includes('allow: /');
      checks.push(
        check(
          'robots-ai-bots',
          aiAllowed ? 'pass' : 'fail',
          { required: bots, present: presentBots, hasAllowRoot: bodyText.includes('allow: /') },
          'Add explicit User-agent sections for GPTBot, ClaudeBot, and PerplexityBot allowing / and blocking private paths.'
        )
      );
      break;
    }
    case 'sitemap-index': {
      checks.push(
        contentTypeCheck(observed, ['xml'], 'Serve sitemap-index.xml with an XML Content-Type.')
      );
      const locs = extractXmlLocs(body);
      const hasProductSitemap = locs.some((loc) => loc.includes('/sitemap-products.xml'));
      const passed = /<sitemapindex\b/i.test(body) && locs.length >= 2 && hasProductSitemap;
      checks.push(
        check(
          'sitemap-index-valid',
          passed ? 'pass' : 'fail',
          { locs: locs.length, hasProductSitemap, sample: locs.slice(0, 8) },
          'Return a valid sitemapindex listing the entity, product, and content sitemap shards.'
        )
      );
      break;
    }
    case 'sitemap-products': {
      checks.push(
        contentTypeCheck(observed, ['xml'], 'Serve sitemap-products.xml with an XML Content-Type.')
      );
      const locs = extractXmlLocs(body);
      const required = [
        joinUrl(siteUrl, '/products/round-blue-drop-stitch-pool/'),
        joinUrl(siteUrl, '/products/rectangular-drop-stitch-pool/'),
      ];
      const found = required.filter((urlToFind) => locs.includes(urlToFind));
      checks.push(
        check(
          'sitemap-product-coverage',
          found.length === required.length ? 'pass' : 'fail',
          { locs: locs.length, required, found },
          'List both core retail and wholesale product URLs in sitemap-products.xml.'
        )
      );
      break;
    }
    case 'llms-manifest': {
      checks.push(
        contentTypeCheck(
          observed,
          ['text/plain', 'text/markdown'],
          'Serve llms.txt as text/plain or text/markdown.'
        )
      );
      const startsWithHeading = /^#\s+Felizbay/m.test(body.trim());
      const hasProducts = bodyText.includes('/products/');
      const hasFull = bodyText.includes('/llms-full.txt');
      checks.push(
        check(
          'llms-manifest',
          startsWithHeading && hasProducts && hasFull ? 'pass' : 'fail',
          {
            bytes: body.length,
            startsWithHeading,
            hasProducts,
            hasFull,
            sample: normalizeText(body).slice(0, 220),
          },
          'Keep llms.txt as a curated markdown manifest that links /products/, /llms-full.txt, and core knowledge pages.'
        )
      );
      break;
    }
    case 'llms-full': {
      checks.push(
        contentTypeCheck(
          observed,
          ['text/plain', 'text/markdown'],
          'Serve llms-full.txt as text/plain or text/markdown.'
        )
      );
      const hasSitePages = /^##\s+Site Pages/m.test(body);
      const hasProductLinks = bodyText.includes('/products/');
      checks.push(
        check(
          'llms-full-content',
          body.length >= 5000 && hasSitePages && hasProductLinks ? 'pass' : 'fail',
          {
            bytes: body.length,
            hasSitePages,
            hasProductLinks,
            sample: normalizeText(body).slice(0, 220),
          },
          'Generate llms-full.txt with the full knowledge base, a Site Pages section, and product URLs.'
        )
      );
      break;
    }
    case 'llms-index': {
      checks.push(
        contentTypeCheck(
          observed,
          ['text/plain', 'text/markdown'],
          'Serve llms-index as text/plain or text/markdown.'
        )
      );
      const hasProductMarkdown = bodyText.includes('/llms/products/');
      const hasGuideMarkdown = bodyText.includes('/llms/guides/');
      checks.push(
        check(
          'llms-markdown-index',
          hasProductMarkdown && hasGuideMarkdown ? 'pass' : 'fail',
          { bytes: body.length, hasProductMarkdown, hasGuideMarkdown, sample: normalizeText(body).slice(0, 220) },
          'List product and guide markdown endpoints in /llms-index.'
        )
      );
      break;
    }
    case 'entity': {
      checks.push(
        contentTypeCheck(
          observed,
          ['application/json', 'application/ld+json'],
          'Serve entity.json as application/json or application/ld+json.'
        )
      );
      let parsed: unknown = null;
      let parseError: string | null = null;
      try {
        parsed = JSON.parse(body);
      } catch (error) {
        parseError = error instanceof Error ? error.message : 'Invalid JSON';
      }
      const record = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
      const name = typeof record?.name === 'string' ? record.name : null;
      const entityUrl = typeof record?.url === 'string' ? record.url : null;
      const entityType = typeof record?.['@type'] === 'string' ? (record['@type'] as string) : null;
      checks.push(
        check(
          'entity-json',
          Boolean(record) && Boolean(name) && Boolean(entityUrl) && Boolean(entityType)
            ? 'pass'
            : 'fail',
          {
            parseError,
            keys: record ? Object.keys(record).slice(0, 20) : [],
            type: entityType,
            name,
            url: entityUrl,
          },
          'Serve a valid Organization JSON-LD entity with @type, name, url, sameAs, and makesOffer.'
        )
      );
      break;
    }
    case 'markdown-product': {
      checks.push(
        contentTypeCheck(
          observed,
          ['text/markdown', 'text/plain'],
          'Serve markdown product endpoints with Content-Type: text/markdown; charset=utf-8.'
        )
      );
      const startsWithHeading = /^#\s+\S/m.test(body.trim());
      const hasSource = /\nSource:\s+https?:\/\//i.test(body);
      const hasBody = body.length >= 400;
      checks.push(
        check(
          'markdown-document',
          startsWithHeading && hasSource && hasBody ? 'pass' : 'fail',
          { bytes: body.length, startsWithHeading, hasSource, sample: normalizeText(body).slice(0, 260) },
          'Emit a markdown H1, real product facts, and a Source URL from the product markdown endpoint.'
        )
      );
      break;
    }
  }

  return finishTarget(identity, observed, checks, checkedAt);
}

async function mapConcurrent<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(Math.max(limit, 1), items.length);
  const workers = Array.from({ length: workerCount }, async () => {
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

export async function runGeoAudit(options: GeoAuditOptions = {}): Promise<GeoAuditReport> {
  const baseUrl = (options.baseUrl || 'https://felizbay.com').replace(/\/+$/, '');
  const siteUrl = (options.siteUrl || baseUrl).replace(/\/+$/, '');
  const fetchImpl: FetchLike = options.fetchImpl || ((input, init) => fetch(input, init));
  const timeoutMs = options.timeoutMs ?? 12000;
  const concurrency = options.concurrency ?? 4;
  const now = options.now || (() => new Date());
  const checkedAt = now().toISOString();
  const pageTargets = options.pageTargets || DEFAULT_PAGE_TARGETS;
  const endpoints = options.endpoints || DEFAULT_ENDPOINTS;

  const pages = await mapConcurrent(pageTargets, concurrency, (target) =>
    auditPageTarget(baseUrl, target, fetchImpl, timeoutMs, checkedAt, siteUrl)
  );
  const machine = await mapConcurrent(endpoints, concurrency, (target) =>
    auditEndpointTarget(baseUrl, target, fetchImpl, timeoutMs, checkedAt, siteUrl)
  );

  const targets = [...pages, ...machine];
  const checks = targets.flatMap((target) => target.checks);
  const pass = checks.filter((item) => item.status === 'pass').length;
  const fail = checks.filter((item) => item.status === 'fail').length;
  const unverifiable = checks.filter((item) => item.status === 'unverifiable').length;
  const verifiable = pass + fail;
  const recommendations = Array.from(
    new Set(
      targets.flatMap((target) =>
        target.checks
          .filter((item) => item.status !== 'pass' && item.recommendation)
          .map((item) => `${target.url} [${item.id}] ${item.recommendation}`)
      )
    )
  );

  return {
    schemaVersion: 2,
    generatedAt: checkedAt,
    baseUrl,
    siteUrl,
    policy:
      'Crawler observations only. pass/fail/unverifiable are per-check evidence states, not an AI citation or ranking score.',
    summary: {
      targets: targets.length,
      checks: checks.length,
      pass,
      fail,
      unverifiable,
      verifiablePassRate: verifiable > 0 ? Number(((pass / verifiable) * 100).toFixed(1)) : null,
    },
    targets,
    recommendations,
  };
}
