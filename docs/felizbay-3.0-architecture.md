# Felizbay 3.0 — 目标架构（增量）

> 基于 2026-12-20 仓库审计。原则：保留 Astro 7 + Cloudflare Pages、37 语言、现有 Workers/D1/R2/Vectorize、Finder/Compare/AI Advisor、Sitemap/JSON-LD；只做增量扩展。
> 不改变现有公开 URL 与 canonical/hreflang 行为。

## 0. 实施状态（2026-12-21）

- 已落地 6 个 Worker：新增 `commerce-worker`（购物车/结账/Stripe webhook/运费/库存/归因）；admin-worker 增加 `/api/account/*`、CRM、marketing。
- D1 迁移 0000–0013；commerce/order/payment/inventory/customer/CRM/advisor funnel 表已建。
- 交易页 `/cart/` `/checkout/` `/order-confirmation/` `/account/orders/` 为 EN-only + noindex；PDP/卡片 Buy Now 改为加购。
- `CHECKOUT_ENABLED=false` 仍是总开关；Stripe Sandbox + 运费/包装重量未验证前不对外开单。
- AI Advisor 已提供确定性 `/api/ai/recommend|compare|compatibility|calculate|shopping-guide`。
- 证据匹配改为严格 `scopeType`（product/model/series/batch/material）；新增 `/keystatic/product-readiness/` 与 `npm run test:evidence`。
- 归因：匿名 `analytics_session/event` + `order_attribution`；后台 `/keystatic/marketing/`。
- 与计划差异：账户订单页已补；交易页未做 37 语言；外部 AI 引用监测仍为人工基线。

## 1. 现状架构（as-is）

```
Browser
  └─ Cloudflare Pages (Astro 7 SSG, 3262 pages, 36 locales + EN)
       ├─ /api/checkout        Pages Function → Stripe Checkout（legacy 单件，默认关闭）
       ├─ /api/ask?            Worker zone routes:
       │     contact-worker    /api/contact（D1 inquiry + RFQ/lead + Resend + Turnstile + rate_limit）
       │     commerce-worker   /api/cart*, /api/checkout/session*, /api/shipping/quote*,
       │                       /api/analytics/*, /api/orders/*, /api/webhooks/payment*
       │     ai-worker         /api/chat|ask|search|embed|track|reindex|quota|sitemap + /api/ai/*
       │     admin-worker      /api/admin/*, /api/auth/*, /api/account/*（better-auth）
       │     news-worker       /news, /rss.xml
       │     automation-worker cron + GEO tasks
       ├─ Keystatic admin      /keystatic/*（内容 + inquiries + CRM + marketing + advisor stats + seo）
       └─ D1: auth, inquiry, rate_limit, advisor_event, cart/orders/payment,
              inventory, customer, analytics/attribution, lead/quotation
          R2: images/data/files · Vectorize: ai-index-v2
```

数据来源：

- 零售：`src/content/products/*.mdx`（sku/price/specs/gallery）+ `src/data/products.ts`（文案/FAQ/ai_specs）+ `src/data/product-commerce.json/.ts`（commerce SSOT，checkout/feed 共用）
- 工厂：`src/data/pool-catalog.ts`（系列/SKU/尺寸/墙厚/重量/FOB）
- PDP 结构化：`product-page-content.ts` + `product-page-content.l10n.json`
- 证据/合规：`product-evidence.ts`（报告账本）+ `product-compliance.ts`（声明分组）
- 运费：`product-shipping.ts`（费率/包装重量；缺数据 quoteRequired）

## 2. 目标架构（to-be，增量）

```
src/
  data/
    products.ts                 # 保留：文案与 AI 语义数据
    pool-catalog.ts             # 保留：工厂规格 SSOT
    product-commerce.ts         # 新增：零售 commerce 视图（价格/尺寸/容量/包装/库存/可购状态）
    product-shipping.ts         # 新增：配送区域/计费规则/时效
    product-compatibility.ts    # 新增：配件与加热/过滤兼容矩阵（按工厂型号）
  lib/
    commerce/ cart.ts pricing.ts checkout.ts validation.ts
    advisor/  product-matcher.ts compatibility.ts calculator.ts
    analytics/commerce-events.ts
  pages/
    cart.astro  checkout.astro  order-confirmation/[orderNumber].astro
    account/orders.astro  account/profile.astro
workers/
  commerce-worker/              # 新增：购物车/结账/订单/webhook/运费
  ai-worker/                    # 升级：推荐/比较/兼容/计算/购买意图
  contact-worker/               # 保留：询价入口
  admin-worker/                 # 升级：订单/CRM/归因只读看板
  automation-worker/            # 升级：GEO 监测与报告
migrations/
  0006_commerce_core.sql  0007_payment_events.sql  0008_inventory.sql
  0009_customer_data.sql  0010_marketing_attribution.sql  0011_order_confirmation.sql  0012_crm_pipeline.sql  0013_advisor_funnel.sql
scripts/
  validate-product-data.ts  validate-product-evidence.ts
  seo-quality-audit.mjs  i18n-quality-audit.mjs
  prod-smoke.mjs --commerce (smoke:commerce)
```

