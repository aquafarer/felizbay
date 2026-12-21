# Felizbay 3.0 — 仓库审计与现状基线

> 日期：2026-12-20 · 范围：`aquafarer/felizbay` 本地仓库 `main`（commit `f08df42`）
> 依据：`AGENTS.md`、`TECH.md`、`README.md`、`SETUP.md`、`package.json`、`astro.config.ts`、`wrangler.toml`、`migrations/`、`src/data/*`、`workers/*`、`scripts/*`
> 性质：Phase 1 只读审计。**本文件不包含任何源码/配置/生产数据修改**。

## 1. 结论摘要

现有站点是成熟的 **Astro 7 + Cloudflare Pages + 5 Workers + D1/R2/Vectorize** 静态电商内容站，SEO/GEO/多语言基础完整。Felizbay 3.0 不需要重建，需要补齐 **产品数据（commerce 层）→ 零售交易 → B2B CRM → AI 产品助手 → 归因分析** 这条商业链路。

关键事实（与整改文档的前提有差异，需以本节为准）：

- 零售产品为 **6 个**（`products.ts` 的 `id` 列表），不是 5 个：rectangular、round-blue、round-grey、hot-tub-square-rect、hot-tub-round、drop-stitch-dog-pool。
- 真正可在线单件购买的是 **3 个 SKU**：`FZ-POOL-RND-BLUE` ($299)、`FZ-POOL-RND-GREY` ($399)、`FZ-SPA-RND` ($499，RS2018)。
- 已有 **Stripe Checkout（单商品）**：`functions/api/checkout.ts`，但由 `src/data/site/checkout.ts` 的 `CHECKOUT_ENABLED = false` 全局关闭。
- **没有购物车、订单、库存、支付 webhook、客户账户、结账页、订单确认页**；D1 无 commerce 表。
- 已有 B2B 询价（D1 `inquiry` + Resend + Turnstile + 限流 + routing）与后台 `/keystatic/inquiries`；**没有 CRM/Lead/RFQ/报价表**。
- AI Worker 为单文件 `workers/ai-worker/index.ts`，已有 `/api/chat`、`/api/ask`、`/api/search`、`/api/embed`、`/api/track`、`/api/reindex`、`/api/quota`、`/api/sitemap`；**没有结构化推荐/兼容/计算 API**。
- Find Your Pool v2 已有确定性空间匹配与 FOB 参考价；3 个零售 SKU 中蓝色/灰色款**精确尺寸未公布**，界面显示 “Insufficient data”。独立 `/pool-volume-calculator/` 已存在。
- 分析仅有 Cloudflare Web Analytics + 可选 GA4 基础脚本；**没有电商事件（view_item/add_to_cart/purchase 等）**。

## 2. 审计方法与证据

逐项读取源码而非 README 描述；使用命令与文件定位：

- 产品数据：`src/data/products.ts`（接口 + 6 条记录）、`src/content/products/*.mdx`（sku/price/specs frontmatter）、`src/data/pool-catalog.ts`（工厂系列/48 SKU）、`src/data/product-page-content.ts`、`src/data/product-business-data.ts`、`src/data/product-compliance.ts`
- 交易：`functions/api/checkout.ts`、`src/data/site/checkout.ts`、`src/pages/products/[slug].astro`、`src/components/product/StickyBuyBar.astro`、`src/components/widgets/ProductCard.astro`
- 数据层：`migrations/0000_init.sql` … `0005_advisor_event.sql`、`workers/shared/schema`
- 询价：`workers/contact-worker/index.ts`、`src/pages/keystatic/inquiries.astro`
- AI：`workers/ai-worker/index.ts`
- GEO/SEO：`scripts/geo-build.mjs`、`scripts/generate-geo-files.ts`、`scripts/generate-ai-corpus.mjs`、`scripts/05_ci_gate.py`、`scripts/generate-merchant-feed.mjs`、`scripts/prod-smoke.mjs`
- 多语言：`src/i18n/*`、`scripts/generate-data-json.mjs`、`scripts/translate-*`

## 3. 功能现状矩阵

状态定义：**确认存在**＝源码可验证且接入生产路径；**部分存在**＝有代码但未闭环/未启用；**缺失**＝无实现。

### 3.1 产品与规格数据

| 能力                       | 状态     | 证据/说明                                                                                                         |
| -------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------- |
| 零售产品主数据             | 确认存在 | `src/data/products.ts` 6 条 `ProductRecord`（描述/ai_specs/FAQ，无价格/尺寸/commerce 字段）                       |
| 零售 SKU/价格              | 部分存在 | SKU、价格在 MDX frontmatter（`sku`、`price.amount/currency`）；`FZ-SPA-RND` 有 `fixedSetSize`；无统一 commerce 层 |
| 工厂 SKU 目录              | 确认存在 | `src/data/pool-catalog.ts` 系列/尺寸/墙厚/重量/FOB；Compare 与 Finder 读取                                        |
| 零售精确尺寸/容量/包装重量 | 缺失     | 蓝/灰款 specs 无尺寸、容量、包装重量；Finder 显示 “Insufficient data”                                             |
| 配件兼容关系               | 部分存在 | `hot-tub-round.mdx` 有 `Compatibility` 文本 spec；无结构化兼容模型或 `product-compatibility.ts`                   |
| 库存                       | 缺失     | 无库存字段/表；`CHECKOUT_ENABLED` 静态开关代替                                                                    |
| 数据校验脚本               | 缺失     | 无 `validate-product-data.mjs` / `validate-commerce.mjs`；`validate-dist` 仅检查 HTML 产物                        |
| 产品数据 SSOT              | 部分存在 | 工厂规格以 `pool-catalog.ts` 为准；零售价格分散在 MDX 与 `functions/api/checkout.ts` 硬编码目录                   |

