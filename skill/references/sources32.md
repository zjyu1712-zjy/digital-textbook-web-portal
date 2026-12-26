# 3.2 原页排除、跨页归属及逐问核查

新制成品使用 `sourceIntegrity.profile` 为 `3.2`，同时设置 `required` 为 `true`。沿用[逐句对读](sources31.md)、[逐问证据](grade31.md)和[原页清单](source-integrity.md)。先从授权原件取得物理页文本，按范围逐页核对扫描质量及图表。不清晰处保留待核事项。原件、提取副本、定位和审阅记录留在本地工作区。

## 扫描与迁移

命令行默认第 7 版，显式指定的用法如下。文本各物理页用换页符分隔。若直接扫描纯文本原件，省略 `--original`。

```sh
python3 scripts/source_integrity.py --source-id book --text /work/pages.txt --original /work/book.pdf --first 1 --count 6 --scan-version 7 --out /work/scan-v7.json
```

Python 调用 `source_integrity.scan_pages(source_id,raw,original,version=7)`。默认库参数为保留旧接口未变。旧扫描 v6 可先用 `source_integrity.upgrade_scan(ev,raw,content,original=original)` 对照未变的原件生成迁移候选，另存新清单。迁移不继承排除复核、分组定位、版面及图表的审阅通过记录。重新核实每个位置和所有转述，逐处绑定。保留旧书、来源、题目及作答 ID，保留旧审阅原件，勿覆盖历史。

## 先查排除项

1. 逐页从原件对照清单，检查正文、注释、定理条件、例外、插图、题目和未编号段落。逐条确认首次被识别为标题、页眉页脚、排版、元数据或范围外的内容。即使两处字句完全相同也要保留各自位置与归属。
2. 第 7 版在 `paragraphs[].risks` 保存风险类别。包含数字、条件、否定、公式、题头、实质教学提示等的排除段、范围外排除段，以及排除的候选题和片段，都要单独复核。查实属于实质教学内容的，恢复条目、题设、小问和逐句绑定。确应排除的，在各自记录保留原 `excludedReason`，段落还须写 `classification`，另写 `exclusionReview` 指明原页可见依据及范围（至少十个实字，与原理由不同）。核实后计算 `row['exclusionDigest']=source_integrity.exclusion_fingerprint(ev,row)`。相邻段、题头或图注不能借用这条记录。原件、位置、分类、实质排除理由或复核依据变化需重核。元数据尾附的纯排版注记不改变复核范围。
3. 对照 `paragraphs`、`mappedParagraphs`、`excludedParagraphs`、`excludedSentences` 以及 `highRiskExclusions`、`reviewedExclusions`。高风险统计按段、片段、候选题分别计，不能与段数相加。核对 `candidates`、`excluded` 和 `mappedCandidates` 的差额。未归属、排除存疑、原件缺少页面时，不能用剩余条目的定位率宣称全书齐全。

## 跨页与重复编号

- `columnBreaks` 保存疑似栏间隔的行号、间隔首列及其后首列，均从 1 起。结合 `layoutWarnings` 回看双栏次序、共同材料、续表与表头。先在提取副本纠正串栏或断行，再重扫。确认无误再填 `layoutReview`。空白分隔也可能属于表格，脚本不擅自重排。
- 逐项复核 `boundaries`。即使题设以句号结束，也要确认下一页是否补充数据或设问。收入在上页而成本及问题在下页时，将两页段落都绑定到同一题和同一来源条目，补全 `checkedReason`。排版噪声或无关段落按 [3.1 跨页规则](sources31.md) 分别说明。每页仍需人工查看，不能完全依赖文字提示。
- `candidates[].leaves` 记录各末级问的组号 `group`、父问号 `parent`、可选子问号 `child`、物理位置及附加要求。不按数字去重。甲、乙两组各有（1）（2）时，需要四个独立小问、作答区和解析。按原件出现次序填写稳定的 `questions[].parts[].id`、清单条目的 `expectedParts`，分组或嵌套时还须在候选记录写相同顺序的 `leafIds` 以及具体的 `checkedReason`。保留共同题设。不要把组别编号改成新题号。核对 `sourceLeaves` 与 `mappedLeaves`，两者只计未排除的已识别编号小问。未编号小问仍需逐问登记。
- 自动结构识别覆盖常见数字、字母与圈号组合，不能保证识别所有多层排版、合法数学括号、OCR 标号和跨栏顺序。如结构有歧义，回看原页并在提取副本明确阅读次序和问题层级。不能改原件，不能删除扫描中的候选或修改摘要放行。

## 指令、豁免与实际证据

从原页独立提取的附加要求保存在各叶问 `requirements`，无编号时保存在候选 `requirements`。与成品题干的 `part_obligations` 共同约束每个 `partSolutions` 条目。核实整题共同要求、父问对子问的要求、单独豁免和题后指代，按原句分别定位到对应问的证据。原页警告需对照实际原文，说明命令作用范围并补录未识别要求。无法确定作用对象或指令时登记待核。

- “代回原方程验证”用 `check` 指向可查的代入步骤。“举反例”用 `counterexample`，说明明确对象及其如何推翻命题。普通例子使用 `example`。单独的结论、任务复述或占位语不能充当验证。
- “四舍五入到小数点后两位”使用 `precision` 指向最终数值，保留末尾零。自动检查常见小数位数，另对照原值、单位、舍入规则及有效数字。
- “分别用两种方法求解并比较优缺点”需 `method` 与 `comparison`。核对两套推导是否实质不同、结论是否一致、比较有无依据。文字解释、逻辑与专业判断仍须逐问语义核实。
- 签署逐问审阅前，对照原题与全部输出，确认每条要求都属于此问。只在核实后绑定 `part_fingerprint`。运行 `python3 -B -m unittest discover -s tests -p 'test_sources32.py'`，再运行完整回归。
