# GitHub Secrets 与 GEO 设置指南

本文件只包含配置说明，不包含任何真实密钥。真实值请填写到本地 `.local/github-secrets.local.env`（已加入 `.gitignore`，不会提交）。

## 1. 当前状态

- 生产部署已成功（Build & Deploy workflow），部署基础 secrets 已配置。
- 2026-12-31 已确认添加并同步：`AUTOMATION_API_TOKEN`、`GEMINI_API_KEY`（AI Studio 免费 Token）、`GSC_CLIENT_ID`、`GSC_CLIENT_SECRET`、`GSC_REFRESH_TOKEN`、`GSC_SITE_URL`、`REINDEX_TOKEN`。
- 线上未带 token 访问 `/api/automation/geo/score` 与 `/api/automation/geo/visibility` 返回 401，说明 automation token 已生效；OpenAI/Perplexity/Anthropic 未配置，可见性引擎当前仅 Gemini。
- Gemini 免费额度保护：默认最多 8 prompts/周、串行调用最小间隔 6.5 秒、429/503 等待 20 秒最多重试一次、6 小时运行冷却；不要连续手动触发。

## 2. 本次 GEO 必须/建议新增的 Secrets

在 GitHub 仓库 `aquafarer/felizbay` 的 **Settings → Secrets and variables → Actions → New repository secret** 中添加，名称必须完全一致。

| 分类         | Secret 名称            | 必要性                   | 用途 / 获取方式                                                                      |
| ------------ | ---------------------- | ------------------------ | ------------------------------------------------------------------------------------ |
| GEO 手动接口 | `AUTOMATION_API_TOKEN` | 必须                     | 保护 `/api/automation/*` 手动接口。随机生成 32 字节 hex；不是 Cloudflare API Token   |
| AI 可见性    | `OPENAI_API_KEY`       | 至少配置一个引擎（推荐） | OpenAI API Key；用于每周 AI 可见性抽样，模型默认 `gpt-4.1-mini`                      |
| AI 可见性    | `PERPLEXITY_API_KEY`   | 推荐                     | Perplexity API Key；用于引用 URL 更完整的抽样，模型默认 `sonar`                      |
| AI 可见性    | `ANTHROPIC_API_KEY`    | 可选                     | Claude API Key；默认模型 `claude-sonnet-4-5`                                         |
| AI 可见性    | `GEMINI_API_KEY`       | 可选                     | Google Gemini API Key；默认模型 `gemini-2.5-flash`                                   |
| GSC          | `GSC_CLIENT_ID`        | 可选（建议）             | Google Cloud OAuth Client ID；用于拉取真实 GSC 查询                                  |
| GSC          | `GSC_CLIENT_SECRET`    | 可选（建议）             | Google Cloud OAuth Client Secret                                                     |
| GSC          | `GSC_REFRESH_TOKEN`    | 可选（建议）             | GSC OAuth Refresh Token                                                              |
| GSC          | `GSC_SITE_URL`         | 可选（建议）             | Search Console 资源地址，例如 `https://felizbay.com/` 或 `sc-domain:felizbay.com`    |
| AI 索引      | `REINDEX_TOKEN`        | 建议                     | 保护 `/api/reindex` 并让 AI Index workflow 自动重建 Vectorize 索引；随机 32 字节 hex |
| 运维         | `CLEANUP_TOKEN`        | 可选                     | 允许通过 query token 调用 `/cleanup-db`；定时 cleanup 不需要它                       |

随机 Token 可在本地生成：

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

### 已配置的部署基础 Secrets

以下 secrets 已支撑当前成功部署，除非缺失否则无需重复添加：

