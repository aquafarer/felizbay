import {
  ALL_ENGINES,
  ENGINE_DEFAULTS,
  appendHistory,
  buildVisibilityTrend,
  normalizeHistory,
  normalizePrompts,
  normalizeVisibilityConfig,
  promptsFromGscHistory,
  sampleVisibility,
  selectPrompts,
  stripRaw,
  summarizeVisibility,
  type EngineSetting,
  type EngineStatus,
  type VisibilityConfig,
  type VisibilityPrompt,
  type VisibilityRun,
} from './geo-visibility-core';

export interface VisibilityEnv {
  DATA_BUCKET: R2Bucket;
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

interface VisibilityRunOptions {
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
  now?: () => Date;
  force?: boolean;
}

const PROMPTS_KEY = 'geo/visibility/prompts.json';
const CONFIG_KEY = 'geo/visibility/config.json';
const HISTORY_KEY = 'geo/visibility/history.json';
const LATEST_KEY = 'geo/visibility/latest.json';
const GSC_HISTORY_KEY = 'analytics/gsc/history.json';
const VISIBILITY_COOLDOWN_MS = 6 * 60 * 60 * 1000;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function maxPrompts(env: VisibilityEnv): number {
  const parsed = Number.parseInt(env.GEO_VISIBILITY_MAX_PROMPTS || '8', 10);
  if (!Number.isFinite(parsed)) return 8;
  return Math.min(30, Math.max(1, parsed));
}

async function loadConfig(env: VisibilityEnv): Promise<VisibilityConfig> {
  try {
    const object = await env.DATA_BUCKET.get(CONFIG_KEY);
    if (!object) return normalizeVisibilityConfig(null);
    return normalizeVisibilityConfig(await object.json());
  } catch {
    return normalizeVisibilityConfig(null);
  }
}

async function loadPrompts(env: VisibilityEnv): Promise<{ prompts: VisibilityPrompt[]; source: 'r2' | 'gsc' | 'none' }> {
  try {
    const object = await env.DATA_BUCKET.get(PROMPTS_KEY);
    if (object) {
      const prompts = normalizePrompts(await object.json());
      if (prompts.length > 0) return { prompts, source: 'r2' };
    }
  } catch {
    /* fall through to GSC history */
  }

  try {
    const object = await env.DATA_BUCKET.get(GSC_HISTORY_KEY);
    if (!object) return { prompts: [], source: 'none' };
    const prompts = promptsFromGscHistory(await object.json(), 100);
    return prompts.length > 0 ? { prompts, source: 'gsc' } : { prompts: [], source: 'none' };
  } catch {
    return { prompts: [], source: 'none' };
  }
}

function getEngineSettings(env: VisibilityEnv): { configured: EngineSetting[]; statuses: EngineStatus[] } {
  const definitions = ALL_ENGINES.map((engine) => {
    const apiKey =
      engine === 'openai'
        ? (env.OPENAI_API_KEY || '').trim()
        : engine === 'perplexity'
          ? (env.PERPLEXITY_API_KEY || '').trim()
          : engine === 'anthropic'
            ? (env.ANTHROPIC_API_KEY || '').trim()
            : (env.GEMINI_API_KEY || '').trim();
    const envModel =
      engine === 'openai'
        ? env.OPENAI_MODEL
        : engine === 'perplexity'
          ? env.PERPLEXITY_MODEL
          : engine === 'anthropic'
            ? env.ANTHROPIC_MODEL
            : env.GEMINI_MODEL;
    return { engine, apiKey, model: (envModel || '').trim() || ENGINE_DEFAULTS[engine] };
  });
  return {
    configured: definitions.filter((item) => Boolean(item.apiKey)),
    statuses: definitions.map((item) => ({
      engine: item.engine,
      model: item.model,
      status: item.apiKey ? 'ok' : 'unconfigured',
    })),
  };
}

export async function geoVisibilityRun(
  env: VisibilityEnv,
  options: VisibilityRunOptions = {}
): Promise<Response> {
  const now = options.now || (() => new Date());
  const startedAt = now().toISOString();

  try {
    const [promptResult, config] = await Promise.all([loadPrompts(env), loadConfig(env)]);
    if (promptResult.prompts.length === 0) {
      return json(
        {
          success: false,
          error:
            'No visibility prompts available. Add geo/visibility/prompts.json to R2 or wait for GSC history with procurement queries.',
        },
        422
      );
    }

    const selectedPrompts = selectPrompts(promptResult.prompts, maxPrompts(env));
    const { configured, statuses } = getEngineSettings(env);
    if (configured.length === 0) {
      return json(
        {
          success: false,
          error: 'No AI engine API keys configured; no synthetic answers were stored.',
          requiredSecrets: ALL_ENGINES.map((engine) => `${engine.toUpperCase()}_API_KEY`),
          promptsAvailable: promptResult.prompts.length,
          promptSource: promptResult.source,
        },
        503
      );
    }

    const nowMs = new Date(startedAt).getTime();
    if (!options.force) {
      try {
        const latestObject = await env.DATA_BUCKET.get(LATEST_KEY);
        if (latestObject) {
          const latest = (await latestObject.json()) as { completedAt?: string } | null;
          const lastMs = latest?.completedAt ? Date.parse(latest.completedAt) : Number.NaN;
          if (Number.isFinite(lastMs) && nowMs - lastMs < VISIBILITY_COOLDOWN_MS) {
            return json(
              {
                success: false,
                skipped: true,
                error: 'Visibility run skipped: last run was within the 6-hour cooldown.',
                lastRunAt: latest?.completedAt ?? null,
                retryAfterMinutes: Math.max(1, Math.ceil((VISIBILITY_COOLDOWN_MS - (nowMs - lastMs)) / 60000)),
                override: 'POST with ?force=1 only when you intentionally accept extra Gemini quota use.',
              },
              429
            );
          }
        }
      } catch {
        /* missing/malformed latest state must not block a scheduled run */
      }
    }

    const sample = await sampleVisibility({
      prompts: selectedPrompts,
      engines: configured,
      config,
      fetchImpl: options.fetchImpl || ((input, init) => fetch(input, init)),
      askedAt: startedAt,
      concurrency: configured.length === 1 && configured[0].engine === 'gemini' ? 1 : 3,
    });
    const runId = `${startedAt.replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 8)}`;
    const run: VisibilityRun = {
      runId,
      startedAt,
      completedAt: now().toISOString(),
      promptSource: promptResult.source,
      prompts: selectedPrompts,
      engines: statuses,
      observations: sample.observations,
      summary: summarizeVisibility(sample.observations, statuses),
    };

    await env.DATA_BUCKET.put(`geo/visibility/runs/${runId}.json`, JSON.stringify(run));

    let existingHistory: unknown = null;
    try {
      const historyObject = await env.DATA_BUCKET.get(HISTORY_KEY);
      if (historyObject) existingHistory = await historyObject.json();
    } catch {
      existingHistory = null;
    }
    const history = appendHistory(existingHistory, run);
    const publicRun = stripRaw(run);
    await env.DATA_BUCKET.put(LATEST_KEY, JSON.stringify(publicRun));
    await env.DATA_BUCKET.put(HISTORY_KEY, JSON.stringify(history));

    return json({
      success: true,
      run: publicRun,
      historyRuns: history.runs.length,
    });
  } catch (error) {
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown',
      },
      500
    );
  }
}

export async function geoVisibilityReport(env: VisibilityEnv): Promise<Response> {
  try {
    const [historyObject, latestObject] = await Promise.all([
      env.DATA_BUCKET.get(HISTORY_KEY),
      env.DATA_BUCKET.get(LATEST_KEY),
    ]);
    const rawHistory: unknown = historyObject ? await historyObject.json() : null;
    const history = normalizeHistory(rawHistory);
    const latest: unknown = latestObject ? await latestObject.json() : null;
    return json({
      success: true,
      generatedAt: new Date().toISOString(),
      latest,
      runs: history.runs,
      trend: buildVisibilityTrend(history),
    });
  } catch (error) {
    return json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown',
      },
      500
    );
  }
}

export async function geoVisibilityHandler(env: VisibilityEnv, request: Request): Promise<Response> {
  if (request.method === 'POST') {
    const force = new URL(request.url).searchParams.get('force') === '1';
    return geoVisibilityRun(env, { force });
  }
  if (request.method === 'GET') return geoVisibilityReport(env);
  return json({ error: 'Method not allowed' }, 405);
}
