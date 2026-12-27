# 3.3 逐段、跨页与小问复核

沿用 [逐句对读](sources31.md) 和 [范围及逐问证据](sources32.md)。新制教材将 `sourceIntegrity.required` 设为 `true`、`profile` 设为 `"3.3"`。对照物理页保存分页文本，页间使用换页符。原始纯文本无须另传 `--original`。

```sh
python3 scripts/source_integrity.py --source-id book --text /work/pages.txt --original /work/book.pdf --first 1 --count 6 --scan-version 8 --out /work/scan-v8.json
```

命令行默认第 8 版。库调用显式传 `source_integrity.scan_pages(source_id,raw,original,version=8)`。第 7 版清单可在原文及范围未变时用 `source_integrity.upgrade_scan(ev,raw,content,original=original)` 另存迁移候选。它会比对旧扫描，重新生成段落绑定建议。重核排除、版面、图表、重复分组、跨页和逐问证据，保留旧清单及原有学习记录 ID。旧版成品仍按原契约复验。

## 先核定删留

- 所有排除段及候选题、片段须另写 `exclusionReview`，包含至少十个实字，具体说明对照原页的判断，区别于 `excludedReason`。实质教学内容务必还原和映射。没有公式或数字的短句也可能是定义、条件或结论。第 8 版将此类低信号段落列为 `short-text` 风险。
- 页眉页脚按页首尾非空段 `edge` 及同侧跨页重复 `edgeRepeat` 核对。仅出现一次且非独立页码 `pageNumber` 时，另写 `edgeReview` 说明原页版面位置与正文边界，至少十个实字，不能重复排除理由。分类不符时先核对提取顺序。最后计算 `row['exclusionDigest']=source_integrity.exclusion_fingerprint(ev,row)`。登记仅能证明哪些记录对应当前输入，无法替代阅读。
- 将 `excludedParagraphs`、`excludedSentences`、`highRiskExclusions` 与原件逐页反查。不得仅凭已映射条目的覆盖率声称无遗漏。

## 追到下一页的实际设问

例如上页“应客户要求，企业已售出 200 件”，下页第一行给单价、第二行才求销售收入。把题设、单价、设问都归入同一 `sourceItemId` 和题目 `targetId`。对照每条 `boundaries` 的 `from`、`to`、`followups`，逐页检查材料与任务，填写候选 `checkedReason`。页、行、列从 1 起。确为独立段落时，在边界写 `separate: true` 和具体 `review`。明确标注续题不能拆开。噪声、错栏和表头先由原页确定阅读顺序，再重扫提取副本。

## 独立作答与解析

1. 对照 `candidates[].leaves` 的 `group`、`path`、`styles`、页行列。甲乙组各有（1）(a)(b) 时要保留四问。如果父题本身另有任务，`parentTask` 标出需独立作答的父问。父级纯题设或共同指令由子问继承。按印刷顺序对齐 `parts[].id`、`expectedParts` 及复杂候选的 `leafIds`，记录 `checkedReason`，核对 `sourceLeaves`、`mappedLeaves`。手工登记未编号任务，勿把公式括号或引用上一问当作新问。
2. 分别核对原页 `requirements` 与成品 `source_integrity.part_obligations(q,part,position)`，序号从 1 起。每条要求都在本问 `partSolutions` 中定位到实际步骤。共同指令逐问落实，个别豁免只影响指明的小问。要求计算过程时，给出列式或可核对的运算，单独结果不足。结论、解释、依据分别核实后再更新 `part_fingerprint`。
3. “两问均写出计算过程，结果分别保留两位和三位小数”需要两份计算证据和分别满足 `decimalPlaces` 的最终值，保留末尾零。`precision` 仅引用本问相应结果。有效数字按原题另行复核，勿当作小数位。数量冲突或 `instructionRisk` 时，回到原页核实范围。确为提取错误，修正副本后重扫。无法确定时保留待核，不能改扫描结果放行。
4. 自动规则只识别部分常见题型、断行和中文指令。逐问复读原件、对照图表与共用材料、复算答案，核对解释是否回答实际问题。先跑 `python3 -B -m unittest discover -s tests -p 'test_sources33.py'`，再执行完整回归。
