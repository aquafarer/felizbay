-- AI referral attribution: classify assistant referrals from referrer/UTM at
-- session ingestion, carry the classification into order attribution, and keep
-- citations / crawl access separate from actual referral sessions and orders.
ALTER TABLE analytics_session ADD COLUMN referral_channel TEXT NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE analytics_session ADD COLUMN ai_platform TEXT NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE order_attribution ADD COLUMN referral_channel TEXT NOT NULL DEFAULT '';--> statement-breakpoint
ALTER TABLE order_attribution ADD COLUMN ai_platform TEXT NOT NULL DEFAULT '';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS analytics_session_ai_idx ON analytics_session (ai_platform, first_seen_at);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS order_attribution_ai_idx ON order_attribution (ai_platform, created_at);--> statement-breakpoint

-- Backfill historical sessions that already carry a recognizable AI referrer
-- or UTM source. No synthetic values are written for unknown referrers.
UPDATE analytics_session
SET referral_channel = 'ai',
    ai_platform = CASE
      WHEN REPLACE(lower(referrer_host), 'www.', '') IN ('chatgpt.com', 'chat.openai.com') THEN 'chatgpt'
      WHEN REPLACE(lower(referrer_host), 'www.', '') IN ('perplexity.ai') THEN 'perplexity'
      WHEN REPLACE(lower(referrer_host), 'www.', '') IN ('claude.ai') THEN 'claude'
      WHEN REPLACE(lower(referrer_host), 'www.', '') IN ('gemini.google.com', 'bard.google.com') THEN 'gemini'
      WHEN REPLACE(lower(referrer_host), 'www.', '') IN ('copilot.microsoft.com', 'copilot.com') THEN 'copilot'
      WHEN REPLACE(lower(referrer_host), 'www.', '') IN ('grok.com', 'chat.x.com', 'x.ai') THEN 'grok'
      WHEN REPLACE(lower(referrer_host), 'www.', '') IN ('meta.ai') THEN 'meta-ai'
      WHEN REPLACE(lower(referrer_host), 'www.', '') IN ('deepseek.com') THEN 'deepseek'
      WHEN REPLACE(lower(referrer_host), 'www.', '') IN ('poe.com') THEN 'poe'
      WHEN REPLACE(lower(referrer_host), 'www.', '') IN ('you.com') THEN 'you'
      WHEN REPLACE(lower(referrer_host), 'www.', '') IN ('mistral.ai', 'chat.mistral.ai') THEN 'mistral'
      WHEN REPLACE(lower(referrer_host), 'www.', '') IN ('kimi.moonshot.cn') THEN 'kimi'
      WHEN lower(utm_source) IN ('chatgpt', 'chat-gpt', 'chat gpt', 'openai', 'openai.com') THEN 'chatgpt'
      WHEN lower(utm_source) IN ('perplexity', 'perplexity.ai') THEN 'perplexity'
      WHEN lower(utm_source) IN ('claude', 'claude.ai', 'anthropic') THEN 'claude'
      WHEN lower(utm_source) IN ('gemini', 'bard', 'google gemini') THEN 'gemini'
      WHEN lower(utm_source) IN ('copilot', 'bing chat', 'microsoft copilot') THEN 'copilot'
      WHEN lower(utm_source) IN ('grok') THEN 'grok'
      WHEN lower(utm_source) IN ('deepseek') THEN 'deepseek'
      WHEN lower(utm_source) IN ('poe') THEN 'poe'
      WHEN lower(utm_source) IN ('meta ai', 'meta-ai') THEN 'meta-ai'
      WHEN lower(utm_source) IN ('you') THEN 'you'
      WHEN lower(utm_source) IN ('mistral') THEN 'mistral'
      WHEN lower(utm_source) IN ('kimi') THEN 'kimi'
      WHEN lower(utm_medium) IN ('ai_referral', 'ai', 'llm') AND lower(utm_source) <> '' THEN lower(utm_source)
      ELSE 'ai_assistant'
    END
WHERE referral_channel = ''
  AND (
    REPLACE(lower(referrer_host), 'www.', '') IN (
      'chatgpt.com', 'chat.openai.com', 'perplexity.ai', 'claude.ai', 'gemini.google.com', 'bard.google.com',
      'copilot.microsoft.com', 'copilot.com', 'grok.com', 'chat.x.com', 'x.ai', 'meta.ai', 'deepseek.com',
      'poe.com', 'you.com', 'mistral.ai', 'chat.mistral.ai', 'kimi.moonshot.cn'
    )
    OR lower(utm_source) IN (
      'chatgpt', 'chat-gpt', 'chat gpt', 'openai', 'openai.com', 'perplexity', 'perplexity.ai', 'claude',
      'claude.ai', 'anthropic', 'gemini', 'bard', 'google gemini', 'copilot', 'bing chat', 'microsoft copilot',
      'grok', 'deepseek', 'poe', 'meta ai', 'meta-ai', 'you', 'mistral', 'kimi'
    )
    OR lower(utm_medium) IN ('ai_referral', 'ai', 'llm')
  );--> statement-breakpoint

-- Carry the backfilled session classification into paid-order attribution.
UPDATE order_attribution
SET ai_platform = (
      SELECT s.ai_platform
      FROM analytics_event e
      JOIN analytics_session s ON s.id = e.session_id
      WHERE e.id = order_attribution.last_touch_event_id
    ),
    referral_channel = 'ai',
    source = CASE
      WHEN source = '' THEN (
        SELECT s.ai_platform
        FROM analytics_event e
        JOIN analytics_session s ON s.id = e.session_id
        WHERE e.id = order_attribution.last_touch_event_id
      )
      ELSE source
    END,
    medium = CASE WHEN medium = '' THEN 'ai_referral' ELSE medium END
WHERE last_touch_event_id IS NOT NULL
  AND EXISTS (
    SELECT 1
    FROM analytics_event e
    JOIN analytics_session s ON s.id = e.session_id
    WHERE e.id = order_attribution.last_touch_event_id AND s.ai_platform <> ''
  );
