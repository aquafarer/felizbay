import assert from 'node:assert/strict';
import {
  auditPageTarget,
  DEFAULT_ENDPOINTS,
  DEFAULT_PAGE_TARGETS,
  runGeoAudit,
  type FetchLike,
} from '../workers/automation-worker/src/geo-audit';
import { geoScore } from '../workers/automation-worker/src/geo-score';

const BASE = 'https://felizbay.com';

interface PageOptions {
  schema?: boolean;
  canonical?: boolean;
  hreflang?: boolean;
  description?: string;
}

function htmlPage(path: string, lang: string, options: PageOptions = {}): string {
  const { schema = true, canonical = true, hreflang = true, description } = options;
  const text = Array.from({ length: 90 }, (_, index) => `word${index}`).join(' ');
  const metaDescription =
    description ??
    'Felizbay drop stitch inflatable pools with rigid walls, quick setup, and practical buying guidance for families and wholesale buyers.';
  const canonicalHref = `${BASE}${path}`;
  const alternates = hreflang
    ? [
        `<link rel="alternate" hreflang="${lang}" href="${canonicalHref}">`,
        `<link rel="alternate" hreflang="x-default" href="${BASE}/">`,
        ...(lang === 'en' ? [`<link rel="alternate" hreflang="de" href="${BASE}/de/">`] : []),
      ].join('')
    : '';
  const jsonLd = schema
    ? `<script type="application/ld+json">${JSON.stringify({
        '@context': 'https://schema.org',
        '@graph': [
          { '@type': 'WebSite' },
          { '@type': 'Product' },
          { '@type': 'ProductGroup' },
          { '@type': 'ItemList' },
        ],
      })}</script>`
    : '';
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>Felizbay Drop Stitch Pool Guide</title><meta name="description" content="${metaDescription}"><meta name="robots" content="index,follow">${canonical ? `<link rel="canonical" href="${canonicalHref}">` : ''}${alternates}${jsonLd}</head><body><main><h1>Drop stitch pools</h1><p>${text}</p></main></body></html>`;
}

function endpointFixture(target: (typeof DEFAULT_ENDPOINTS)[number]): { body: string; type: string } {
  switch (target.kind) {
    case 'robots':
      return {
        type: 'text/plain; charset=utf-8',
        body: [
          'User-agent: GPTBot',
          'Allow: /',
          'Disallow: /internal/',
          'User-agent: ClaudeBot',
          'Allow: /',
          'User-agent: PerplexityBot',
          'Allow: /',
          `Sitemap: ${BASE}/sitemap-index.xml`,
        ].join('\n'),
      };
    case 'sitemap-index':
      return {
        type: 'application/xml',
        body: `<sitemapindex><sitemap><loc>${BASE}/sitemap-entity.xml</loc></sitemap><sitemap><loc>${BASE}/sitemap-products.xml</loc></sitemap></sitemapindex>`,
      };
    case 'sitemap-products':
      return {
        type: 'application/xml',
        body: `<urlset><url><loc>${BASE}/products/round-blue-drop-stitch-pool/</loc></url><url><loc>${BASE}/products/rectangular-drop-stitch-pool/</loc></url></urlset>`,
      };
    case 'llms-manifest':
      return {
        type: 'text/plain; charset=utf-8',
        body: `# Felizbay\n\n## Products\n\n- ${BASE}/products/\n- ${BASE}/llms-full.txt\n`,
      };
    case 'llms-full':
      return {
        type: 'text/plain; charset=utf-8',
        body: `# Felizbay\n\n${'Knowledge base content. '.repeat(400)}\n## Site Pages\n\n- ${BASE}/products/\n`,
      };
    case 'llms-index':
      return {
        type: 'text/plain; charset=utf-8',
        body: `# Felizbay Markdown Endpoint Index\n\n- ${BASE}/llms/products/round-blue-drop-stitch-pool\n- ${BASE}/llms/guides/how-to-choose-inflatable-pool\n`,
      };
    case 'entity':
      return {
        type: 'application/json',
        body: JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: 'Felizbay',
          url: BASE,
        }),
      };
    case 'markdown-product':
      return {
        type: 'text/markdown; charset=utf-8',
        body: `# Round Blue Drop Stitch Pool\n\n${'Real product specification and buying detail. '.repeat(40)}\n\nSource: ${BASE}/products/round-blue-drop-stitch-pool/\n`,
      };
  }
}

function createFixtures(): Map<string, { body: string; type: string }> {
  const fixtures = new Map<string, { body: string; type: string }>();
  for (const target of DEFAULT_PAGE_TARGETS) {
    fixtures.set(`${BASE}${target.path}`, {
      body: htmlPage(target.path, target.lang),
      type: 'text/html; charset=utf-8',
    });
  }
  for (const target of DEFAULT_ENDPOINTS) {
    fixtures.set(`${BASE}${target.path}`, endpointFixture(target));
  }
  return fixtures;
}

