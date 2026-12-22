# Felizbay 3.0 — 实施计划（12 个 PR）

> 依据 `docs/felizbay-3.0-audit.md` 与 `docs/felizbay-3.0-architecture.md`。
> 每个 PR 独立可回滚；不合并多个领域。合并前必须通过：`npm run check`、`npm run build`、相关新增测试；发布前追加 `prod-smoke`。

## 执行顺序与依赖

| PR    | 主题                 | 优先级 | 依赖     | 主要文件                                                                     |
| ----- | -------------------- | ------ | -------- | ---------------------------------------------------------------------------- |
| PR-01 | 审计与基线           | P0     | —        | `docs/felizbay-3.0-*.md`（本次交付）                                         |
| PR-02 | 产品数据 SSOT + 校验 | P0     | PR-01    | `src/data/product-commerce.ts`、`scripts/validate-product-data.mjs`          |
| PR-03 | 规格与安全证据关联   | P0     | PR-02    | `product-compliance.ts`、`product-page-content.ts`、证据 JSON                |
| PR-04 | Commerce 数据库迁移  | P0     | PR-02    | `migrations/0006–0010`、`workers/shared/schema`                              |
| PR-05 | 购物车/交易 API      | P0     | PR-04    | `workers/commerce-worker/*`                                                  |
| PR-06 | 结账与支付           | P0     | PR-05    | `src/pages/{cart,checkout,order-confirmation}`、commerce-worker              |
| PR-07 | 库存与配送           | P1     | PR-05    | `product-shipping.ts`、inventory 表、`/api/shipping/quote`                   |
| PR-08 | B2B CRM / RFQ        | P1     | PR-04    | `migrations/0011_crm_pipeline.sql`、contact/admin worker、keystatic/crm      |
| PR-09 | AI Advisor 3.0       | P1     | PR-02/03 | `workers/ai-worker/*`、`src/lib/advisor/*`                                   |
| PR-10 | SEO/GEO 质量治理     | P1     | PR-01/03 | `scripts/seo-quality-audit.mjs`、`i18n-quality-audit.mjs`、automation-worker |
| PR-11 | 营销归因与看板       | P2     | PR-04/06 | `0012_marketing_attribution.sql`、admin-worker、analytics                    |
| PR-12 | 回归与性能           | P0     | 全部     | `scripts/prod-commerce-smoke.mjs`、CI、性能优化                              |

## PR-01 · 审计与基线（已完成）

交付：4 份文档；记录 6 个零售产品、3 个可购 SKU、单件 Stripe 但默认关闭、无购物车/订单、无 CRM/AI 结构化 API、无电商归因。

验收：文档与源码一致；不改源码。

## PR-02 · 产品数据 SSOT 与校验

状态：已完成（2026-12-21）。落地文件：`src/data/product-commerce.json`（结构化 commerce 数据，6 产品）、`src/data/product-commerce.ts`（类型与 CHECKOUT_CATALOG 派生）、`scripts/validate-product-data.ts`（`npm run validate:commerce`，已接入 `npm run check`）；`functions/api/checkout.ts` 与 `scripts/generate-merchant-feed.mjs` 改为读取同一数据源。

范围：

- 新增 `src/data/product-commerce.ts`（架构文档 §2.1 字段），映射现有 6 个 `products.ts` ID 与 MDX `sku/price/specs`；未确认字段显式 `verified: 'pending'`。
- 新增 `scripts/validate-product-data.mjs`：SKU 唯一、价格>0、币种合法、图片存在、零售价≠FOB、尺寸/容量/重量不互相替代、兼容关系必须引用有效工厂型号、缺数据不得自动补全。
- 将 `functions/api/checkout.ts` 的 `PRODUCT_CATALOG` 改为读取同一数据源（构建产物或生成文件），消除价格双源。
- 不修改公开页面行为（本 PR 仅数据层 + 校验）。

验收：

- 6 个零售产品可读；3 个可购 SKU 正常；48 工厂 SKU 不丢失。
- 零售价与 FOB 无交叉引用；`validate-product-data` 0 error。
- 现有 `npm run check`/`build`/`validate-dist`/Merchant Feed（关闭态）保持通过。

