interface Env {
  DATA_BUCKET: R2Bucket;
  GSC_CLIENT_ID?: string;
  GSC_CLIENT_SECRET?: string;
  GSC_REFRESH_TOKEN?: string;
  GSC_SITE_URL?: string;
}

interface GscRow {
  query: string;
  page?: string;
  country?: string;
  device?: string;
  locale?: string;
  impressions: number;
  clicks: number;
  ctr: number;
  position: number;
}

async function getAccessToken(clientId: string, clientSecret: string, refreshToken: string): Promise<string> {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`GSC token failed: ${res.status} ${body.slice(0, 300)}`);
  }
  const json: { access_token?: string } = await res.json();
  if (!json.access_token) throw new Error('GSC token response has no access_token');
  return json.access_token;
}

async function fetchWithRetry(url: string, init: RequestInit, attempts = 3): Promise<Response> {
  let response: Response | null = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    response = await fetch(url, init);
    if (response.ok || (response.status !== 429 && response.status < 500)) return response;
    if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
  }
  return response as Response;
}

async function fetchGscQueries(accessToken: string, siteUrl: string): Promise<GscRow[]> {
  const endDate = new Date().toISOString().split('T')[0];
  const startDate = new Date(Date.now() - 28 * 86400000).toISOString().split('T')[0];
  const allRows: GscRow[] = [];
  let startRow = 0;
  const rowLimit = 25000;

  while (true) {
    const url = `https://searchconsole.googleapis.com/v1/sites/${encodeURIComponent(siteUrl)}/searchAnalytics/query`;
    const res = await fetchWithRetry(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        startDate,
        endDate,
        dimensions: ['query', 'page', 'country', 'device'],
        rowLimit,
        startRow,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`GSC API failed: ${res.status} ${body.slice(0, 300)}`);
    }
    const json: any = await res.json();
    const rows: any[] = json.rows || [];
    if (rows.length === 0) break;
    for (const r of rows) {
      allRows.push({
        query: r.keys[0],
        page: r.keys[1],
        country: r.keys[2],
        device: r.keys[3],
        locale: String(r.keys[1] || '').split('/').filter(Boolean)[0] || 'en',
        impressions: r.impressions,
        clicks: r.clicks,
        ctr: r.ctr,
        position: r.position,
      });
    }
    if (rows.length < rowLimit) break;
    startRow += rowLimit;
  }

  return allRows;
}

export async function gscFetch(env: Env): Promise<Response> {
  const today = new Date().toISOString().split('T')[0];

  if (!env.GSC_CLIENT_ID || !env.GSC_CLIENT_SECRET || !env.GSC_REFRESH_TOKEN || !env.GSC_SITE_URL) {
    return new Response(JSON.stringify({ success: false, error: 'GSC credentials not fully configured', data: [] }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  try {
    const accessToken = await getAccessToken(env.GSC_CLIENT_ID, env.GSC_CLIENT_SECRET, env.GSC_REFRESH_TOKEN);
    const queries = await fetchGscQueries(accessToken, env.GSC_SITE_URL);
    const totalClicks = queries.reduce((s, q) => s + q.clicks, 0);
    const totalImpressions = queries.reduce((s, q) => s + q.impressions, 0);

    const result = { date: today, queries, totalClicks, totalImpressions };
    const key = `analytics/gsc/${today}.json`;
    await env.DATA_BUCKET.put(key, JSON.stringify(result));

    const historyKey = 'analytics/gsc/history.json';
    const existing = await env.DATA_BUCKET.get(historyKey);
    const history = existing ? ((await existing.json()) as any[]) : [];
    const deduped = history.filter((row: any) => row.date !== today);
    deduped.push(result);
    await env.DATA_BUCKET.put(historyKey, JSON.stringify(deduped.slice(-365)));

    return new Response(JSON.stringify({ success: true, ...result }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ success: false, error: e instanceof Error ? e.message : 'Unknown' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
