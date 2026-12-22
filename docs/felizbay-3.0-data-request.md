# Felizbay 3.0 — 需要业务/工厂提供的数据

> 目标：把当前“代码已就绪、等待真实数据”的阻塞项变成可录入的数据。
> 请不要把 Stripe/GSC 密钥直接发到聊天；密钥只通过 `wrangler secret put` 或 GitHub Actions Secrets 配置。

## P0-A 零售 SKU 规格（3 个 SKU）

请按行填写；没有的字段写 `unknown`，不要用相近型号推算。

| 字段                                                  | Blue `FZ-POOL-RND-BLUE` | Grey `FZ-POOL-RND-GREY` | SPA `FZ-SPA-RND` (RS2018) |
| ----------------------------------------------------- | ----------------------- | ----------------------- | ------------------------- |
| factoryModelId                                        |                         |                         | `RS2018`                  |
| 外径 outerDiameterM / 长宽 outerLengthM × outerWidthM |                         |                         | Ø2 m                      |
| 内径 innerDiameterM / 内长宽                          |                         |                         |                           |
| 高度 heightM                                          |                         |                         | 0.8 m                     |
| 墙厚 wallThicknessCm                                  |                         |                         | 10 cm                     |
| 建议注水高度 recommendedFillHeightM                   |                         |                         |                           |
| 注水量 waterVolumeL                                   |                         |                         |                           |
| 满载重量 filledWeightKg                               |                         |                         |                           |
| 包装长 packedLengthCm                                 |                         |                         |                           |
| 包装宽 packedWidthCm                                  |                         |                         |                           |
| 包装高 packedHeightCm                                 |                         |                         |                           |
| 包装重量 packedWeightKg                               |                         |                         |                           |
| 每箱数量 cartonQuantity                               |                         |                         |                           |
| HS Code                                               |                         |                         |                           |
| 原产国 countryOfOrigin                                |                         |                         |                           |
| 含配件 includedAccessories                            |                         |                         |                           |
| 兼容设备及具体型号 compatibleEquipment                |                         |                         |                           |
| Cover SKU / 价格（Grey）                              | N/A                     |                         | N/A                       |
| 库存数量或按单生产规则                                |                         |                         |                           |

验收标准：三个 SKU 全部字段可录入 `src/data/product-commerce.json` 且 `npm run validate:commerce`/`test:commerce` 通过；之后才把 `retail.enabled` 改为 `true`。

## P0-B 运费费率（按目标市场）

请为每个区域提供**已与物流商确认**的数据；不要提供全球统一估算价。

| 区域         | 国家代码         | 物流商/服务 | 基础运费 USD | 每 kg 附加 USD | 预计天数 min–max | 最大可发重量 kg | 偏远地区规则 | 报价有效期 |
| ------------ | ---------------- | ----------- | ------------ | -------------- | ---------------- | --------------- | ------------ | ---------- |
| 美国         | US               |             |              |                |                  |                 |              |            |
| 加拿大       | CA               |             |              |                |                  |                 |              |            |
| 英国         | GB               |             |              |                |                  |                 |              |            |
| 欧盟主要国家 | DE/FR/NL/IT/ES/… |             |              |                |                  |                 |              |            |
| 澳大利亚     | AU               |             |              |                |                  |                 |              |            |
| 其他         | *（可选）        |             |              |                |                  |                 |              |            |

格式示例（数值仅为结构示例，**不要直接使用**）：

```json
[
  {
    "id": "us-standard",
    "countries": ["US"],
    "baseCents": null,
    "perKgCents": null,
    "minDays": null,
    "maxDays": null,
    "maxWeightKg": null,
    "validUntil": "YYYY-MM-DD"
  }
]
```

该 JSON 将写入 `SHIPPING_RATES_JSON` secret；`null`/缺失值会使报价返回 `quoteRequired`，不会生成假运费。

## P0-C Stripe / 税务 / 售后

请确认业务事实，不需要把密钥发到聊天：

- [ ] Stripe 账户国家/币种（USD？）
- [ ] 先开放的市场（建议先 US，再 EU/UK/AU）
- [ ] 目标市场税费规则（含税/不含税、VAT/GST/销售税）
- [ ] 退货地址、退货运费承担方、退款时限
- [ ] 订单确认/支付失败/发货通知的发件邮箱（Resend 验证）
- [ ] 是否允许缺货预售/按单生产
- [ ] 客服邮箱/响应时限

Stripe 配置由你自行执行：

```bash
npx wrangler secret put STRIPE_SECRET_KEY -c workers/commerce-worker/wrangler.toml
npx wrangler secret put STRIPE_WEBHOOK_SECRET -c workers/commerce-worker/wrangler.toml
```

Webhook URL：`https://felizbay.com/api/webhooks/payment`，订阅 `checkout.session.completed`、`checkout.session.expired`、`payment_intent.succeeded`、`charge.refunded`（如启用退款）。

## P1 证书与测试证据

现有公开报告只覆盖 `SR341220` 型号测试与 `PO FL-RS50301T15` 批次；不能自动代表其他型号/批次。请提供：

| 证书/报告              | 证书编号 | 发证机构 | 证书主体 | 覆盖产品/型号 | 有效期 | 公开文件 URL |
| ---------------------- | -------- | -------- | -------- | ------------- | ------ | ------------ |
| CE / EN 16582-1        |          |          |          |               |        |              |
| ISO 9001:2015          |          |          |          |               |        |              |
| BSCI                   |          |          |          |               |        |              |
| REACH / RoHS / Prop 65 |          |          |          |               |        |              |

若某项只能“申请提供”，请标注 `on_request`；不要把它显示为已验证的公开证书。

## P1 兼容性（SPA 优先）

请提供具体型号，而不是“支持加热器”：

| 设备类型     | 品牌/型号 | 功率/接口 | 是否验证     | 备注 |
| ------------ | --------- | --------- | ------------ | ---- |
| 外置加热器   |           |           |              |      |
| 沙滤泵       |           |           | 38 mm 端口？ |      |
| 消毒系统     |           |           |              |      |
| 气泡按摩系统 |           |           |              |      |
| Cover        |           |           |              |      |

## P1 GSC（可选，用于真实 SEO 数据）

由你配置 secrets，不要发聊天：

`GSC_CLIENT_ID`、`GSC_CLIENT_SECRET`、`GSC_REFRESH_TOKEN`、`GSC_SITE_URL`、`AUTOMATION_API_TOKEN`

Scopes：`https://www.googleapis.com/auth/webmasters.readonly`。`GSC_SITE_URL` 必须是 `sc-domain:felizbay.com` 或 `https://felizbay.com/` 的精确匹配。

## 交付方式

1. 直接在本文件对应表格填写，或提供 CSV/Excel/JSON。
2. 工厂图纸、包装照片、证书 PDF 放入 `D:\Github\泳池优化方案\` 下任意子目录并告知路径。
3. 收到 P0-A/P0-B 后，我会更新 `product-commerce.json`、`product-shipping` 并跑 `npm run test:commerce`/`build`；数据未齐前 `CHECKOUT_ENABLED` 保持 `false`。
