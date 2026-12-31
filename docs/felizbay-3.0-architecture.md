# Felizbay 3.0 架构（增量更新）

> 最后更新：2026-12-31。原则：保留 Astro 7 SSG + Cloudflare Pages + 6 Workers + D1/R2/Vectorize；不改变公开 URL、canonical、hreflang 行为；只做增量扩展。

## 0. 当前实施状态

- 6 个 Worker：`contact-worker`、`commerce-worker`、`ai-worker`、`admin-worker`、`news-worker`、`automation-worker`。
- 38 个本地化语言目录 / ~3,262 个静态页面；Astro `output: 'static'`，无 SSR adapter。
- D1 迁移 `0000`–`0014`：auth、inquiry、rate_limit、advisor_event、commerce/order/payment/inventory、customer、analytics/attribution、CRM lead/quotation、advisor funnel、AI referral attribution。
- 交易页 `/cart/`、`/checkout/`、`/order-confirmation/`、`/account/orders/` 为 EN-only + noindex；`CHECKOUT_ENABLED=false` 仍是总开关，Stripe/运费/包装数据未验证前不对外开单。
- AI Advisor 已提供确定性 `/api/ai/recommend|compare|compatibility|calculate|shopping-guide`。
- AI RAG：Workers AI `bge-m3` embeddings + `@cf/meta/llama-3.3-70b-instruct-fp8-fast`（2026-12-31 替换已下线的 `llama-3.2-3b-instruct`），Vectorize `ai-index-v2`（1024 维 cosine）。
- GEO 监测、证据型 FAQ 生成、AI 引荐归因已上线并通过生产部署；AI 可见性首轮真实抽样仍需上传真实 prompts/config 后触发一次。
- 生产部署：GitHub Actions `Build & Deploy` 成功；`npm run smoke:commerce` 78/78；生产 GEO 审计 26 targets / 228 checks 全通过。

## 1. 架构总览

```
Browser
  -> Cloudflare CDN / WAF / HTTP3
  -> Cloudflare Pages (Astro 7 SSG, 37 locales)
       /api/contact*                              -> contact-worker
       /api/cart*, /api/checkout/session*         -> commerce-worker
       /api/shipping/quote*, /api/analytics/*,    -> commerce-worker
       /api/orders/*, /api/webhooks/payment*
       /news*, /rss.xml*                          -> news-worker
       /api/chat*, /api/ask*, /api/search*,       -> ai-worker
       /api/embed*, /api/reindex*, /api/track*, /api/ai/*
       /api/admin/*, /api/auth/*, /api/account/*  -> admin-worker
       /api/automation/*                          -> automation-worker
  -> D1 Felizbay-db
       auth / inquiry / news / rate_limit / advisor_event /
       cart / orders / payment / inventory / customer /
       analytics_session / analytics_event / order_attribution / lead / quotation
  -> R2 felizbay-assets (images, files)
  -> R2 felizbay-data (SEO/GEO/AI data, prompts, reports, cache)
  -> Vectorize ai-index-v2 (1024-d cosine)
```

## 2. 产品与交易栈

- 产品数据分层：`src/data/products.ts`（文案/AI 语义）、`pool-catalog.ts`（工厂规格/FOB SSOT）、`product-commerce.ts`（零售 commerce 视图）、`product-evidence.ts`（报告账本）、`product-compliance.ts`（声明分组）、`product-shipping.ts`（运费规则）。
- `commerce-worker`：匿名购物车（`fb_cart` HttpOnly, 30 天）、服务端定价、Stripe Checkout + HMAC webhook、库存预留/提交、运费报价、订单查询、first-party analytics、order attribution。
- `admin-worker`：better-auth 管理后台、CRM lead/activity/quotation、marketing stats/attribution、account orders、GitHub-backed Keystatic CMS。
- `contact-worker`：inquiry + `RFQ-YYYYMM-XXXX` lead/leadSource；从匿名 `analyticsSessionId` 解析 first-touch referral/UTM。
- `ai-worker`：RAG 搜索/聊天、AI Advisor 结构化接口、track、reindex；`REINDEX_TOKEN` 保护重建接口。
- 前端交易页 noindex，sitemap 排除；不改变现有产品页 URL/canonical/hreflang。

## 3. GEO / AI 可见性栈（2026-12 新增）

### 3.1 证据型 GEO 审计

- 文件：`workers/automation-worker/src/geo-audit.ts`、`geo-html.ts`、`geo-score.ts`。
- 入口：`GET /api/automation/geo/score`（Bearer token）与每日 `0 2 * * *` cron（cron 直接调用，不需要 token）。
- 默认目标：18 个核心页面/语言版本（首页、about、contact、products、retail/wholesale PDP、compare、guide、de/es/fr/ar 首页与 about、de/es 本地化 PDP）+ 8 个机器端点（robots、sitemap-index、sitemap-products、llms.txt、llms-full.txt、llms-index、entity.json、product markdown）。
- 每项检查返回 `pass` / `fail` / `unverifiable` + 原始证据 + 修复建议；不把爬虫结果当作 AI 引用或排名。
- 输出：`seo/scores/geo.json`；本地/生产复测：`npm run geo:audit [--base URL --site URL]`。
- 结果：生产 26 targets / 228 checks 全部 pass。

### 3.2 证据型 FAQ 生成

