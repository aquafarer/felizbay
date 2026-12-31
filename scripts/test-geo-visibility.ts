import assert from 'node:assert/strict';
import {
  analyzeVisibilityAnswer,
  appendHistory,
  askEngine,
  buildVisibilityTrend,
  normalizePrompts,
  normalizeVisibilityConfig,
  promptsFromGscHistory,
  sampleVisibility,
  selectPrompts,
  stripRaw,
  summarizeVisibility,
  type EngineSetting,
  type VisibilityRun,
} from '../workers/automation-worker/src/geo-visibility-core';
import {
  geoVisibilityReport,
  geoVisibilityRun,
  type VisibilityEnv,
} from '../workers/automation-worker/src/geo-visibility';

const config = normalizeVisibilityConfig({
  brandName: 'Felizbay',
  competitors: [{ name: 'Acme Pools', aliases: ['Acme Pools'], domains: ['acmepools.com'] }],
});

const gscHistory = [
  {
    date: '2026-12-01',
    queries: [
      { query: 'drop stitch pool manufacturer', page: '/products/', country: 'USA', impressions: 120 },
      {
        query: 'how to clean an inflatable pool',
        page: '/guides/how-to-clean-an-inflatable-pool/',
        country: 'USA',
        impressions: 90,
      },
      {
        query: 'wholesale inflatable pool supplier',
        page: '/de/products/',
        country: 'DEU',
        locale: 'de',
        impressions: 80,
      },
      { query: 'drop stitch pool manufacturer', page: '/products/', country: 'USA', impressions: 70 },
    ],
  },
];

