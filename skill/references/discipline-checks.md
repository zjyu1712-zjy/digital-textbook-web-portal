# 明确配置的学科检查

`course.disciplineChecks` 是 schema v2 的可选规则数组，v1 也能读取。不根据课程名、`disciplines`、表头或单位猜测规则。未配置或数组为空时报告 `not-configured`，不表示已通过全学科认证。规则只检查当前课程里的实际内容块；原始数据直接指向成品的表格和矩阵。会计核对另需按题设独立确认预期科目及金额，禁止从待查表倒填依据。

## 实际内容定位

每条规则有唯一非空 `id`、`kind`、`target`，可选非空 `description`。定位结构固定为：

```json
{"targetId":"lesson-1","area":"blocks","blockPath":[0]}
```

`targetId` 为实际小节或题目 ID。小节只接受 `area:"blocks"`；题目接受 `"prompt"` 或 `"answer.blocks"`。`blockPath` 使用零基整数索引，`[2,0]` 表示第 3 块 `details` 里的第 1 块。嵌套只沿 `details.blocks`，最长 32 层，不执行属性表达式、文件路径或脚本。数量规则须指向 `table`，矩阵规则须指向 `matrix`。不存在、重名或类型不匹配的目标均无效。所有行列索引从 0 开始。

## 借贷合计

```json
{
  "id":"journal-1", "kind":"journal_balance",
  "target":{"targetId":"example-1","area":"answer.blocks","blockPath":[1]},
  "accountColumn":0, "debitColumn":1, "creditColumn":2,
  "accounts":["原材料","银行存款"], "decimalPlaces":2
}
```

三列须显式指定且互不相同。可选 `accounts` 检查各行名称是否属于明确科目表；可选 `decimalPlaces` 为 0–100 的整数，限制有效小数位数，尾部多写的零不算超精度。借贷金额须为非负有限十进制数，合计严格相等。空行、缺科目或缺金额报错；另一侧没有发生额时须明确写 `"0"`，空白不自动补零。

通过只表明上述约束成立，不能证明业务处理或科目选择正确，不能据此把学生分录自动判对。

## 行列合计、百分比与频数

```json
{
  "id":"column-total", "kind":"table_sum",
  "target":{"targetId":"lesson-1","area":"blocks","blockPath":[0]},
  "axis":"column", "index":1, "indices":[0,1,2],
  "expected":{"targetId":"lesson-1","area":"blocks","blockPath":[0],"row":3,"column":1},
  "tolerance":"0"
}
```

`axis:"column"` 指定 `index` 列，用 `indices` 选择数据行；`axis:"row"` 指定 `index` 行，用 `indices` 选择数据列。省略 `indices` 表示该轴全部单元格；空数组、重复或越界索引无效。含合计行时应显式选择数据行，期望合计单元格不能同时纳入被加数。

- `table_sum`：必须给 `expected`，可为十进制字面量或以上实际单元格定位；可选 `tolerance` 默认 0。
- `percentage_total`：期望合计固定为 `100`，不接受 `expected`；可显式给非负 `tolerance`，如 `"0.01"`。单元格写 `"33.33"`，不写 `"33.33%"`。0–1 比例应使用 `table_sum` 和 `expected:"1"`，不能猜单位。
- `frequency_total`：`expected` 为明确样本量或实际样本量单元格；频数与样本量均须为非负整数，严格相等，不接受容差。

数量检查使用 Decimal，包含容差边界，不靠二进制浮点近似。建议高精度数值写成字符串，已在上游浮点转换中丢掉的位数不能恢复。接受普通十进制、科学计数法，不执行算式，不删除单位、百分号或千分位分隔符。拒绝缺测、布尔值、NaN、Infinity、无效数字和负容差；单个数字文本最多 4096 字符，十进制指数绝对值不超过 10000。出现缺测时不输出“部分合计已通过”。

## 矩阵形状

```json
{
  "id":"matrix-product", "kind":"matrix_shape", "operation":"multiply",
  "target":{"targetId":"lesson-2","area":"blocks","blockPath":[0]},
  "other":{"targetId":"lesson-2","area":"blocks","blockPath":[1]},
  "result":{"targetId":"lesson-2","area":"blocks","blockPath":[2]}
}
```

- `add`：必需 `other`，两个矩阵同形；可给 `result` 检查结果形状。
- `multiply`：必需 `other`，左列数等于右行数；可给 `result` 检查结果行列数。
- `transpose`：必需 `result`，结果行列数与原矩阵交换；不接受 `other`。
- `square`：只给 `target`，检查行列式所需的方阵条件；不接受 `other` 或 `result`。

空矩阵、参差行或缺测单元格无效。非空数学表达式可作矩阵元素；这里只检查形状，不计算元素、转置值、行列式或证明公式等价。公式语法仍由现有离线 KaTeX 检查，不引入 CAS。

## 2.6 指定数值复算

以下三种 `kind` 均引用已编入教材的真实单元格，用十进制数和分数进行复算。按原题要求选填 `decimalPlaces`（0 至 12，四舍五入），省略则按精确数值比较。不能处理的符号推导须另行核对。完整正反例见 [test_recompute.py](../tests/test_recompute.py)。

