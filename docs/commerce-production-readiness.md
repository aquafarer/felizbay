# Commerce Production Readiness

> 目标：在打开 `CHECKOUT_ENABLED` 前逐项验收。每一项必须有验证记录、负责人和证据链接；未通过的项目保持阻塞。
> 相关文档：`docs/felizbay-3.0-release-checklist.md`、`docs/felizbay-3.0-data-gaps.md`。

## Gate 0 — Code / data

| 项目                                   | 状态       | 验证方式                                 |
| -------------------------------------- | ---------- | ---------------------------------------- |
| Cart API（匿名、限流、价格重算）       | Code ready | `npm run check`；本地 cart smoke         |
| Strict purchasable gate                | Code ready | `npm run test:commerce`；当前 0 SKU 通过 |
| Checkout session + order               | Code ready | 本地 fake-key 502 订单落库；Sandbox 待验 |
| Stripe webhook 验签/幂等               | Code ready | 本地 HMAC + replay test                  |
| Shipping quote（quoteRequired）        | Code ready | 本地 quote test                          |
| Inventory reserve/commit/release       | Code ready | schema constraints + webhook test        |
| CRM/RFQ、analytics、account orders     | Code ready | Worker dry-run + local DB checks         |
| Product commerce/evidence strict scope | Code ready | `npm run test:evidence`                  |

## Gate 1 — External configuration

| 项目           | 必须完成                                       | 状态                                                       |
| -------------- | ---------------------------------------------- | ---------------------------------------------------------- |
| Stripe         | 正式/Sandbox account、API key、webhook secret  | ⏳ 未配置                                                  |
| Orders         | Sandbox 真单、paid 状态、退款测试              | ⏳ 未验证                                                  |
| Shipping       | 美国/EU/UK 目标市场费率，`SHIPPING_RATES_JSON` | ⏳ 缺费率                                                  |
| Packaging      | 3 个零售 SKU 包装尺寸/重量                     | ⏳ 缺数据                                                  |
| Inventory      | 实际库存或明确的按单生产规则                   | ⏳ 缺规则                                                  |
| Tax            | 目标市场税费计算与展示                         | ⏳ 未实现                                                  |
| Returns        | 退货地址/费用/退款流程                         | ⏳ 文案有，流程未联调                                      |
| Email          | 订单确认、支付失败、发货通知                   | 订单确认 code ready (Resend key needed)；失败/发货 pending |
| Security       | webhook、重复支付、订单权限                    | Code ready；待渗透/复核                                    |
| Mobile         | 实际手机支付流程                               | ⏳ 未验证                                                  |
| Market rollout | 先美国少量 SKU，再逐国开放                     | ⏳ 策略待定                                                |

## Gate 2 — Go / no-go

只有以下全部为真才可将 `src/data/site/checkout.ts` 的 `CHECKOUT_ENABLED` 改为 `true`：

1. Sandbox 真单完成，webhook 后订单 paid、purchase 事件落库、库存提交。
2. 目标国家运费可计算；无报价时结账保持 409。
3. 3 个零售 SKU 包装重量/尺寸已录入 `product-commerce.json`。
4. 退款/取消流程有书面规则并可执行。
5. 订单确认/失败/发货邮件可发送。
6. `npm run check`、`npm run build`、`npm run smoke:commerce` 全绿。
7. `docs/felizbay-3.0-release-checklist.md` 的阻塞项全部关闭。

## Rollback

- 关闭 `CHECKOUT_ENABLED` 立即隐藏 Buy Now / Merchant Feed 商品；购物车与订单数据保留。
- 回滚 Pages/Workers 到上一版本；D1 迁移只新增表/列。
- 未支付 reservation 由 worker 清理；已支付订单按退款流程处理。

## 当前已知阻塞（2026-12-21）

- Stripe secrets 未配置。
- 3 个零售 SKU 的 `packedWeightKg` / packed dimensions 缺失。
- 蓝/灰款精确外径/高度、容量/满载重量缺失。
- SPA 加热器/过滤型号兼容清单缺失。
- 账户登录态合并购物车未实现（订单历史已实现）。