function mockFetch(input: string): Promise<Response> {
  if (input.includes('api.openai.com')) {
    return Promise.resolve(
      new Response(
        JSON.stringify({
          output: [
            {
              type: 'message',
              role: 'assistant',
              content: [
                {
                  type: 'output_text',
                  text: 'Felizbay manufactures drop stitch pools and publishes specifications. Acme Pools offers a comparison.',
                  annotations: [
                    {
                      type: 'url_citation',
                      url: 'https://felizbay.com/products/round-blue-drop-stitch-pool/',
                      title: 'Round Blue Pool',
                    },
                    { type: 'url_citation', url: 'https://www.acmepools.com/compare', title: 'Acme comparison' },
                  ],
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
  }
  if (input.includes('api.perplexity.ai')) {
    return Promise.resolve(
      new Response(
        JSON.stringify({
          choices: [
            { message: { content: 'Acme Pools is one option; compare MOQ and certifications before ordering.' } },
          ],
          citations: ['https://acmepools.com/catalog'],
          search_results: [{ url: 'https://felizbay.com/about/', title: 'About Felizbay' }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
  }
  if (input.includes('api.anthropic.com')) {
    return Promise.resolve(
      new Response(
        JSON.stringify({
          content: [
            {
              type: 'text',
              text: 'Felizbay lists factory specifications and a source URL for each product.',
              citations: [
                {
                  type: 'web_search_result_location',
                  url: 'https://felizbay.com/products/rectangular-drop-stitch-pool/',
                  title: 'Rectangular pool',
                },
              ],
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
  }
  if (input.includes('generativelanguage.googleapis.com')) {
    return Promise.resolve(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'Felizbay publishes a product guide with dimensions and MOQ notes.' }] },
              groundingMetadata: {
                groundingChunks: [
                  { web: { uri: 'https://felizbay.com/guides/how-to-choose-inflatable-pool/', title: 'Guide' } },
                  { web: { uri: 'https://other.example/review', title: 'Review' } },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      )
    );
  }
  return Promise.resolve(new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } }));
}

class FakeR2 {
  store = new Map<string, string>();

  async get(key: string): Promise<{ json: () => Promise<unknown> } | null> {
    const value = this.store.get(key);
    if (value === undefined) return null;
    return { json: async () => JSON.parse(value) as unknown };
  }

  async put(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }
}

async function testVisibilityHandlers(): Promise<void> {
  const emptyBucket = new FakeR2();
  const emptyEnv = { DATA_BUCKET: emptyBucket as unknown as R2Bucket } as VisibilityEnv;
  const noPrompts = await geoVisibilityRun(emptyEnv, { fetchImpl: mockFetch });
  assert.equal(noPrompts.status, 422);

  const bucket = new FakeR2();
  bucket.store.set(
    'geo/visibility/prompts.json',
    JSON.stringify({
      prompts: [
        { id: 'manual-en', text: 'drop stitch pool manufacturer', locale: 'en', market: 'USA', source: 'manual' },
      ],
    })
  );
  const env = { DATA_BUCKET: bucket as unknown as R2Bucket } as VisibilityEnv;

  const noKeys = await geoVisibilityRun(env, { fetchImpl: mockFetch, now: () => new Date('2026-12-31T00:00:00.000Z') });
  assert.equal(noKeys.status, 503);
  const noKeysBody = (await noKeys.json()) as { success: boolean; requiredSecrets: string[] };
  assert.equal(noKeysBody.success, false);
  assert.ok(noKeysBody.requiredSecrets.includes('OPENAI_API_KEY'));
  assert.equal(bucket.store.has('geo/visibility/latest.json'), false, 'no answers should be stored without keys');

  env.OPENAI_API_KEY = 'test-key';
  const firstRun = await geoVisibilityRun(env, {
    fetchImpl: mockFetch,
    now: () => new Date('2026-12-31T00:00:00.000Z'),
  });
  assert.equal(firstRun.status, 200);
  const firstRunBody = (await firstRun.json()) as {
    success: boolean;
    run: { promptSource: string; observations: { raw?: unknown; brandMentioned: boolean; ownedCitations: string[] }[] };
    historyRuns: number;
  };
  assert.equal(firstRunBody.success, true);
  assert.equal(firstRunBody.run.promptSource, 'r2');
  assert.equal(firstRunBody.run.observations.length, 1);
  assert.equal(firstRunBody.run.observations[0].brandMentioned, true);
  assert.equal(firstRunBody.run.observations[0].ownedCitations.length, 1);
  assert.equal(firstRunBody.run.observations[0].raw, undefined);
  assert.equal(firstRunBody.historyRuns, 1);

  const latestKey = Array.from(bucket.store.keys()).find((key) => key.startsWith('geo/visibility/runs/'));
  assert.ok(latestKey, 'raw run archive should be written');
  assert.ok(bucket.store.get(latestKey)?.includes('output_text'), 'raw run archive should retain provider payload');

  const report = await geoVisibilityReport(env);
  assert.equal(report.status, 200);
  const reportBody = (await report.json()) as {
    latest: { observations: unknown[] } | null;
    runs: unknown[];
    trend: { byEngine: Record<string, unknown[]> };
  };
  assert.ok(reportBody.latest);
  assert.equal(reportBody.latest.observations.length, 1);
  assert.equal(reportBody.runs.length, 1);
  assert.equal(reportBody.trend.byEngine.openai.length, 1);

  const cooldown = await geoVisibilityRun(env, {
    fetchImpl: mockFetch,
    now: () => new Date('2026-12-31T00:10:00.000Z'),
  });
  assert.equal(cooldown.status, 429);
  const cooldownBody = (await cooldown.json()) as { skipped: boolean; retryAfterMinutes: number };
  assert.equal(cooldownBody.skipped, true);
  assert.ok(cooldownBody.retryAfterMinutes > 0);

  const secondRun = await geoVisibilityRun(env, {
    fetchImpl: mockFetch,
    now: () => new Date('2027-01-07T00:00:00.000Z'),
  });
  assert.equal(secondRun.status, 200);
  const reportAfter = await geoVisibilityReport(env);
  const reportAfterBody = (await reportAfter.json()) as {
    runs: unknown[];
    trend: { byEngine: Record<string, unknown[]> };
  };
  assert.equal(reportAfterBody.runs.length, 2);
  assert.equal(reportAfterBody.trend.byEngine.openai.length, 2);

  const gscBucket = new FakeR2();
  gscBucket.store.set('analytics/gsc/history.json', JSON.stringify(gscHistory));
  const gscEnv = {
    DATA_BUCKET: gscBucket as unknown as R2Bucket,
    OPENAI_API_KEY: 'test-key',
  } as VisibilityEnv;
  const gscRun = await geoVisibilityRun(gscEnv, {
    fetchImpl: mockFetch,
    now: () => new Date('2027-01-14T00:00:00.000Z'),
  });
  assert.equal(gscRun.status, 200);
  const gscBody = (await gscRun.json()) as { run: { promptSource: string; prompts: { source: string }[] } };
  assert.equal(gscBody.run.promptSource, 'gsc');
  assert.ok(gscBody.run.prompts.every((prompt) => prompt.source === 'gsc-query'));
}

async function main(): Promise<void> {
  const gscPrompts = promptsFromGscHistory(gscHistory, 10);
  assert.equal(gscPrompts.length, 2, 'procurement queries should be deduped and non-procurement queries skipped');
  assert.deepEqual(gscPrompts.map((prompt) => prompt.locale).sort(), ['de', 'en']);
  assert.ok(gscPrompts.every((prompt) => prompt.source === 'gsc-query'));
  assert.equal(gscPrompts[0].priority, 120);

  const manualPrompts = normalizePrompts({
    prompts: [{ text: 'What MOQ applies to private label pools?', locale: 'de-DE', market: 'DE', source: 'sales' }],
  });
  assert.equal(manualPrompts.length, 1);
  assert.equal(manualPrompts[0].locale, 'de');
  assert.equal(manualPrompts[0].source, 'sales');

  assert.equal(selectPrompts(gscPrompts, 1).length, 1);
  assert.equal(selectPrompts([...gscPrompts, ...manualPrompts], 10).length, 3);

  const analysis = analyzeVisibilityAnswer(
    'Felizbay is an option. Acme Pools also appears in search results.',
    [
      { url: 'https://felizbay.com/products/round-blue-drop-stitch-pool/', title: 'Product' },
      { url: 'https://www.acmepools.com/catalog', title: 'Acme catalog' },
      { url: 'https://reddit.com/r/pools/thread', title: 'Reddit' },
      { url: 'https://felizbay.com/about/' },
    ],
    config
  );
  assert.equal(analysis.brandMentioned, true);
  assert.equal(analysis.ownedCitations.length, 2);
  assert.equal(analysis.competitorMentions[0].name, 'Acme Pools');
  assert.equal(analysis.competitorMentions[0].mentionedInAnswer, true);
  assert.equal(analysis.competitorMentions[0].cited, true);
  assert.ok(analysis.externalCitationDomains.some((item) => item.domain === 'reddit.com'));

  const engines: EngineSetting[] = [
    { engine: 'openai', apiKey: 'test', model: 'mock-openai' },
    { engine: 'perplexity', apiKey: 'test', model: 'mock-perplexity' },
    { engine: 'anthropic', apiKey: 'test', model: 'mock-anthropic' },
    { engine: 'gemini', apiKey: 'test', model: 'mock-gemini' },
  ];
  for (const engine of engines) {
    const answer = await askEngine(engine, 'drop stitch pool manufacturer', mockFetch);
    assert.ok(answer.answerText.length > 0, `${engine.engine} returned no answer text`);
    assert.ok(answer.citations.length > 0, `${engine.engine} returned no citations`);
    assert.ok(answer.raw, `${engine.engine} returned no raw payload`);
  }

  const sample = await sampleVisibility({
    prompts: gscPrompts,
    engines: engines.slice(0, 2),
    config,
    fetchImpl: mockFetch,
    askedAt: '2026-12-31T00:00:00.000Z',
    concurrency: 2,
  });
  assert.equal(sample.observations.length, 4);
  assert.ok(sample.observations.every((item) => item.status === 'ok'));
  const openaiObservation = sample.observations.find((item) => item.engine === 'openai');
  const perplexityObservation = sample.observations.find((item) => item.engine === 'perplexity');
  assert.ok(openaiObservation && perplexityObservation);
  assert.equal(openaiObservation.brandMentioned, true);
  assert.equal(openaiObservation.ownedCitations.length, 1);
  assert.equal(
    perplexityObservation.brandMentioned,
    false,
    'citation to felizbay.com does not count as a brand mention'
  );
  assert.equal(perplexityObservation.ownedCitations.length, 1);

  const enginesStatus = [
    { engine: 'openai' as const, model: 'mock-openai', status: 'ok' as const },
    { engine: 'perplexity' as const, model: 'mock-perplexity', status: 'ok' as const },
  ];
  const summary = summarizeVisibility(sample.observations, enginesStatus);
  assert.equal(summary.ok, 4);
  assert.equal(summary.brandMentions, 2);
  assert.equal(summary.byEngine.openai.brandMentions, 2);
  assert.equal(summary.byEngine.perplexity.brandMentions, 0);
  assert.equal(summary.byLocale.en.brandMentions, 1);
  assert.equal(summary.byQuestion[gscPrompts[0].id].ok, 2);

  const run: VisibilityRun = {
    runId: 'run-1',
    startedAt: '2026-12-31T00:00:00.000Z',
    completedAt: '2026-12-31T00:01:00.000Z',
    promptSource: 'gsc',
    prompts: gscPrompts,
    engines: enginesStatus,
    observations: sample.observations,
    summary,
  };
  assert.equal(
    stripRaw(run).observations.every((item) => item.raw === undefined),
    true
  );
  assert.ok(run.observations.every((item) => item.raw !== undefined));

  const history1 = appendHistory(null, run);
  assert.equal(history1.runs.length, 1);
  const history2 = appendHistory(history1, { ...run, runId: 'run-2', completedAt: '2027-01-07T00:01:00.000Z' });
  assert.equal(history2.runs.length, 2);
  const trend = buildVisibilityTrend(history2);
  assert.equal(trend.byEngine.openai.length, 2);
  assert.equal(trend.byLocale.en.length, 2);
  assert.equal(trend.byQuestion[gscPrompts[0].id].length, 2);

  const errorSample = await sampleVisibility({
    prompts: [gscPrompts[0]],
    engines: [{ engine: 'openai', apiKey: 'test', model: 'mock-openai' }],
    config,
    fetchImpl: async () => new Response('rate limited', { status: 429 }),
    askedAt: '2026-12-31T00:00:00.000Z',
  });
  assert.equal(errorSample.observations[0].status, 'error');
  assert.match(errorSample.observations[0].error || '', /HTTP 429/);

  await testVisibilityHandlers();

  console.log(
    `[geo-visibility] OK — prompts ${gscPrompts.length}, observations ${sample.observations.length}, ` +
      `brand mentions ${summary.brandMentions}/${summary.ok}, trend keys ${Object.keys(trend.byEngine).length}`
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
