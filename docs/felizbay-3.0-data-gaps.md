# Felizbay 3.0 — 产品数据缺口清单

> 审计时点：2026-12-20（commit `f08df42`）。唯一事实来源：`src/data/products.ts`（6 条零售记录）、`src/content/products/*.mdx`（sku/price/specs）、`src/data/pool-catalog.ts`（48 工厂 SKU）、`src/data/product-page-content.ts`、`src/data/product-compliance.ts`。
> 规则：**缺失即缺失**，不得用相近工厂型号推断零售规格；不得把 FOB 价写入零售 Offer。

## 1. 产品清单与渠道

| productId                      | 零售 SKU               | 零售价                | 渠道                               | 关键规格状态                                               |
| ------------------------------ | ---------------------- | --------------------- | ---------------------------------- | ---------------------------------------------------------- |
| `round-blue-drop-stitch-pool`  | `FZ-POOL-RND-BLUE`     | $299 USD              | 可单件在线购买（Stripe，当前关闭） | 尺寸/容量/包装重量缺失                                     |
| `round-grey-drop-stitch-pool`  | `FZ-POOL-RND-GREY`     | $399 USD              | 可单件在线购买                     | 尺寸/容量/包装重量缺失；Cover 另购                         |
| `hot-tub-round`                | `FZ-SPA-RND`（RS2018） | $499 USD              | 可单件在线购买                     | Ø2 × 0.8 m、10 cm 墙、内置座椅、5 mm 底；包装/兼容清单缺失 |
| `rectangular-drop-stitch-pool` | —                      | $285.70 起（**FOB**） | 批发/项目                          | 15 工厂尺寸、墙厚 15/20/50 cm；无零售规格                  |
| `hot-tub-square-rect`          | —                      | $381.36 起（**FOB**） | 批发/项目                          | 7 工厂尺寸、墙厚；无零售规格                               |
| `drop-stitch-dog-pool`         | —                      | 未定价（B2B）         | 批发/项目                          | Ø3.0 × 0.5 m、10 cm 墙；无零售 SKU/价格                    |

说明：整改文档称“5 个零售产品”，仓库为 6 个；真正可在线购买的是前 3 个 SKU。

## 2. 逐字段缺口（commerce 视图）

字段定义见 `docs/felizbay-3.0-architecture.md` §2.1。

### 2.1 `round-blue-drop-stitch-pool`（P0）

| 字段                                           | 当前                       | 需要                                             |
| ---------------------------------------------- | -------------------------- | ------------------------------------------------ |
| `retailSku`                                    | MDX `sku` 有               | 迁入 `product-commerce.ts` 并校验唯一            |
| `retail.price/currency`                        | $299 USD                   | 保持；与 Checkout 目录单向同步                   |
| `dimensions.outer*`                            | **缺失**                   | 工厂确认外径/高度（精确到 cm）                   |
| `dimensions.inner*`                            | **缺失**                   | 工厂确认内径（用于容量与可用游泳面积）           |
| `capacity.recommendedFillHeight/Volume/Weight` | **缺失**                   | 依内径与标线水位计算，注明计算依据               |
| `shipping.packed*`                             | **缺失**                   | 包装箱尺寸/重量                                  |
| `inventory`                                    | **缺失**                   | 可售状态/数量（或明确 `available: true` 不跟踪） |
| `purchase.allowAddToCart`                      | 由 `CHECKOUT_ENABLED` 控制 | 数据驱动 + 全局开关                              |
| `includedAccessories`                          | 1000W 泵、修补包、收纳袋   | 结构化列出                                       |
| `compatibleEquipment`                          | FAQ 文本提及过滤泵         | 结构化兼容清单                                   |
| `verified`                                     | 未定义                     | 工厂确认前 `pending`，Finder 不自动匹配          |

### 2.2 `round-grey-drop-stitch-pool`（P0）

同蓝色款，另需：

- 与蓝色款的差异（颜色/材质/是否含 Cover）结构化；
- Cover 是否包含：当前文案为“可选配盖另购”，需 SKU/价格/兼容确认；
- 灰色 +$100 定价理由（业务口径，用于 FAQ/证据，不得自行编造）。

