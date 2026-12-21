import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).default(false).notNull(),
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
    .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
    .notNull(),
  role: text('role'),
  banned: integer('banned', { mode: 'boolean' }).default(false),
  banReason: text('ban_reason'),
  banExpires: integer('ban_expires', { mode: 'timestamp_ms' }),
});

export const session = sqliteTable(
  'session',
  {
    id: text('id').primaryKey(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    token: text('token').notNull().unique(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    impersonatedBy: text('impersonated_by'),
  },
  (table) => [index('session_userId_idx').on(table.userId)]
);

export const account = sqliteTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: integer('access_token_expires_at', {
      mode: 'timestamp_ms',
    }),
    refreshTokenExpiresAt: integer('refresh_token_expires_at', {
      mode: 'timestamp_ms',
    }),
    scope: text('scope'),
    password: text('password'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index('account_userId_idx').on(table.userId)]
);

export const verification = sqliteTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)]
);

// Backs better-auth's `rateLimit: { storage: 'database' }`.
export const rateLimit = sqliteTable(
  'rateLimit',
  {
    id: text('id').primaryKey(),
    key: text('key'),
    count: integer('count'),
    lastRequest: integer('last_request'),
  },
  (table) => [index('rateLimit_key_idx').on(table.key)]
);

// Contact-form submissions (merged field set: reference inquiry fields +
// the local contact form's fields). B2B inquiries + site contact messages.
export const inquiry = sqliteTable('inquiry', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  company: text('company').notNull().default(''),
  country: text('country').notNull().default(''),
  email: text('email').notNull(),
  whatsapp: text('whatsapp').notNull().default(''),
  businessType: text('business_type').notNull().default('other'), // inquiry type: retail/wholesale/oem/support/other
  quantity: text('quantity').notNull().default('unsure'), // order volume select value
  productInterest: text('product_interest').notNull().default(''),
  customization: text('customization').notNull().default(''),
  requirements: text('requirements').notNull().default(''),
  subject: text('subject').notNull().default(''),
  message: text('message').notNull().default(''),
  address: text('address').notNull().default(''),
  zip: text('zip').notNull().default(''),
  tel: text('tel').notNull().default(''),
  logoKey: text('logo_key'),
  status: text('status').notNull().default('new'), // InquiryStatus
  locale: text('locale').notNull().default('en'),
  ip: text('ip'),
  userAgent: text('user_agent'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
});

export type Inquiry = typeof inquiry.$inferSelect;
export type InquiryStatus = 'new' | 'contacted' | 'quoted' | 'closed';
export const INQUIRY_STATUSES: InquiryStatus[] = ['new', 'contacted', 'quoted', 'closed'];

// B2B CRM: one lead per inquiry, with RFQ number and pipeline status.
export const lead = sqliteTable(
  'lead',
  {
    id: text('id').primaryKey(),
    inquiryId: text('inquiry_id').references(() => inquiry.id, { onDelete: 'set null' }),
    rfqNumber: text('rfq_number').notNull().unique(),
    email: text('email').notNull(),
    name: text('name').notNull().default(''),
    company: text('company').notNull().default(''),
    country: text('country').notNull().default(''),
    phone: text('phone').notNull().default(''),
    businessType: text('business_type').notNull().default('other'),
    status: text('status').notNull().default('new'), // LeadStatus
    ownerEmail: text('owner_email').notNull().default(''),
    source: text('source').notNull().default(''),
    locale: text('locale').notNull().default('en'),
    targetPrice: text('target_price').notNull().default(''),
    deliveryDate: text('delivery_date').notNull().default(''),
    privateLabel: integer('private_label', { mode: 'boolean' }).notNull().default(false),
    packaging: text('packaging').notNull().default(''),
    certifications: text('certifications').notNull().default(''),
    factoryModels: text('factory_models').notNull().default(''),
    estimatedValueCents: integer('estimated_value_cents'),
    currency: text('currency').notNull().default('USD'),
    notes: text('notes').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('lead_status_created_idx').on(table.status, table.createdAt),
    index('lead_email_idx').on(table.email),
    index('lead_owner_idx').on(table.ownerEmail),
  ]
);