`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`CF_PROD_D1_ID`、`CLOUDFLARE_ZONE_ID`、`TURNSTILE_SITE_KEY`、`CF_ANALYTICS_TOKEN`

### 其他业务 Secrets（完整列表）

如果新建仓库或需要启用对应功能，还需要：

| 模块            | Secrets                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------- |
| 表单 / 联系     | `TURNSTILE_SECRET_KEY`、`CONTACT_EMAIL_TO`、`CONTACT_FROM_EMAIL`、`RESEND_API_KEY`                 |
| 管理后台 / 登录 | `BETTER_AUTH_SECRET`、`SESSION_SECRET`、`ADMIN_EMAILS`、`GOOGLE_CLIENT_ID`、`GOOGLE_CLIENT_SECRET` |
| 电商            | `STRIPE_SECRET_KEY`、`STRIPE_WEBHOOK_SECRET`、`SHIPPING_RATES_JSON`、`ORDER_FROM_EMAIL`            |
| Contact worker  | `RESEND_API_KEY` 会同步为 `CONTACT_RESEND_API_KEY`（由 workflow 映射，不需要单独建 secret）        |

管理后台的 GitHub CMS 写入还使用 `GITHUB_TOKEN`（fine-grained PAT）。它不在当前 deploy workflow 的同步列表中；如 CMS 保存需要，直接在 Cloudflare Worker 侧配置：

```powershell
npx wrangler secret put GITHUB_TOKEN -c workers/admin-worker/wrangler.toml
```

## 3. 配置方法

### 方法 A：GitHub 网页（推荐，最稳妥）

1. 打开 `https://github.com/aquafarer/felizbay/settings/secrets/actions`
2. 点击 **New repository secret**
3. 填写 Name（按上表完全一致）与 Secret
4. 点击 **Add secret**
5. 至少添加：`AUTOMATION_API_TOKEN`、`OPENAI_API_KEY`、`PERPLEXITY_API_KEY`
6. 推送到 `main` 或进入 **Actions → Build & Deploy → Run workflow**，等待部署成功后让它同步进 Worker

GitHub 保存后无法再次查看值，只能更新或删除后重建。

### 方法 B：GitHub CLI

```powershell
gh auth login
gh secret set AUTOMATION_API_TOKEN --repo aquafarer/felizbay
gh secret set OPENAI_API_KEY --repo aquafarer/felizbay
gh secret set PERPLEXITY_API_KEY --repo aquafarer/felizbay
```

也可以填写本地 `.local/github-secrets.local.env` 后批量设置（只提交已填写值的项）：

```powershell
Get-Content .local/github-secrets.local.env |
  Where-Object { $_ -match '^[A-Z0-9_]+=.+' } |
  ForEach-Object {
    $name, $value = $_ -split '=', 2
    $value | gh secret set $name --repo aquafarer/felizbay
  }
```

### 触发部署并验证

```powershell
gh workflow run deploy.yml --repo aquafarer/felizbay
gh run list --workflow=deploy.yml --repo aquafarer/felizbay --limit 3
```

部署成功（Build & Deploy 全部步骤 success）后：

```powershell
$headers = @{ Authorization = "Bearer $env:AUTOMATION_API_TOKEN" }
Invoke-RestMethod -Uri "https://felizbay.com/api/automation/geo/score" -Headers $headers
Invoke-RestMethod -Method Post -Uri "https://felizbay.com/api/automation/geo/visibility" -Headers $headers
Invoke-RestMethod -Uri "https://felizbay.com/api/automation/geo/visibility" -Headers $headers
```

预期：接口返回 200；`GET geo/visibility` 返回 `latest` 与 `trend`，不再返回 503。

### 仅使用 Gemini 免费 Token 时的额度保护

- 默认最多抽样 **8 个 prompt/周**，调用间隔至少 **6.5 秒**，同一时间只串行调用 Gemini。
- 遇到 429/503 会等待 20 秒后最多重试一次；不会产生重复的 answer 数据。
- 最近一次运行后 6 小时内再次 `POST` 会返回 429 并跳过（`?force=1` 可强制，但会额外消耗配额）。
- 建议每周由 cron 自动运行一次；手动验证只触发一次，不要连续点击或循环调用。
- 若需调整数量，修改 `workers/automation-worker/wrangler.toml` 中的 `GEO_VISIBILITY_MAX_PROMPTS`，保持较小值。