## PR-03 · 规格与安全证据

状态：已完成（2026-12-21）。落地文件：`src/data/product-evidence.ts`（7 份公开报告 + 10 条声明证据状态）、`scripts/validate-product-evidence.ts`（`npm run validate:evidence`，已接入 `npm run check`）；两套 PDP 在 Material Compliance & Testing 卡片展示适用报告 PDF 链接；`product-commerce.json` 新增字段级 `verification`（price/dimensions/capacity/shipping/compatibility）；证据匹配改为严格 `scopeType`（product/model/series/batch/material），禁止 series 回退；新增 `npm run test:evidence` 回归测试；后台新增 `/keystatic/product-readiness/` 数据完整度看板。

范围：

- 为 `product-compliance.ts` / `product-page-content.ts` 增加证据引用（报告 ID、型号、条件、验证日期），新增 `ContentEvidence` TS 类型与校验。
- PDP 仅对已验证规格展示“confirmed”；未验证显示提示，不出现在 Offer/Merchant Feed。
- 压力/承重/电气/认证声明必须绑定 SKU 与报告；禁止跨型号复用测试结论。

验收：证据覆盖率报表；无证据主张为 0；PDP/JSON-LD 不再输出未验证数值。

## PR-04 · Commerce 数据库

状态：已完成（2026-12-21）。落地迁移：`0006_commerce_core.sql`（cart/cart_item/orders/order_item/order_address）、`0007_payment_events.sql`（payment/payment_event/refund）、`0008_inventory.sql`（inventory_item/inventory_reservation）、`0009_customer_data.sql`（customer/customer_address）、`0010_marketing_attribution.sql`（analytics_session/analytics_event/order_attribution）。本地 D1 全量迁移可重复执行；已验证金额合计 CHECK、webhook 幂等唯一索引、库存占用 CHECK。Drizzle 类型随 PR-05 commerce-worker 一并引入。

范围：新增 `0006_commerce_core.sql`（cart/cart_item/orders/order_item/order_address）、`0007_payment_events.sql`、`0008_inventory.sql`、`0009_customer_data.sql`、`0010_marketing_attribution.sql`；`workers/shared/schema` 同步类型。

验收：本地 D1 迁移可重复执行；外键/唯一索引（provider_event_id）；不影响现有 inquiry/rate_limit/advisor_event。

## PR-05 · 购物车与交易 API

状态：已完成（2026-12-21）。落地 `workers/commerce-worker/`（`GET /api/cart`、`POST /api/cart/items`、`PUT/DELETE /api/cart/items/:sku`、`DELETE /api/cart`），匿名 HttpOnly cookie、同源校验、D1 限流、服务端按 `product-commerce.ts` 重算价格、`PUT` 幂等、过期购物车清理；`deploy-workers` 与 README/TECH worker 清单已更新。本地集成测试通过：加购累计、重复 PUT 幂等、未知 SKU/数量/跨源 4xx、删除清空、cookie 延续。

范围：`workers/commerce-worker` 路由：`GET /api/cart`、`POST /api/cart/items`、`PATCH/DELETE /api/cart/items/:id`；匿名 session + 过期清理；限流；服务端价格重算；重复请求幂等。

验收（对应整改文档）：游客可加购/改数量/删除；服务端校验价格；重复请求不重复添加；过期购物车可清理；API 限流生效。

## PR-06 · 结账与支付

状态：核心链路已完成（2026-12-21）；上线 gate 见 `docs/commerce-production-readiness.md`。新增 `/cart/`、`/checkout/`、`/order-confirmation/`（noindex），commerce-worker 增加 `POST /api/checkout/session`、`GET /api/orders/:number?token=`、`POST /api/webhooks/payment`；`orders` 增加 `cart_id`/`public_token`（0011）；PDP/卡片/粘性条 Buy Now 改为加入购物车。已本地验证：无 Stripe key 返回 503、无运费报价返回 409、配置报价后假 key 创建订单返回 502、HMAC 签名 webhook 首次 200/重复 duplicate、订单查询错误 token 404、金额与 currency 校验。账户订单页已补（`/account/orders/`，EN-only + noindex）；真实 Stripe Sandbox 端到端待配置 secrets 后联调；`CHECKOUT_ENABLED` 仍为 false，避免未配置时暴露支付入口。

