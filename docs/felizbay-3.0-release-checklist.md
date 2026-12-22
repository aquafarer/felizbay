# Felizbay 3.0 — 发布与验收清单

> 日期：2026-12-21 · 当前 `main` 已完成 PR-01 至 PR-11，PR-12 回归工具已加入。
> 本清单是上线前的人工验收表；自动门禁见各命令。

## 1. 自动门禁

```bash
npm run check          # Astro/ESLint/Prettier/产品数据/证据/i18n
npm run build          # SSG + validate-dist + merchant feed + sitemap + audit-links
npm run audit:quality  # SEO 评分 + i18n parity（依赖 dist）
npm run smoke          # 现有 60 项生产 smoke（不删除旧断言）
npm run smoke:commerce # 新增 6 项 commerce/advisor/health smoke（部署对应 Worker 后）
```

已知基线：`check` 0 error；build 3,262 页、0 断链；SEO 平均 99.2/100；i18n UI key 缺失 0。

## 2. PR 状态

| PR            | 状态     | 关键产物                                                                       |
| ------------- | -------- | ------------------------------------------------------------------------------ |
| 01 审计       | 完成     | 4 份审计/架构/计划/缺口文档                                                    |
| 02 产品 SSOT  | 完成     | `product-commerce.json/.ts`、`validate-product-data`                           |
| 03 证据       | 完成     | `product-evidence.ts`、PDP 报告链接、字段级 verification                       |
| 04 数据库     | 完成     | 0006–0010 迁移，本地正/负约束验证                                              |
| 05 购物车     | 完成     | commerce-worker cart API，本地集成测试                                         |
| 06 结账支付   | 核心完成 | `/cart` `/checkout` `/order-confirmation`、Stripe session/webhook（mock 验签） |
| 07 库存配送   | 框架完成 | `/api/shipping/quote`、库存预留/提交/释放；等待包装重量与费率                  |
| 08 B2B CRM    | 框架完成 | 0012 迁移、RFQ/lead/activity/quotation、`/keystatic/crm/`                      |
| 09 AI Advisor | 完成     | 5 个结构化 API、advisor funnel 事件                                            |
| 10 SEO/GEO    | 完成     | SEO/i18n 审计脚本与基线                                                        |
| 11 归因       | 完成     | 第一方 analytics、order attribution、`/keystatic/marketing/`                   |
| 12 回归性能   | 工具完成 | `--commerce` smoke；性能沿用现有 lazy-load/图片尺寸                            |

## 3. 上线前必须补齐（阻塞）

1. **Stripe**：`STRIPE_SECRET_KEY`、`STRIPE_WEBHOOK_SECRET` 配置到 commerce-worker；跑一次 Sandbox 真单，确认 webhook `checkout.session.completed` 后订单为 paid、purchase 事件落库、库存提交。
2. **运费**：`SHIPPING_RATES_JSON` 注入已审核费率；补 3 个零售 SKU 的 `packedWeightKg`，否则结账按设计返回 409 要求人工报价。
3. **产品尺寸**：蓝/灰款外径/高度、容量/满载重量；SPA 包装重量与加热器/过滤型号兼容。
4. **`CHECKOUT_ENABLED`**：Sandbox 验收通过后再改为 `true`；3 个零售 SKU 还需通过 `isRetailPurchasable()`（price/dimensions/capacity/shipping 全验证），否则即使总开关打开也不会进入 Checkout Catalog/Merchant Feed。
5. **账号订单页**：已补 `/account/orders/`（EN-only + noindex，按登录邮箱匹配订单）；登录态合并购物车仍未实现。
6. **本地化交易页**：`/cart` `/checkout` `/order-confirmation` 为 EN-only + noindex；37 语言 PDP 的 Buy Now 指向根路径。若要求本地化交易体验，需扩展 `[lang]` 交易页与字典。

## 4. 发布步骤

1. 合并前：`npm run check` + `npm run build` + `npm run audit:quality`。
2. D1：`wrangler d1 migrations apply Felizbay-db --remote`（0006–0013），先备份/确认迁移清单。
3. 部署：`npm run deploy:pages` + 6 个 Worker（`deploy:workers`）；commerce-worker 配置 secrets。
4. 生产验收：`npm run smoke`（旧 60 项）+ `npm run smoke:commerce`（新 6 项）；Sandbox 下单/退款/重复 webhook。
5. 监控：D1 订单/支付事件、`analytics_event`、admin marketing/CRM 看板；确认无 5xx 峰值。

## 5. 回滚

- 代码：回滚 Pages/Workers 到上一版本；D1 迁移只新增表/列，不删除订单/支付/CRM 数据。
- 支付：关闭 `CHECKOUT_ENABLED` 可立即隐藏 Buy Now / Merchant Feed 商品，购物车与后台数据保留。
- 库存：释放未支付 reservation（worker 自动清理 + 手动 SQL）；已支付订单不自动回滚库存。

## 6. 已知限制（非阻塞）

- 外部 AI 平台引用/品牌提及监测仍为人工基线（26×6），未伪造自动化结果。
- GA4 ecommerce 未启用；第一方 D1 事件已可用。
- 公开询价表单的 37 语言 UI 尚未展示新增结构化字段；API 已接收。
- `prod-smoke --commerce` 需先部署新 Worker，否则会按设计失败；默认 `npm run smoke` 的 60 项不受影响。
