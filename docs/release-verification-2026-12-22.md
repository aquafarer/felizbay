# Release Verification — 2026-12-22

> 目标：把所有检查绑定到同一个 commit SHA，避免 GitHub 网页 / Raw / 生产环境版本不一致。
> 结论：代码层已确认；Cloudflare 生产部署 SHA 尚未在本地验证（无部署凭据）。

## 1. Git 版本

| 项目        | 值                                                                                |
| ----------- | --------------------------------------------------------------------------------- |
| Local HEAD  | `776bd35ceb9251b90c7295dc96d5c1b7858e3c3e`                                        |
| origin/main | 同上                                                                              |
| 同步状态    | `git rev-list --left-right --count origin/main...main` = `0 0`                    |
| 最近提交    | `776bd35 feat: generate SEO tasks from real GSC data and smoke deployed commerce` |

验证命令：

```bash
git fetch origin --prune
git rev-parse HEAD
git rev-parse origin/main
git show origin/main:src/data/product-commerce.ts | grep isRetailPurchasable
git show origin/main:.github/workflows/ci.yml | grep -E 'test:commerce|commerce-worker'
git show origin/main:.github/workflows/deploy.yml | grep -E 'SCHEMA|continue-on-error'
```

已确认：

- `origin/main` 的 `product-commerce.ts` 包含 `isRetailPurchasable()`，`checkoutProducts` 使用严格过滤。
- `ci.yml` 包含 `test:commerce`、`validate:commerce`、`validate:evidence`、`test:evidence` 与 commerce-worker dry-run。
- `deploy.yml` 的 D1 migration 不再使用 `continue-on-error`；迁移后有 8 表结构检查；Pages 部署已移到 Workers 部署之后。
- 仍保留的 `continue-on-error` 只用于 Vectorize 创建（内部已区分“已存在”与真实错误）和 CDN purge，不涉及 D1。

## 2. Cloudflare 生产状态

| 项目                      | 状态                                           |
| ------------------------- | ---------------------------------------------- |
| Pages deployment SHA      | 未验证（本地无 Cloudflare 账号凭据）           |
| commerce-worker version   | 未验证                                         |
| automation-worker version | 未验证                                         |
| D1 migration version      | 代码为 0000–0013；远程是否已应用到 0013 未验证 |
| Production build time     | 未验证                                         |

> 在上线验收时，请从 Cloudflare Dashboard / `wrangler deployments list` 记录上述 SHA/version，并确认它等于 `3b3c3e7` 或之后的发布提交。**GitHub main SHA 不等于 Pages 已部署 SHA。**

## 3. 自动门禁（本地，2026-12-22）

- `npm run check`：0 errors；包含 `validate:commerce`、`test:commerce`、`validate:evidence`、`test:evidence`。
- `npm run build`：PASS；3,262 页、0 broken links/assets/hreflang/JSON-LD。
- `test:commerce`：严格购买门禁、catalog parity、运费规则、超重/过期费率。
- `test:evidence`：model/batch/series/material 严格范围。
- 两个 workflow YAML 通过 `js-yaml` 解析。
- commerce-worker / admin-worker / automation-worker dry-run 通过。

## 4. 当前销售状态

- 3 个零售 SKU：`retail.enabled=false`，`checkoutProducts=0`，Merchant Feed 为空。
- PDP/列表不再显示 “Available to order”；JSON-LD retail offer 为 `OutOfStock`。
- `CHECKOUT_ENABLED=false` 仍为总开关。

## 5. 发布顺序（代码已实现）

```
checkout → install → check → build → worker dry-run
→ backup D1（人工/待补）→ D1 migrations → schema check
→ deploy Workers → deploy Pages → production smoke
```

当前 `deploy.yml` 已按此顺序执行 migration → secrets/Vectorize → Workers → Pages；D1 备份仍建议在手动发布时先执行，CI 未自动导出生产库。

## 6. 仍未完成（外部/数据）

- Stripe Sandbox 真单、退款、重复 webhook 的端到端验收。
- 3 个零售 SKU 包装重量/尺寸、蓝/灰款精确尺寸、SPA 容量与加热器兼容。
- 生产 D1 备份策略与 Cloudflare 部署 SHA 记录。
- 交易页本地化（当前 EN-only + noindex）。
- 自动化接口已要求 `AUTOMATION_API_TOKEN`；部署时需配置该 secret，否则手动接口返回 503。