- `matrix_values` 的 `target` 和 `result` 定位矩阵，`operation` 可为 `add`、`multiply`（二者要给 `other`）、`transpose` 或 `determinant`（结果为一阶矩阵）。可用乘积复核代回结果。
- `statistic` 取表中 `column` 列、`indices` 各行。选 `mean`、`sample_variance` 或 `population_variance`，用 `expected` 定位另一实际单元格。核查样本、总体、缺失值与单位。
- `relation` 取同表 `row` 行的 `columns` 各列。余额 `balance` 依次选期初、增加、减少、期末。已确认简单两部门模型及 0 ≤ c < 1 时，`multiplier` 选 c 和乘数，`equilibrium` 选自主支出 A、c 与均衡收入 Y，核对 Y = A/(1−c)。原题假设不符时不要套用。

## 2.7 专项核查

沿用上述实际定位。仅选用原题确实涉及且可以从资料核准的规则。非结构化题面、文字公式和图片仍要逐项回看，不能为了启用规则擅改原题。

- `journal_entries` 检查一组已核准的分录。以下示例为偿还已入账欠款中的 650 元。按题设独立确定基准，逐笔核对科目、借贷方向与金额，允许行序变化。仅原表用空白表示未发生的一侧时设 `blankAsZero:true`，只接受空字符串。对期初、连续业务和期末余额另用 `balance` 或回看账户，检查借贷方向。借贷相等不能证明处理正确。

```json
{"id":"pay","kind":"journal_entries","target":{"targetId":"q-accounting","area":"answer.blocks","blockPath":[1]},
 "accountColumn":0,"debitColumn":1,"creditColumn":2,"blankAsZero":true,
 "entries":[{"account":"应付账款","side":"debit","amount":"650"},{"account":"银行存款","side":"credit","amount":"650"}]}
```

- `matrix_values` 使用独立的结果矩阵，以下操作均不舍入。`solve` 核对 target × result = other，`inverse` 代回检查单位矩阵，`row_equivalent` 对比行最简形（矩阵最多 24 行、24 列），`add_row` 核实第 `targetRow` 行加上第 `sourceRow` 行的 `factor` 倍。复算通过后仍要审查前提、参数分支、解集完备性和各步合法性。
- `statistic` 增加 `median`、`weighted_mean`（另给不同的 `weightColumn`）、`sample_sd`、`population_sd`。标准差无法精确表示时必须给出 `decimalPlaces`（0 至 12）。核对缺失值、分母、权重含义和结果解释。
- `relation` 以指定 `row` 行的 `columns` 顺序取值，末列为待核结果。`standard_score` 依次取观测值、均值、标准差、标准分。`margin_lower` 与 `margin_upper` 取估计值、标准误、正临界值、下限或上限。`unit_scale` 取原值、正换算系数、结果。`output_change` 取原投资、新投资、边际消费倾向、产出变化，`planned_spending` 取自主消费、边际消费倾向、投资、产出、计划支出。这两个经济模型仅用于已确认适用的简单两部门模型，另核实坐标、移动方向和假设。
- `argument_chain` 在真实表格中用 `row` 和四个不同的 `columns` 对应原理、适用条件、材料事实和论证结论。只检查四项非空及没有原样重复。仍要逐段解释事实如何支持结论，处理反例与条件限制。主观题不据此自动判分。

## 报告与构建

`report_discipline_checks(course)` 返回 `status`、配置/通过/失败/无效数量、逐规则 `checks` 和汇总 `errors`。每条结果含实际引用的 `targetIds`、计算观察值，以及 `ruleId`、`location:{targetId,area,blockPath,row?,column?}`、`actual`、`expected`、错误代码与错误范围。`validate_discipline_checks(course)` 返回供构建器阻断的错误字符串。

`validate` 报告与构建后的 `validation.disciplineChecks` 保留完整结果。`fail` 或 `invalid` 阻止完整构建；显式 `--allow-incomplete` 可保留未通过结果并将范围标为 incomplete，不会把规则改为通过。未配置维持 `not-configured`。

规则配置与全部显式引用先预检，不能让已发现的内容错误遮蔽另一个无效定位。若表格或矩阵本身的行列结构已损坏、页面无法显示，即使用 `--allow-incomplete` 也须先修复结构；不会交付会在渲染时崩溃的块。

章级 `disciplineChecks` 只列出实际引用目标位于本章的规则。算术不符、实际单元格缺测等问题阻断关联章节；跨章规则影响所有引用章节。未知规则、非法配置或错误定位无法可靠缩小范围，阻断全局可学习结论。规则与实际内容变化均进入验收绑定，不能复用旧浏览器/视觉结论。原有内容、审校、抽检、离线与视觉状态分别保留。

结果不修改题目答案、自动判分规则、学习记录或语义审校结论。即使明确配置的规则全部通过，资料融合是否准确、业务科目是否合适、统计口径和单位是否正确、数学推导是否成立，仍须按原资料人工审校。