### 2.1 产品数据分层（关键设计）

三层，不合并为单表：

1. **零售商品层** `product-commerce.ts`：`productId`（稳定内部 ID）、`retailSku`、`factoryModelIds[]`、价格/币种、尺寸、容量、包装、库存、可购状态、`verified` 状态。生成给 PDP/Compare/Merchant Feed/AI 使用。
2. **工厂规格层** `pool-catalog.ts`：工厂型号/系列/尺寸/墙厚/重量/FOB/MOQ，保持现状，供 B2B/Compare/报价。
3. **文案与 SEO 层**：`products.ts` + MDX + l10n 字典，不改 URL。

约束：

- 零售价与 FOB 永不同表字段混用；零售 Offer 只能引用 `retail.price`。
- 缺失规格不得推断：`verified: 'pending'` 时 PDP 显示未确认提示，Finder 不自动匹配，Merchant Feed 不发布该商品。
- SKU/型号/单位/品牌为受保护字段，翻译管线不得修改（现有 `PRESERVE_PATTERNS` 需扩展到 `product-commerce` 输出）。

### 2.2 零售交易（B2C）

- `commerce-worker` 负责 `/api/cart*`、`/api/checkout/session`、`/api/orders/:number?token=`、`/api/webhooks/payment`、`/api/shipping/quote`、`/api/analytics/session|event`。
- 购物车允许匿名（HttpOnly `fb_cart` token + 30 天过期），结账时收集邮箱/地址。
- 服务端重新读取 `product-commerce.ts` 计算金额；绝不信任客户端金额。
- Payment Adapter 接口隔离 Stripe/PayPal；webhook 验签 + 事件幂等（`payment_event.provider_event_id` 唯一）。
- 订单状态：`pending_payment → payment_processing → paid → processing → shipped → delivered` + `cancelled/refund_pending/refunded/payment_failed`。
- 现有 `functions/api/checkout.ts` 保留为 legacy 单件入口；新流程统一走 commerce-worker，避免两套价格目录。
- `CHECKOUT_ENABLED` 仍为全局总开关，并与 `product-commerce.retail.enabled` 共同决定购买入口。

### 2.3 B2B CRM

- 保留 `inquiry` 为原始提交表；新增 `lead`、`lead_activity`、`lead_product_interest`、`lead_source`、`quotation`。
- 询价提交生成 `RFQ-YYYYMM-XXXX`，关联所选工厂型号与数量；后台在 Keystatic 下扩展 `crm/*`，复用 admin-worker 鉴权。
- 报价仅存记录/PDF 元数据，不在前端暴露客户数据。

### 2.4 AI Advisor 3.0

- 三层：**事实库**（product-commerce + pool-catalog + compliance）→ **确定性计算**（服务端 TS 模块：空间匹配、容量、满载重量、兼容性）→ **LLM 解释与引导**。
- 新 API：`/api/ai/recommend`、`/api/ai/compare`、`/api/ai/compatibility`、`/api/ai/calculate`、`/api/ai/shopping-guide`；`/api/ask` 保持兼容。
- 推荐响应必须携带 `productId/sku/url/reason/matchedRequirements/limitations/evidence[]`；`verified=false` 的字段不得作为推荐依据。
- 扩展 `advisor_event.event_type`（迁移需放宽 CHECK 约束）：`advisor_open/question_submitted/recommendation_shown/product_clicked/comparison_opened/add_to_cart/checkout_started/purchase_completed/rfq_submitted`。

### 2.5 SEO / GEO / AEO

- 保持现有 @graph/JSON-LD、sitemap、llms、ai-corpus 与 37 语言管线；新增内容证据结构（`ContentEvidence`）与质量评分脚本，仅作内部指标。
- 自动生成内容必须经 `generated → fact_check → human_review → approved → published`，安全/压力/认证/加热电气/医疗功效类内容强制人工审核。
- 多语言质量审计新增：产品型号/SKU/单位/价格不变性、hreflang 双向、英文残留、法律页缺译。

### 2.6 分析与归因

- GA4（若启用）+ Cloudflare Analytics + D1 归因表；统一事件：`view_item/view_item_list/select_item/add_to_cart/remove_from_cart/begin_checkout/add_shipping_info/add_payment_info/purchase/generate_lead`。
- 事件仅带 SKU/locale/country/source/campaign/session/device，不带 PII。
- first/last touch 归因表；AI 来源需结合 referrer/UTM 判定，不并入 Direct。

## 3. 兼容与迁移策略

- 所有新页面/字段增量添加；现有 URL、canonical、hreflang、sitemap 条目保持不变。
- D1 迁移只新增表/列；`advisor_event` 扩事件类型需在建表迁移中放宽 CHECK（新迁移重建表或新表并存）。
- 生产/开发环境分离：D1、R2、Workers 使用不同 binding；支付先 Sandbox。
- 回滚：代码回滚不删除订单/支付表；迁移向前兼容（新增列可空）。
