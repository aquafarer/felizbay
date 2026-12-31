# Felizbay 3.0 — SEO / GEO / i18n 质量基线

> 生成日期：2026-12-21 · 基于 `npm run build` 后的 `dist/`（commit `f7cbd89` + 本地 PR-10 脚本）
> 这些是内部质量指标，不是 Google/Bing/AI 平台的排名或引用结果。

## 1. 可重复审计命令

```bash
npm run audit:seo      # 100 分制页面清单 → tools/_work/seo-quality.json
npm run audit:i18n     # UI key parity + SKU invariance + hreflang 覆盖 → tools/_work/i18n-quality.json
npm run audit:quality  # 两者顺序执行
npm run check          # 构建前静态检查（含 commerce/evidence gate）
```

`tools/_work/` 为本地报告目录，不提交到仓库。

## 2. SEO 基线（本次实测）

| 指标       | 结果                                                                                  |
| ---------- | ------------------------------------------------------------------------------------- |
| 可索引页面 | 3,073（排除 admin/keystatic/cart/checkout/order-confirmation/search/noindex/en 镜像） |
| 平均分     | 99.2 / 100                                                                            |
| 低于 70 分 | 6 页                                                                                  |
| 问题计数   | title=76、words=70（其余检查项 0）                                                    |
| 最低页面   | `/ar                                                                                  | fi  | no  | sv  | th  | request-quotation/` 65 分；`/th/for-businesses/` 65 分；`/ai-answer-center/` 80 分 |

解释：

- 低分集中在 `request-quotation` 的短标题和译文紧凑正文；属于现有内容长度问题，不是结构缺失。
- `ai-answer-center` 页面正文低于 250 词阈值，属 AI 摘要型页面，保留但记录。
- 所有可索引页面 canonical 为绝对 URL；JSON-LD 解析失败 0（`audit-dist-links` 同步验证）。

## 3. i18n 基线（本次实测）

| 指标                | 结果                                           |
| ------------------- | ---------------------------------------------- |
| UI 字典             | 37 个，每个 253 个 key                         |
| 缺失 UI key         | 0                                              |
| 多余 UI key         | 0                                              |
| 产品页 SKU 集合差异 | 0                                              |
| hreflang 页面覆盖   | 各本地化 locale 约 84 页（root-only 页面不计） |

说明：`scripts/check-translations.mjs` 仍是硬门禁（0 issues）；本审计补充 UI key parity 与产品 SKU 不变性，避免译文页丢失型号/价格标识。

## 4. GEO / AEO 现状

已有：

- `dist/llms.txt`、`dist/llms-full.txt`、`dist/ai-corpus/`（37 locales，约 14,873 chunks）
- `entity.json` + `facts.json` + 首页 `@graph` + product `ProductGroup`
- `docs/ai-visibility-baseline.md` 的人工基线（26 个问题 × 6 个平台）
- `scripts/05_ci_gate.py` 的 SEO/GEO 结构门禁

本期新增：SEO 页面评分、i18n 质量审计、产品证据结构（PR-03）、AI Advisor 结构化事实输出（PR-09）。

仍未自动化：外部 AI 平台的引用/品牌提及/参数准确率监测需要平台 API 或人工采样；`docs/ai-visibility-baseline.md` 的 26×6 基线保持不变，后续可用 PR-11 的归因数据补充“AI 来源→询盘/订单”链路。

## 5. 结论与后续

- 结构层没有发现新的硬回归；6 个低分页面属于内容长度/标题问题，可排期扩写，不影响发布。
- 自动生成内容仍必须经人工审核后发布；本期未引入自动发布通道。
- 下一次基线更新应在真实 Stripe/运费数据补齐、PR-11 归因上线后重跑，避免把交易页计入内容评分。

## 6. 2026-12-31 更新：GEO 自动化已上线

- 上文“尚未自动化”已由 `workers/automation-worker/src/geo-visibility-*.ts`、`geo-audit.ts`、`geo-generator.ts` 取代；`npm run test:geo` 覆盖审计、生成、可见性核心与 R2 handler。
- 生产 `npm run geo:audit` 实测：26 targets / 228 checks 全部通过；每日 cron 写 `seo/scores/geo.json`。
- 可见性自动化当前仅启用 Gemini（免费 Token）；默认 8 prompts/周、6.5s 间隔、429/503 一次重试、6h 冷却，避免额度耗尽；首次真实运行需在 R2 放入真实 `geo/visibility/prompts.json` / `config.json`。
- AI 引荐闭环已由 `0014_ai_referral.sql`、`commerce/contact/admin` worker 与 `/keystatic/marketing/` 落地；爬虫访问、答案引用、引荐会话、订单仍分开计量。
- 人工基线 `docs/ai-visibility-baseline.md` 的 v1–v3 题包保持冻结，作为独立对照，不与自动抽样结果混算。