export type Lead = typeof lead.$inferSelect;
export type LeadStatus = 'new' | 'qualified' | 'contacted' | 'quoted' | 'won' | 'lost' | 'closed';
export const LEAD_STATUSES: LeadStatus[] = ['new', 'qualified', 'contacted', 'quoted', 'won', 'lost', 'closed'];

export const leadActivity = sqliteTable(
  'lead_activity',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id')
      .notNull()
      .references(() => lead.id, { onDelete: 'cascade' }),
    activityType: text('activity_type').notNull().default('note'),
    body: text('body').notNull().default(''),
    actor: text('actor').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('lead_activity_lead_created_idx').on(table.leadId, table.createdAt)]
);

export const leadProductInterest = sqliteTable(
  'lead_product_interest',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id')
      .notNull()
      .references(() => lead.id, { onDelete: 'cascade' }),
    productInterest: text('product_interest').notNull().default(''),
    factoryModel: text('factory_model').notNull().default(''),
    sku: text('sku').notNull().default(''),
    quantity: text('quantity').notNull().default(''),
    targetPrice: text('target_price').notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('lead_product_interest_lead_idx').on(table.leadId)]
);

export const leadSource = sqliteTable(
  'lead_source',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id')
      .notNull()
      .references(() => lead.id, { onDelete: 'cascade' }),
    source: text('source').notNull().default(''),
    medium: text('medium').notNull().default(''),
    campaign: text('campaign').notNull().default(''),
    referrer: text('referrer').notNull().default(''),
    landingPath: text('landing_path').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('lead_source_lead_idx').on(table.leadId)]
);

export const quotation = sqliteTable(
  'quotation',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id')
      .notNull()
      .references(() => lead.id, { onDelete: 'cascade' }),
    quoteNumber: text('quote_number').notNull().unique(),
    status: text('status').notNull().default('draft'),
    currency: text('currency').notNull().default('USD'),
    totalCents: integer('total_cents').notNull().default(0),
    validUntil: text('valid_until').notNull().default(''),
    notes: text('notes').notNull().default(''),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [index('quotation_lead_idx').on(table.leadId)]
);


// News posts (English-only canonical content; per-language chrome is applied
// by the news-worker when rendering /news and /{lang}/news routes).
export const newPost = sqliteTable(
  'news',
  {
    id: text('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    title: text('title').notNull(),
    excerpt: text('excerpt'),
    body: text('body').notNull().default(''),
    image: text('image'),
    category: text('category'),
    tags: text('tags').notNull().default('[]'),
    author: text('author'),
    publishDate: integer('publish_date', { mode: 'timestamp_ms' }).notNull(),
    updateDate: integer('update_date', { mode: 'timestamp_ms' }),
    draft: integer('draft', { mode: 'boolean' }).notNull().default(false),
    metadataTitle: text('metadata_title'),
    metadataDescription: text('metadata_description'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
      .default(sql`(cast(unixepoch('subsecond') * 1000 as integer))`)
      .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index('news_category_idx').on(table.category)]
);

export type News = typeof newPost.$inferSelect;

// Anonymous Pool Advisor (find-your-pool) selection events — the GEO KPI
// source (filter sessions, result clicks, no-match reasons). No PII: coarse
// answer buckets only; purged 180 days after insert by the automation
// worker's daily cleanup.
export const advisorEvent = sqliteTable(
  'advisor_event',
  {
    id: integer('id').primaryKey({ isAutoincrement: true }),
    eventType: text('event_type').notNull(),
    productSlug: text('product_slug'),
    lang: text('lang').notNull().default('en'),
    answers: text('answers').notNull().default('{}'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (table) => [
    index('advisor_event_type_created_idx').on(table.eventType, table.createdAt),
    index('advisor_event_created_idx').on(table.createdAt),
  ]
);