### 3.2 零售交易（B2C）

| 能力                | 状态     | 证据/说明                                                                                                                  |
| ------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------- |
| Buy Now（单件）     | 部分存在 | `/api/checkout` 创建 Stripe Checkout Session；`success_url` 回产品页 `?checkout=success`；被 `CHECKOUT_ENABLED=false` 关闭 |
| 购物车              | 缺失     | 无 cart 页面/API/D1 表                                                                                                     |
| 结账/订单确认/账户  | 缺失     | 无 `/cart`、`/checkout`、`/order-confirmation`、`/account`                                                                 |
| 服务端价格校验      | 部分存在 | Checkout 用硬编码 `PRODUCT_CATALOG` 的 `unitAmount`（不信任客户端），但与 MDX 价格存在双源风险                             |
| 支付 webhook / 幂等 | 缺失     | 无 webhook 路由、`payment_event` 表                                                                                        |
| 订单/退款/发货      | 缺失     | 无 orders/order_item/payment 表与后台                                                                                      |
| 运费/配送           | 缺失     | 无 shipping adapter/quote                                                                                                  |
| 多币种              | 部分存在 | 价格固定 USD；无币种切换                                                                                                   |
| Merchant Feed       | 部分存在 | `generate-merchant-feed.mjs` 以 `CHECKOUT_ENABLED` 与价格×100 校验为门禁；关闭时输出空 feed                                |

### 3.3 B2B 询价 / CRM

| 能力               | 状态     | 证据/说明                                                                                                                           |
| ------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 询价提交与 D1 存储 | 确认存在 | `contact-worker` 写入 `inquiry`；字段含 company/country/business_type/quantity/requirements/logo_key                                |
| 反垃圾/限流/邮件   | 确认存在 | honeypot、Turnstile、`rate_limit` 5/h、Resend（Reply-To）                                                                           |
| 询价分类路由       | 确认存在 | `INQUIRY_TYPES = retail/wholesale/oem/support`                                                                                      |
| 后台查看/导出      | 部分存在 | `/keystatic/inquiries` 列出最新 50；`/api/admin/inquiries.csv` 导出                                                                 |
| Lead/RFQ/报价/跟进 | 缺失     | 无 lead/lead_activity/lead_product_interest/quotation 表与 UI；无 RFQ 编号                                                          |
| B2B 表单字段       | 部分存在 | business_type/quantity/requirements 已有；缺 target price、product category/factory SKU、certifications、delivery date 等结构化字段 |

### 3.4 AI Advisor

| 能力           | 状态     | 证据/说明                                                                             |
| -------------- | -------- | ------------------------------------------------------------------------------------- |
| RAG 问答       | 确认存在 | `ai-worker`：Workers AI + Vectorize（BGE-M3），`/api/chat`、`/api/ask`、`/api/search` |
| 反幻觉提示     | 确认存在 | 系统 Prompt 明确“不得虚构产品/价格/规格”，高层/阳台场景拒绝推荐                       |
| 结构化推荐 API | 缺失     | 无 `/api/ai/recommend                                                                 | compare | compatibility | calculate | shopping-guide` |
| 确定性计算引擎 | 部分存在 | Finder 客户端匹配零售 3 SKU；`pool-volume-calculator` 独立页面；未统一为服务端模块    |
| 证据化输出     | 缺失     | 返回自由文本 + 来源列表；无 `ProductRecommendation`/`ContentEvidence` 结构            |
| 转化事件       | 部分存在 | `advisor_event` 仅 `quiz_filter/result_click/no_match`；无推荐→点击→加购→下单链路     |

### 3.5 SEO / GEO / AEO

| 能力                   | 状态     | 证据/说明                                                                                                                                |
| ---------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| 多语言静态页           | 确认存在 | 36 本地化 + EN；i18n 生成管线与翻译字典                                                                                                  |
| Entity/JSON-LD         | 确认存在 | `src/utils/schema-graph.ts`、`facts.json`、首页 @graph                                                                                   |
| Sitemap/llms/ai-corpus | 确认存在 | 7 类 sitemap、`llms.txt`、`llms-full.txt`、`dist/ai-corpus`                                                                              |
| SEO 闸门               | 确认存在 | `scripts/05_ci_gate.py`：结构/词数/标题/翻译缺口；当前 0 阻断、34 C 告警                                                                 |
| 页面质量评分           | 缺失     | 无 `seo-quality-audit.mjs`                                                                                                               |
| 证据结构               | 缺失     | 无 `ContentEvidence` 统一字段/校验                                                                                                       |
| GEO 监测               | 部分存在 | `docs/ai-visibility-baseline.md` 手工基线；automation-worker 有 geo-generator/score/task-export，无 citation/brand-mention/accuracy 监测 |
| 多语言质量审计         | 部分存在 | `check-translations.mjs` + 翻译管线；无 hreflang 双向/价格单位/术语专项审计脚本                                                          |
| 人工审核流             | 部分存在 | 内容经 Keystatic/PR 人工发布；GEO 自动生成未见审核状态机                                                                                 |