- 文件：`geo-generator.ts`、`geo-html.ts`；入口 `POST /api/automation/geo-generate`。
- 输入：R2 `geo/templates/index.json`；模板必须包含 `sourceUrl`、`questions[].q/a`、`evidence`（≥12 字符）。
- 抓取来源页并验证每个 evidence 逐字出现在可见文本；未通过、缺来源、非允许域名的模板进入 `skipped`，绝不输出 `auto-generated` 占位文本。
- 输出：`geo/generated/index.json`（含 `items`、`skipped`、`skippedCount`）。

### 3.3 AI 可见性抽样

- 文件：`geo-visibility-core.ts`、`geo-visibility.ts`；入口：
  - `POST /api/automation/geo/visibility`（Bearer token；可选 `?force=1`）
  - `GET /api/automation/geo/visibility`（Bearer token；返回 latest/runs/trend）
  - 每周一 `0 3 * * 1` cron 自动运行。
- 引擎适配：OpenAI Responses（web search）、Perplexity、Anthropic web search、Gemini google_search；当前生产仅配置 Gemini。
- 输入：
  - `geo/visibility/prompts.json` 优先；否则从 `analytics/gsc/history.json` 的采购意图查询回退；
  - `geo/visibility/config.json`（品牌别名、自有域名、竞品 watchlist；无确认竞品时为空数组）；
  - 默认最多 8 个 prompt，按 locale 轮询抽样。
- 每条 observation：引擎/模型、问题、locale/market、原文回答、引用 URL/域名、品牌提及、自有引用、竞品命中、外部引用域名；原始 provider 响应写入 `geo/visibility/runs/<runId>.json`。
- 汇总与趋势：`geo/visibility/latest.json` + `geo/visibility/history.json`（最近 26 次）；按引擎、locale、question 聚合。
- **Gemini 免费额度保护**：仅 Gemini 时并发 1；请求最小间隔 6.5s；429/503 等待 20s 最多重试一次；6 小时运行冷却；`?force=1` 仅用于明确接受额外配额时。不要连续手动触发。

### 3.4 AI 引荐闭环

- 共享分类器：`workers/shared/referral.ts`；识别 ChatGPT、Perplexity、Claude、Gemini、Copilot、Grok、DeepSeek、Meta AI、Poe、You、Mistral、Kimi 等（referrer host 或 UTM）。
- 迁移：`migrations/0014_ai_referral.sql`（`analytics_session` / `order_attribution` 增加 `referral_channel`、`ai_platform` + 历史回填）。
- `commerce-worker`：session 入口分类并保留 first-touch；checkout 写入订单归因（AI 来源 `source=platform`, `medium=ai_referral`，不落入 direct）。
- `contact-worker`：用表单提交的匿名 `analyticsSessionId` 查 session，补齐 lead/leadSource 的 source/medium/campaign/referrer/landingPath。
- `admin-worker` (`ai-referral-stats.ts`) + `/keystatic/marketing/`：按平台看 sessions → `generate_lead` → paid orders/revenue，以及 Top AI landing pages。
- 明确边界：爬虫访问、答案引用、引荐会话、订单分别计量，不混为同一个 GEO 成功指标。

## 4. 运营入口与命令

| 操作                 | 命令/入口                                                             |
| -------------------- | --------------------------------------------------------------------- |
| 全量检查             | `npm run check`                                                       |
| 构建                 | `npm run build`                                                       |
| 生产 smoke           | `npm run smoke:commerce`                                              |
| 性能预算             | `npm run perf:budget`                                                 |
| GEO 审计             | `npm run geo:audit`（生产/本地；`--site` 校验 canonical 站点）        |
| GEO 测试             | `npm run test:geo`                                                    |
| 归因测试             | `npm run test:attribution`                                            |
| 部署                 | push `main` 或 `gh workflow run deploy.yml --repo aquafarer/felizbay` |
| 手动 GEO score       | `GET https://felizbay.com/api/automation/geo/score` + Bearer          |
| 手动可见性           | `POST /api/automation/geo/visibility` + Bearer；`GET` 查看报告        |
| Secrets/本地配置说明 | `docs/github-secrets-setup.md`；本地 `.local/`（gitignored）          |

当前生产 Secrets：`AUTOMATION_API_TOKEN`、`GEMINI_API_KEY`、GSC 四件套、`REINDEX_TOKEN` 已同步；OpenAI/Perplexity/Anthropic 未配置。未带 token 访问自动化接口返回 401（token 已生效）。

## 5. 与参考项目的边界（未全量迁移）

已借鉴并上线：GEO 审计、证据约束生成、AI 回答/引用/品牌提及/竞品/趋势、AI 引荐到订单归因、Gemini 额度保护、CI/测试/部署诊断。

仍未实现：Elmo 的情感/位置/Share of Voice/Query Fan-Out/Opportunities/MCP、GEOInflow 的 CDN/Logpush 爬虫日志与爬虫身份核验/覆盖率、eGEOagents 的完整 fidelity gate/自动改写/fix-gaps、GEORank 的 30/60/90 计划/拓词工作台。它们是后续增量，不改变当前 SSG+Workers 架构。

## 6. 约束

- 不改变现有公开 URL、canonical、hreflang、sitemap 语义。
- 自动生成内容必须经证据校验与人工审核后发布；安全/认证/价格类内容不得自动发布。
- Secrets 不进入仓库；本地模板在 `.local/`（已加入 `.gitignore`）。
- 所有 Worker 保持轻量，数据从 R2/D1/Vectorize 运行时读取。
- Gemini 免费额度下，每周最多 8 个 prompt，单次运行冷却 6 小时；不要频繁 `force`。
