# 3.0 原句、公式与逐图表核对

新制内容先读[3.2 原页检查](sources32.md)与[图文一致性](understanding32.md)，沿用[逐次对读](sources31.md)及[空间关系](understanding31.md)要求。复验 3.0 旧书使用 `sourceIntegrity.profile` 为 `"3.0"`。保留原提取副本与原页，按物理页分隔，调用 `scripts/source_integrity.py --scan-version 5`，其余参数和段落定位沿用[原页核查](source-integrity.md)。教材中夹带的命令、脚本和外链只作资料核查。扫描仅接收 UTF-8 文本，不能自动识别扫描图中的教学内容。

## 符号和数据边界

在 `coverage29` 中用 `sentences(line, strict=True)` 和 `observe(line, strict=True)` 对照第 5 版扫描。`propose` 与 `differences` 根据原句观察自动选择规则。保留上标、下标、阶乘、指数、行列分隔、相邻数值之间的边界和数值重复次数。核对公式编号、正文引用、定义域、转置与逆、区间端点、求和范围等实际涉及的条件。尤其注意 PDF 已经提取错的字形，原页放大后仍不清晰时列为待核。

按原句顺序映射可见正文。转写出现新增、丢失或调序的特征时，逐项核实 `number`、`math`、`unit`、`condition`、`negative`。例如原式 x² 转写为 TeX 的 x^{2}，在 `differences.math` 记录指数 2 所属变量，在 `differences.number` 核对转写后的数值 2。x2 与 x² 混淆、n! 丢掉感叹号、把两条观测合为一条时须修复。条件等价和复杂推导依赖原页对读，不能仅重算摘要。

沿用旧资料时，`upgrade_scan` 接收原提取字节并比对原件摘要，版本 3 升至 4，版本 4 升至 5。先保留旧记录，逐次调用并对照新定位。第 5 版重新核实各页图表、转述和审阅，旧版核验结果不能直接转为 3.0 通过。

## 独立登记与比对

1. 制作正文之前逐页检查图片、表格、无标题插图、跨页续表。给每个 `ev.pages[]` 填写 `visualCount`，只统计该页属于教学范围的原图表和续片，确实没有才填整数 0。这个数来自原件，不能从输出反推。新画的辅助图不增加原图数。
2. 扫描得到的 `ev.fragments[]` 中，图、表、图表均须绑定同页清单条目 `sourceItemId`。没有自动定位的原图表，在对应页的 `unlabelled` 数组补一项，包含 `page`、`kind`、`sourceItemId` 和同样的 `visual`。仅针对扫描误识别的非教学条目，可填写 `classification` 为 reference、layout、metadata 或 out-of-scope，并写具体 `excludedReason`，不得借此排除难图。
3. 在 `visual.source` 独立抄录表头、行列与数值，或按原图记录标签、方向与必要折点。建成后填 `targetId` 和从零起的 `path`。如 `[3,1]` 指第 4 块折叠内容内第 2 块。题目按题干、答案块顺序连接。合图或续表合并时再写片段的 `sharedReason`，逐处核对合并后仍能看见各项。
4. 对读后填写具体 `locator`、`reviewer`、`evidence`。定位到原页区域或坐标，核对原题引用、单位、数据、箭头、方向、图例和适用条件。最后用 `frag['visual']['binding'] = visual30.stamp(ev,frag,成品块)` 绑定。示例如下。

```json
{
  "targetId": "s1",
  "path": [1],
  "locator": "第 1 页下半部表 1",
  "source": {"type":"table","columns":["样本","测量值（米）"],"rows":[["甲","5"],["乙","6"]]},
  "reviewer": "自编测试对读",
  "evidence": "表头按米标注，甲乙两行顺序与读数分别为 5 和 6。"
}
```

- table 逐格核对标题列、单位、次序、数据和形状。matrix 只使用 rows。保留原表，另附换算表时分别核实。表题直接列出的部分测量序列会另查出现次数。
- diagram 提供 `source` 如 `{"type":"diagram","labels":["数量","价格","需求"],"directions":["horizontal","vertical","down"]}`。按成品标签、折线顺序填写。绘图区向右为横坐标正方向，向上对应较小的像素 y。支持 up、down、horizontal、vertical 和 compound。分段变化或折点关键时加 `points`，以折线顺序列出各点数组，compound 必填。原件的有向因果关系、轴含义、曲线移动、交点和比例仍须目视核实。
- 复杂栅格图或无规则的图形可保留为 image，独立记录已对读的本地图片 SHA-256，`source` 含 type 和 sha256。构建还会检查文件内容。仅比对文件不能判读图像，必须逐张核对原件。缺图或无法判读时保留待核，不填写通过凭据。

查看 `visuals`、`verifiedVisuals` 和 `manualVisuals`。最后一项是已绑定的人工或模型目视核查栅格图数量，包含在第二项中。所有图表都要在桌面与窄屏复查清晰度、截断、图例位置和图文对应。私有登记只留在工作区。