### 3.6 分析 / 后台

| 能力                     | 状态     | 证据/说明                                                                                                |
| ------------------------ | -------- | -------------------------------------------------------------------------------------------------------- |
| Cloudflare Web Analytics | 确认存在 | `CloudflareAnalytics.astro`，`PUBLIC_CF_ANALYTICS_TOKEN` 注入                                            |
| GA4 基础脚本             | 部分存在 | `Analytics.astro` 支持 gtag；生产依赖 `ANALYTICS` 配置，无 ecommerce 事件                                |
| 电商漏斗/归因            | 缺失     | 无事件 schema、无 first/last touch 表                                                                    |
| Admin 内容管理           | 确认存在 | `/keystatic/*`：about/branding/faqs/navigation/inquiries/advisor-stats/seo 等 29 页                      |
| Admin 订单/CRM/营销看板  | 缺失     | 无 orders/leads/marketing 页面                                                                           |
| 发布门槛                 | 确认存在 | CI：`npm run check`、`npm run build`；`prod-smoke` 60 项（线上）；`validate-dist`/`audit-links` 本地门禁 |

## 4. 风险与优先级

### P0（阻塞商业闭环）

1. **零售规格缺口**：蓝/灰款无精确尺寸/容量/包装重量 → Finder 无法给出确定匹配，PDP 无法回答“能否放进庭院”。
2. **交易链路不完整**：仅单件 Stripe 且默认关闭；无购物车/订单/webhook/库存/结账页。
3. **价格双源**：MDX `price` 与 `functions/api/checkout.ts` 硬编码 `PRODUCT_CATALOG` 可能漂移；Merchant Feed 校验只覆盖部分链路。
4. **规格证据不可追溯**：测试报告/合规文档未与 SKU 建立结构化关联。

### P1（增长与差异化）

5. B2B 询价未产品化：无 RFQ 编号、结构化采购字段、Lead 状态与报价记录。
6. AI 仅问答：无结构化推荐/兼容/计算 API，无法把“推荐”落到可购买 SKU。
7. GEO 监测仅手工基线：无引用/品牌提及/参数准确率自动监测。

### P2（运营效率）

8. 无电商/归因数据：无法衡量 AI/SEO 到订单的转化。
9. 后台缺订单、CRM、营销看板。

## 5. 与整改文档的前提差异（必须纠正）

| 整改文档表述                                | 仓库事实                                     | 处理                               |
| ------------------------------------------- | -------------------------------------------- | ---------------------------------- |
| 5 个零售产品                                | 6 个（含 `drop-stitch-dog-pool`）            | 所有 PR 以 `products.ts` 6 条为准  |
| 三个零售 SKU                                | 可在线购买 3 个；另 3 个为 FOB/项目制        | 不把工厂 SKU 混入零售 Offer        |
| Merchant Feed 已有 checkout unitAmount 校验 | 存在但 `CHECKOUT_ENABLED=false` 时 feed 为空 | 开启支付前先补 commerce 数据与测试 |
| 没有购物车/支付服务                         | 有单件 Stripe Checkout Function，无订单闭环  | 增量扩展，不重复造轮子             |
| AI Advisor 已有事件追踪                     | 仅 3 类 advisor_event                        | 扩展事件，不删除旧类型             |

## 6. 验收基线（审计时实测）

- `npm run check`：0 errors / 0 warnings / 0 hints；ESLint、Prettier、i18n 全通过。
- `npm run build`：EXIT=0；3262 页；`validate-dist` PASS（3156 sitemap URL）；`audit-links` PASS（0 broken links/assets/hreflang/JSON-LD）；`fold-canonical folded=0`。
- SEO 闸门：翻译缺口 0、X=0、E=0、C=34（译文紧凑，非缺区块）。
- 5 个 Worker 均可 `wrangler deploy --dry-run` 打包。
- 未运行 `prod-smoke`（依赖生产域名网络）。

## 7. Phase 1 交付物

本审计配套文件：

- `docs/felizbay-3.0-architecture.md` — 现状与目标增量架构
- `docs/felizbay-3.0-implementation-plan.md` — 12 个 PR 的范围、依赖、验收与发布门槛
- `docs/felizbay-3.0-data-gaps.md` — 逐产品数据缺口与需工厂确认项

**下一步**：等待批准后从 PR-02（产品数据 SSOT 与校验）开始；在获批前不修改源码、迁移或生产配置。
