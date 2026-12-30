import assert from 'node:assert/strict';
import { generateGroundedFaq } from '../workers/automation-worker/src/geo-generator';

const SOURCE_URL = 'https://felizbay.com/products/round-blue-drop-stitch-pool/';
const sourceHtml = `<html><body><main><p>Felizbay's round blue pool uses 15 cm drop stitch walls and includes a 1000W electric pump.</p><p>Wholesale orders start at 20 pieces, FOB Qingdao.</p></main></body></html>`;

const fetchImpl = async (input: string): Promise<Response> => {
  if (input === SOURCE_URL) {
    return new Response(sourceHtml, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  }
  return new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain' } });
};

async function main(): Promise<void> {
  const templates = [
    {
      type: 'faq',
      slug: 'round-blue-pool-faq',
      sourceUrl: SOURCE_URL,
      questions: [
        {
          q: 'What wall thickness does the round blue pool use?',
          a: 'It uses 15 cm drop stitch walls.',
          evidence: '15 cm drop stitch walls',
        },
        {
          q: 'What is the wholesale minimum?',
          a: 'Wholesale orders start at 20 pieces, FOB Qingdao.',
          evidence: 'Wholesale orders start at 20 pieces, FOB Qingdao.',
        },
      ],
    },
    {
      type: 'faq',
      slug: 'ungrounded-answer',
      sourceUrl: SOURCE_URL,
      questions: [{ q: 'Invented claim?', a: 'It lasts 20 years.', evidence: 'This quote never appears on the page' }],
    },
    {
      type: 'faq',
      slug: 'missing-source',
      questions: [{ q: 'No source?', a: 'Nope.', evidence: '15 cm drop stitch walls' }],
    },
    {
      type: 'faq',
      slug: 'bad-host',
      sourceUrl: 'https://example.com/private',
      questions: [{ q: 'SSRF?', a: 'Blocked.', evidence: '15 cm drop stitch walls' }],
    },
    {
      type: 'faq',
      slug: 'missing-evidence',
      sourceUrl: SOURCE_URL,
      questions: [{ q: 'No quote?', a: 'Unchecked.', evidence: '' }],
    },
    { type: 'comparison', slug: 'not-faq' },
  ];

  const result = await generateGroundedFaq(templates, fetchImpl, '2026-12-31T00:00:00.000Z');

  assert.equal(result.items.length, 1);
  assert.equal(result.items[0].slug, 'round-blue-pool-faq');
  assert.equal(result.items[0].questions.length, 2);
  assert.ok(result.items[0].markdown.includes(`Source: ${SOURCE_URL}`));
  assert.ok(result.items[0].markdown.includes('Evidence: "15 cm drop stitch walls"'));
  assert.ok(!result.items[0].markdown.includes('auto-generated'));

  const reasons = new Map(result.skipped.map((item) => [item.slug, item.reason]));
  assert.equal(reasons.get('ungrounded-answer'), 'evidence_not_found');
  assert.equal(reasons.get('missing-source'), 'missing_source_url');
  assert.equal(reasons.get('bad-host'), 'source_url_not_allowed');
  assert.equal(reasons.get('missing-evidence'), 'invalid_questions');
  assert.equal(reasons.get('not-faq'), 'unsupported_type');

  const invalidIndex = await generateGroundedFaq({ templates: [] }, fetchImpl, '2026-12-31T00:00:00.000Z');
  assert.equal(invalidIndex.items.length, 0);
  assert.equal(invalidIndex.skipped[0].reason, 'invalid_template_index');

  console.log(
    `[geo-generator] OK — ${result.items.length} grounded FAQ emitted, ${result.skipped.length} ungrounded templates skipped`
  );
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
