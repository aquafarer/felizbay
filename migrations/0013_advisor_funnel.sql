-- Extend advisor_event for the AI Advisor 3.0 funnel. SQLite cannot alter a
-- CHECK constraint, so rebuild the table and copy existing rows.
CREATE TABLE advisor_event_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'quiz_filter',
      'result_click',
      'no_match',
      'advisor_open',
      'question_submitted',
      'recommendation_shown',
      'product_clicked',
      'comparison_opened',
      'add_to_cart',
      'checkout_started',
      'purchase_completed',
      'rfq_submitted'
    )
  ),
  product_slug TEXT,
  lang TEXT NOT NULL DEFAULT 'en',
  answers TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);--> statement-breakpoint
INSERT INTO advisor_event_new (id, event_type, product_slug, lang, answers, created_at)
SELECT id, event_type, product_slug, lang, answers, created_at FROM advisor_event;--> statement-breakpoint
DROP TABLE advisor_event;--> statement-breakpoint
ALTER TABLE advisor_event_new RENAME TO advisor_event;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS advisor_event_type_created_idx ON advisor_event (event_type, created_at);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS advisor_event_created_idx ON advisor_event (created_at);