范围：`/cart`、`/checkout`、`/order-confirmation/[orderNumber]`、账户订单页；Payment Adapter（Stripe Sandbox 优先）；`POST /api/checkout/session`；`POST /api/webhooks/payment` 验签+幂等；订单状态机；PDP CTA 由数据驱动启用。

验收：Sandbox 端到端下单；webhook 重放不重复订单/扣库存；服务端金额为准；移动端可用；`CHECKOUT_ENABLED` 与 Stripe 配置一致。

## PR-07 · 库存与配送

状态：框架已完成（2026-12-21）。新增 `src/data/product-shipping.ts`（无编造费率；默认返回 quoteRequired）、`POST /api/shipping/quote`、结账运费写入订单与 Stripe shipping option；库存按 SKU 预留/提交/释放，订单过期清理；`SHIPPING_RATES_JSON` 可注入已审核费率。已验证费率公式（base + ceil(kg)×perKg）、无费率/无重量返回 quoteRequired、结账在无报价时返回 409。当前 3 个零售 SKU 的 `packedWeightKg` 仍为 pending，因此生产结账会明确要求运费报价，而不是免运费或猜测价格。

范围：库存表与保留/释放；`product-shipping.ts` 规则；`/api/shipping/quote`；结账页运费；缺货/超卖保护。

验收：库存扣减与回滚正确；运费按国家/重量计算；并发下单不超卖。

## PR-08 · B2B CRM / RFQ

状态：框架已完成（2026-12-21）。新增 `0012_crm_pipeline.sql`（lead/lead_activity/lead_product_interest/lead_source/quotation）；contact-worker 每次询价生成 `RFQ-YYYYMM-XXXX` 与 lead、兴趣、来源、活动记录；admin-worker 增加 leads 列表/详情/状态/活动/报价/CSV；后台新增 `/keystatic/crm/`。已验证：wholesale 提交写入 RFQ、target price、private label、工厂型号、来源与活动；contact/admin Worker dry-run 通过。公开表单的结构化新字段尚未在 37 语言表单 UI 暴露，API 已接受。

范围：`0012_crm_pipeline.sql`（lead/activity/product_interest/source/assignment）；询价表单新增结构化字段（business type/country/factory SKU/quantity/target price/private label/packaging/certs/delivery/file）；RFQ 编号；后台 `keystatic/crm/*`；CSV/报价记录。

验收：提交生成 RFQ；Lead 状态流转；后台鉴权；原 `inquiry` 数据不丢；无公开 CRM API。

## PR-09 · AI Advisor 3.0

状态：结构化 API 已完成（2026-12-21）。新增 `src/lib/advisor/{product-matcher,compatibility,calculator,shopping-guide}.ts` 与 ai-worker 端点 `/api/ai/recommend|compare|compatibility|calculate|shopping-guide`；推荐只使用 3 个零售 SKU 的已发布事实，缺尺寸返回 insufficient_data，jets 返回 no_match，商业项目返回 project_review_required；计算器输出 estimated 与假设。`0013_advisor_funnel.sql` 扩展 advisor_event 事件类型，推荐请求写入 recommendation_shown。已验证 5 个端点 200、加热场景只返回 SPA、体积计算与兼容性 needs_confirmation、事件落库。

范围：`src/lib/advisor/{product-matcher,compatibility,calculator}.ts` 确定性实现；ai-worker 新 API；推荐响应含 evidence；扩 `advisor_event` 事件；严格使用 `product-commerce` 的 verified 数据。

验收（对应整改文档）：不推荐不存在 SKU；不编造尺寸/认证；不兼容配件不推荐；无法确认时明确提示；每条推荐可追溯到数据字段；旧 `/api/ask` 兼容。