const fetchFromMap =
  (fixtures: Map<string, { body: string; type: string }>): FetchLike =>
  async (input) => {
    const fixture = fixtures.get(String(input));
    if (!fixture) {
      return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
    }
    return new Response(fixture.body, {
      status: 200,
      headers: { 'content-type': fixture.type },
    });
  };

class FakeR2 {
  store = new Map<string, string>();

  async put(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }
}

async function testScoreHandler(fixtures: Map<string, { body: string; type: string }>): Promise<void> {
  const bucket = new FakeR2();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) =>
    fetchFromMap(fixtures)(String(input))) as unknown as typeof fetch;
  try {
    const response = await geoScore({ DATA_BUCKET: bucket as unknown as R2Bucket });
    assert.equal(response.status, 200);
    const body = (await response.json()) as { schemaVersion: number; summary: { fail: number; unverifiable: number } };
    assert.equal(body.schemaVersion, 2);
    assert.equal(body.summary.fail, 0);
    assert.equal(body.summary.unverifiable, 0);
    const storedRaw = bucket.store.get('seo/scores/geo.json');
    assert.ok(storedRaw, 'GEO audit report should be persisted to R2');
    const stored = JSON.parse(storedRaw) as { schemaVersion: number; targets: unknown[] };
    assert.equal(stored.schemaVersion, 2);
    assert.ok(stored.targets.length > 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
}

async function main(): Promise<void> {
  const fixtures = createFixtures();
  const report = await runGeoAudit({
    baseUrl: BASE,
    fetchImpl: fetchFromMap(fixtures),
    now: () => new Date('2026-12-31T00:00:00.000Z'),
  });

  const failed = report.targets.flatMap((target) =>
    target.checks
      .filter((item) => item.status === 'fail')
      .map((item) => `${target.url} [${item.id}] ${item.evidence ? JSON.stringify(item.evidence) : ''}`)
  );
  assert.equal(report.summary.fail, 0, `Unexpected failed checks:\n${failed.join('\n')}`);
  assert.equal(report.summary.unverifiable, 0);
  assert.equal(report.targets.length, DEFAULT_PAGE_TARGETS.length + DEFAULT_ENDPOINTS.length);
  assert.ok(report.summary.pass > 100, `Expected many passing checks, got ${report.summary.pass}`);
  assert.equal(report.schemaVersion, 2);
  assert.ok(report.policy.includes('not an AI citation'));

  const pageTarget = DEFAULT_PAGE_TARGETS.find((target) => target.role === 'retail-product');
  assert.ok(pageTarget);
  const pageResult = report.targets.find((target) => target.url === `${BASE}${pageTarget.path}`);
  assert.ok(pageResult);
  assert.ok(pageResult.checks.some((item) => item.id === 'schema-expected' && item.status === 'pass'));
  assert.ok(pageResult.checks.some((item) => item.id === 'canonical' && item.status === 'pass'));
  assert.ok(pageResult.checks.some((item) => item.id === 'hreflang' && item.status === 'pass'));
  assert.ok(pageResult.checks.some((item) => item.id === 'visible-text' && item.status === 'pass'));

  const brokenHtml = htmlPage('/broken/', 'en', {
    schema: false,
    canonical: false,
    hreflang: false,
    description: 'Too short',
  });
  const broken = await auditPageTarget(
    BASE,
    { path: '/broken/', lang: 'en', role: 'broken', expectedSchema: ['Product'] },
    async () => new Response(brokenHtml, { status: 200, headers: { 'content-type': 'text/html' } }),
    1000,
    '2026-12-31T00:00:00.000Z'
  );
  for (const id of ['meta-description', 'canonical', 'hreflang', 'schema-jsonld', 'schema-expected']) {
    const result = broken.checks.find((item) => item.id === id);
    assert.ok(result, `Missing check ${id}`);
    assert.equal(result.status, 'fail', `${id} should fail`);
    assert.ok(result.recommendation, `${id} should include a fix recommendation`);
  }

  const offline = await auditPageTarget(
    BASE,
    { path: '/', lang: 'en', role: 'home' },
    async () => {
      throw new Error('offline');
    },
    100,
    '2026-12-31T00:00:00.000Z'
  );
  assert.equal(offline.status, null);
  assert.equal(offline.checks[0].id, 'http-status');
  assert.equal(offline.checks[0].status, 'unverifiable');
  assert.equal(offline.summary.unverifiable, 1);
  assert.equal(offline.summary.fail, 0);

  await testScoreHandler(fixtures);

  console.log(
    `[geo-audit] OK — ${report.summary.targets} targets, ${report.summary.checks} checks, ` +
      `${report.summary.pass} pass / ${report.summary.fail} fail / ${report.summary.unverifiable} unverifiable`
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