### 2.3 `hot-tub-round`（RS2018，P0/P1）

| 字段           | 当前                                        | 需要                          |
| -------------- | ------------------------------------------- | ----------------------------- |
| 固定规格       | Ø2 × 0.8 m、10 cm 墙、内置座椅、5 mm 保温底 | 保持；写入 `product-commerce` |
| 包装尺寸/重量  | **缺失**                                    | 工厂提供                      |
| 容量/满载重量  | **缺失**                                    | 按内径/水位计算并标注依据     |
| 加热器兼容清单 | 文本“external heater sold separately”       | 型号/功率/接口清单            |
| 过滤/按摩兼容  | 文本提及                                    | 型号级兼容矩阵                |
| 包装内容       | MDX `Included`                              | 结构化数组                    |
| 零售价         | $499 USD                                    | 保持（FOB 价格另列）          |

### 2.4 批发/项目产品（P1）

- `rectangular-drop-stitch-pool`：48 工厂 SKU 中的 15 个尺寸已有；需补齐每个 SKU 的包装尺寸/重量与 FOB（`pool-catalog` 已有部分）。
- `hot-tub-square-rect`：7 个尺寸同上；兼容清单（加热/过滤/按摩）需按型号确认。
- `drop-stitch-dog-pool`：固定 Ø3.0 × 0.5 m；需确认是否提供零售价/SKU，或明确仅 B2B；配件（泵/盖/修补包）与包装数据缺失。
- 全部工厂 SKU：`pool-catalog.ts` 与 MDX/Compare 的尺寸/墙厚/重量/FOB 需一致性校验脚本（PR-02）。

## 3. 必须由工厂/业务确认的输入

| #   | 输入                              | 影响                                     |
| --- | --------------------------------- | ---------------------------------------- |
| 1   | 蓝/灰款外径、内径、高度           | Finder 匹配、PDP 尺寸模块、Merchant Feed |
| 2   | 蓝/灰款包装尺寸与重量             | 运费计算、PDP 配送信息                   |
| 3   | 蓝/灰款建议水位/容量/满载重量     | 安全提示、地面承重、AI 计算              |
| 4   | RS2018 包装尺寸/重量/内容清单     | 运费、PDP、Merchant Feed                 |
| 5   | 加热器/过滤/按摩型号兼容矩阵      | AI 兼容 API、配件推荐                    |
| 6   | 灰色款 Cover 的 SKU/价格/是否包含 | 产品差异与 Offer 准确性                  |
| 7   | 狗池是否零售（SKU/价格）          | 渠道归类、Offer/Feed                     |
| 8   | 测试报告/认证编号与 SKU 对应关系  | 证据结构与合规声明                       |
| 9   | 目标市场支付/物流方案             | Checkout/Sandbox、运费规则               |

## 4. 验证与状态规则

- `product-commerce.json` 现按字段组记录 `verification`：`price / dimensions / capacity / shipping / compatibility`，并保留产品级 `verified` 汇总；字段组为 `pending` 时不得输出确定值。
- 公开证据登记在 `src/data/product-evidence.ts`：当前 7 份报告（4 份破坏性测试、3 份批次实验室报告）已与 `rect-square` / `SR341220` 关联；其余 3 个零售产品尚无公开报告，证据覆盖为 0。
- `verified: 'verified' | 'pending' | 'not_applicable'` 为必填；`pending` 时：不得把该字段标注为 confirmed，Finder 不自动匹配（现有 “Insufficient data” 状态保留），Offer/Feed 不输出未确认数值，AI 不据此推荐。
- 校验脚本（PR-02）规则：SKU 唯一、价格>0、币种合法、图片存在、零售价与 FOB 分离、单位/型号受保护、缺失字段不得从 `pool-catalog` 自动推断。
- 多语言：SKU、型号、尺寸单位、价格不参与翻译；现有翻译管线 `PRESERVE_PATTERNS` 需覆盖 `product-commerce` 输出。