## PR-10 · SEO/GEO 质量治理

状态：审计与基线已完成（2026-12-21）。新增 `scripts/seo-quality-audit.mjs`（100 分制页面评分，排除交易/admin/noindex）与 `scripts/i18n-quality-audit.mjs`（37 UI 字典 parity、产品 SKU 不变性、hreflang 覆盖）；新增 `docs/felizbay-3.0-seo-geo-baseline.md`。实测：3,073 可索引页平均 99.2/100、6 页低于 70；UI key 缺失 0、SKU 差异 0。外部 AI 平台引用/品牌提及监测仍需平台 API 或人工采样，未在本期伪造自动化结果。

范围：`seo-quality-audit.mjs`（100 分制内部指标）、`i18n-quality-audit.mjs`（缺译/hreflang/单位/SKU 不变性/英文残留）、证据结构与页面评分接入；automation-worker 增加 brand-mention/citation/product-accuracy 报告；自动内容审核状态机。

验收：审计脚本可重复；现有 sitemap/hreflang/canonical 0 回归；自动生成内容不直接发布；基线 26 问题×6 平台保留。

## PR-11 · 营销归因与看板

状态：第一方归因已完成（2026-12-21）。新增 `CommerceAnalytics.astro`（匿名 localStorage session，无 PII）、commerce-worker `POST /api/analytics/session|event`、结账写入 order_attribution、webhook 支付成功写 purchase 事件；admin-worker 增加 `/api/admin/marketing/stats|attribution`，后台新增 `/keystatic/marketing/`。已验证 session/event 落库、UTM/设备/国家字段、事件计数；admin API dry-run 通过。GA4 ecommerce 仍为可选，本期事件先落 D1。

范围：GA4 ecommerce 事件（可选）+ D1 事件表；first/last touch；admin 看板（Revenue/Orders/AOV/Top Products/Leads/AI assisted）；零售与 B2B 金额分栏。

验收：事件无 PII；订单/询盘可归因；看板数字与 D1 一致；AI 来源不并入 Direct。

## PR-12 · 回归与性能

状态：回归工具与发布清单已完成（2026-12-21）。`prod-smoke.mjs` 默认 60 项保持不变，新增 `--commerce` 5 项（cart/checkout 页、cart API、shopping-guide、calculate）；新增 `npm run smoke:commerce` 与 `docs/felizbay-3.0-release-checklist.md`。性能沿用现有 lazy-load、图片尺寸注入与静态 SSG；真实移动端支付/Sandbox 验收需部署 secrets 后执行。

范围：扩展 `prod-smoke`（不删除现有 60 项）；`prod-commerce-smoke`（Sandbox/幂等/webhook）；移动端性能优化（延迟加载 AI、减少首屏 JS、AVIF/WebP）。

验收门槛：

- TypeScript 0 error；Build 成功；现有 smoke 全通过；产品数据无冲突；sitemap/hreflang/canonical 无回归；0 新增断链；Sandbox 支付通过；订单幂等通过；无未处理 Critical/High 安全问题；移动端结账实机通过；AI 固定测试集通过；回滚方案演练通过。

## 发布策略

- 分支：`main` 生产、`develop` 集成、`feature/*` 功能；支付先 Sandbox。
- 环境隔离：D1/R2/Workers 开发与生产分离；禁止开发环境操作生产订单。
- 分阶段上线：PR-02/03 先数据与证据 → PR-04/05/06 交易 → PR-08/09 B2B/AI → PR-10/11 治理与归因 → PR-12 回归。
- 每次发布保留 `validate-dist`、`audit-links`、SEO gate、Worker dry-run 作为硬门槛。

## 当前阻塞（需要业务/工厂输入）

1. 蓝色/灰色零售款精确外径/内径/高度、容量、包装尺寸/重量（工厂确认）。
2. RS2018 包装内容与加热器/过滤/按摩兼容清单（型号级）。
3. 目标市场支付与物流方案（Stripe 开户资格、配送国家/运费）。
4. 证据文件（测试报告/认证编号）与 SKU 的对应关系。
