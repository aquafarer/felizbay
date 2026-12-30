import { cron } from './cron';
import { dbCleanup } from './db-cleanup';
import { geoGenerator } from './geo-generator';
import { gscFetch } from './gsc-fetch';
import { ruleEngine } from './rule-engine';
import { taskExport } from './task-export';
import { geoScore } from './geo-score';
import { geoVisibilityHandler } from './geo-visibility';
import { indexnowHandler } from './indexnow';

interface Env {
  DATA_BUCKET: R2Bucket;
  DB: D1Database;
  GSC_CLIENT_ID?: string;
  GSC_CLIENT_SECRET?: string;
  GSC_REFRESH_TOKEN?: string;
  GSC_SITE_URL?: string;
  INDEXNOW_KEY?: string;
  INDEXNOW_HOST?: string;
  INDEXNOW_KEY_LOCATION?: string;
  CLEANUP_TOKEN?: string;
  AUTOMATION_API_TOKEN?: string;
  GEO_SITE_URL?: string;
  OPENAI_API_KEY?: string;
  OPENAI_MODEL?: string;
  PERPLEXITY_API_KEY?: string;
  PERPLEXITY_MODEL?: string;
  ANTHROPIC_API_KEY?: string;
  ANTHROPIC_MODEL?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  GEO_VISIBILITY_MAX_PROMPTS?: string;
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function isAuthorized(request: Request, env: Env): boolean {
  if (!env.AUTOMATION_API_TOKEN) return false;
  const auth = request.headers.get('Authorization') || '';
  return auth.startsWith('Bearer ') && safeEqual(auth.slice(7).trim(), env.AUTOMATION_API_TOKEN);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*' },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS')
      return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*' } });

    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/automation/, '') || '/';

    try {
      const protectedPaths = new Set([
        '/run',
        '/geo-generate',
        '/gsc-fetch',
        '/rules/run',
        '/tasks/export',
        '/geo/score',
        '/geo/visibility',
        '/indexnow',
      ]);
      if (protectedPaths.has(path) && !isAuthorized(request, env)) {
        return json(
          { error: env.AUTOMATION_API_TOKEN ? 'Unauthorized' : 'Automation API token not configured' },
          env.AUTOMATION_API_TOKEN ? 401 : 503
        );
      }

      switch (path) {
        case '/run':
          return await cron(env);
        case '/geo-generate':
          return await geoGenerator(env);
        case '/gsc-fetch':
          return await gscFetch(env);
        case '/rules/run':
          return await ruleEngine(env);
        case '/tasks/export':
          return await taskExport(request, env);
        case '/geo/score':
          return await geoScore(env);
        case '/geo/visibility':
          return await geoVisibilityHandler(env, request);
        case '/indexnow':
          return await indexnowHandler(env, request);
        case '/cleanup-db': {
          const cleanupToken = url.searchParams.get('token') || '';
          const authorized =
            isAuthorized(request, env) ||
            (Boolean(env.CLEANUP_TOKEN) && safeEqual(cleanupToken, env.CLEANUP_TOKEN as string));
          if (!authorized) {
            return json(
              { error: env.CLEANUP_TOKEN || env.AUTOMATION_API_TOKEN ? 'Unauthorized' : 'Automation API token not configured' },
              env.CLEANUP_TOKEN || env.AUTOMATION_API_TOKEN ? 401 : 503
            );
          }
          return json(await dbCleanup(env));
        }
        default:
          return json(
            {
              error: 'Not found',
              endpoints: [
                '/run',
                '/geo-generate',
                '/gsc-fetch',
                '/rules/run',
                '/tasks/export',
                '/geo/score',
                '/geo/visibility',
                '/indexnow',
                '/cleanup-db',
              ],
            },
            404
          );
      }
    } catch (e) {
      return json({ error: e instanceof Error ? e.message : 'Internal error' }, 500);
    }
  },

  // Cloudflare Cron Triggers: daily pipeline at 02:00, visibility sampling Mondays 03:00
  async scheduled(event: { cron?: string }, env: Env, _ctx: unknown): Promise<void> {
    if (event.cron === '0 3 * * 1') {
      const { geoVisibilityRun } = await import('./geo-visibility');
      await geoVisibilityRun(env);
      return;
    }
    await Promise.allSettled([cron(env), dbCleanup(env)]);
  },
};