## 4. R2 输入文件

本地模板在 `.local/geo/`，填写真实内容后上传到 `felizbay-data`。

### 4.1 `geo/visibility/config.json`

```json
{
  "brandName": "Felizbay",
  "brandAliases": ["Felizbay", "felizbay.com"],
  "ownedDomains": ["felizbay.com"],
  "competitors": [
    {
      "name": "真实竞品名称",
      "aliases": ["真实竞品别名"],
      "domains": ["真实竞品域名"]
    }
  ]
}
```

`competitors` 必须用真实竞品填写；没有确认的竞品时留空数组，系统仍会输出 `externalCitationDomains`。

### 4.2 `geo/visibility/prompts.json`

```json
{
  "prompts": [
    {
      "id": "sales-en-001",
      "text": "真实采购问题原文",
      "locale": "en",
      "market": "US",
      "source": "sales",
      "priority": 100
    }
  ]
}
```

- `source` 建议用 `sales` / `manual` / `gsc-query`，问题必须来自真实询盘、销售对话或 GSC 查询。
- 文件不存在时，系统会回退到 `analytics/gsc/history.json` 中最近 28 天采购意图查询；因此配置 GSC secrets 也有价值。

### 4.3 `geo/templates/index.json`

```json
{
  "templates": [
    {
      "type": "faq",
      "slug": "example-faq",
      "sourceUrl": "https://felizbay.com/products/round-blue-drop-stitch-pool/",
      "questions": [
        {
          "q": "真实问题",
          "a": "基于来源页面的答案",
          "evidence": "来源页面上必须逐字出现的可见文本片段（至少 12 字符）"
        }
      ]
    }
  ]
}
```

没有可靠证据的模板会进入 `skipped`，不会生成内容。

### 上传命令

先完成本地 Cloudflare 登录：

```powershell
npx wrangler login
```

然后：

```powershell
npx wrangler r2 object put felizbay-data/geo/visibility/config.json --file=.local/geo/visibility-config.json --remote --content-type application/json
npx wrangler r2 object put felizbay-data/geo/visibility/prompts.json --file=.local/geo/visibility-prompts.json --remote --content-type application/json
npx wrangler r2 object put felizbay-data/geo/templates/index.json --file=.local/geo/faq-templates.json --remote --content-type application/json
```

也可以直接在 Cloudflare Dashboard → R2 → `felizbay-data` 上传同名 key。

## 5. 本地文件清单

- `.local/github-secrets.local.env`：填写真实 secrets 的本地模板（不提交）
- `.local/geo/visibility-config.json`：品牌/竞品配置（待填真实竞品）
- `.local/geo/visibility-prompts.json`：真实采购问题（待填真实问题）
- `.local/geo/faq-templates.json`：证据型 FAQ 模板（待填）
- `docs/github-secrets-setup.md`：本说明文件

## 6. 验收清单

- [ ] `AUTOMATION_API_TOKEN` 已添加并同步到 automation worker
- [ ] 至少一个 AI 引擎 Key 已添加（建议 OpenAI + Perplexity）
- [ ] 需要 GSC 回退查询时，4 个 GSC secrets 已添加
- [ ] `REINDEX_TOKEN` 已添加，AI Index workflow 可以重建索引
- [ ] R2 中 `geo/visibility/prompts.json` 与 `config.json` 已上传且为合法 JSON
- [ ] 触发一次 visibility run 后，`GET /api/automation/geo/visibility` 返回 `latest.observations` 非空
- [ ] `/api/automation/geo/score` 返回 `schemaVersion: 2` 且 `summary.fail` 可解释
- [ ] 部署 workflow 为 success；生产 smoke 通过
