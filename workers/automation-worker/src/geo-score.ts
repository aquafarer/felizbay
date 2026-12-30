import { runGeoAudit } from './geo-audit';

interface Env {
  DATA_BUCKET: R2Bucket;
  GEO_SITE_URL?: string;
}

export async function geoScore(env: Env): Promise<Response> {
  try {
    const report = await runGeoAudit({
      baseUrl: env.GEO_SITE_URL || 'https://felizbay.com',
    });

    await env.DATA_BUCKET.put('seo/scores/geo.json', JSON.stringify(report));

    return new Response(JSON.stringify(report), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return new Response(
      JSON.stringify({
        error: e instanceof Error ? e.message : 'Unknown',
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      }
    );
  }
}
