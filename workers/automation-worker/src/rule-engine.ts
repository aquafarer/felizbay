interface Env {
  DATA_BUCKET: R2Bucket;
}

interface GscQueryRow {
  query: string;
  page?: string;
  impressions: number;
  clicks: number;
  ctr: number;
  position: number;
}

interface GscHistoryEntry {
  date: string;
  queries: GscQueryRow[];
}

function gscTasks(history: GscHistoryEntry[]): any[] {
  const latest = history[history.length - 1];
  const previous = history[history.length - 2];
  if (!latest?.queries?.length) return [];
  const generated = new Date().toISOString();
  const tasks: any[] = [];
  const seen = new Set<string>();
  const add = (task: any) => {
    const key = `${task.rule}:${task.page}:${task.query || ''}`;
    if (seen.has(key)) return;
    seen.add(key);
    tasks.push(task);
  };

  for (const row of latest.queries) {
    if (!row.page) continue;
    if (row.impressions >= 100 && row.ctr < 0.02) {
      add({
        rule: 'gsc_low_ctr',
        page: row.page,
        query: row.query,
        action: `Improve title/meta or answer intent for "${row.query}" (CTR ${(row.ctr * 100).toFixed(1)}%)`,
        priority: 'high',
        source: 'gsc',
        impressions: row.impressions,
        clicks: row.clicks,
        position: row.position,
        generated,
      });
    }
  }

  if (previous?.queries?.length) {
    const aggregate = (entry: GscHistoryEntry) => {
      const pages = new Map<string, { impressions: number; weightedPosition: number }>();
      for (const row of entry.queries) {
        if (!row.page) continue;
        const current = pages.get(row.page) ?? { impressions: 0, weightedPosition: 0 };
        current.impressions += row.impressions;
        current.weightedPosition += row.position * row.impressions;
        pages.set(row.page, current);
      }
      return pages;
    };
    const before = aggregate(previous);
    const after = aggregate(latest);
    for (const [page, current] of after) {
      const old = before.get(page);
      if (!old || current.impressions < 50 || old.impressions < 50) continue;
      const oldPosition = old.weightedPosition / old.impressions;
      const newPosition = current.weightedPosition / current.impressions;
      if (newPosition - oldPosition >= 3) {
        add({
          rule: 'gsc_position_drop',
          page,
          action: `Ranking dropped ~${(newPosition - oldPosition).toFixed(1)} positions since ${previous.date}; review content/internal links`,
          priority: 'high',
          source: 'gsc',
          impressions: current.impressions,
          position: newPosition,
          generated,
        });
      }
    }
  }

  return tasks.slice(0, 50);
}

export async function ruleEngine(env: Env): Promise<Response> {
  try {
    const rulesObj = await env.DATA_BUCKET.get('seo/rules.json');
    const rules = rulesObj ? ((await rulesObj.json()) as any[]) : [];
    const tasks: any[] = [];

    for (const rule of rules || []) {
      if (rule.type === 'missing_faq') {
        tasks.push({
          rule: rule.type,
          page: `/en${rule.path}`,
          action: 'Generate FAQ section',
          priority: 'high',
          generated: new Date().toISOString(),
        });
      }
      if (rule.type === 'missing_schema') {
        tasks.push({
          rule: rule.type,
          page: `/en${rule.path}`,
          action: 'Add JSON-LD schema',
          priority: 'medium',
          generated: new Date().toISOString(),
        });
      }
    }

    try {
      const historyObj = await env.DATA_BUCKET.get('analytics/gsc/history.json');
      if (historyObj) {
        const history = (await historyObj.json()) as GscHistoryEntry[];
        if (Array.isArray(history)) tasks.push(...gscTasks(history));
      }
    } catch {
      // GSC history is optional; rules.json tasks remain valid.
    }

    await env.DATA_BUCKET.put('seo/tasks/current.json', JSON.stringify(tasks));

    return new Response(JSON.stringify({ success: true, tasksGenerated: tasks.length, tasks }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (e) {
    return new Response(JSON.stringify({ success: false, error: e instanceof Error ? e.message : 'Unknown' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
