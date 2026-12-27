# 3.5 原页、续题与小问核查

新制教材使用第 10 版扫描，验证和构建均指定 `--strict-integrity --require-profile 3.5`。保留[原件与逐问复核](sources34.md)中的逐页对读、排除依据、组别、题号及解析要求。生成扫描时按实际物理页保存带换页符的 UTF-8 文本，文本本身即原件时省略 `--original`。

~~~sh
python3 scripts/source_integrity.py --source-id book --text /work/pages.txt --original /work/book.pdf --first 1 --count 6 --scan-version 10 --out /work/scan-v10.json
~~~

CLI 默认第 10 版，库调用显式传 `scan_pages(source_id, raw, original, version=10)`。原件未改动时可用 `upgrade_scan(ev, raw, content, original=original)` 从第 9 版生成新候选。重新对照原件，不继承审批。保留旧档、备份与已用的题目标识。

- 对照原页复看每个排除项。短条件、上下界及否定词即使反复出现在同一位置，也可能是正文。核对“分母不为零”“样本量至少为30”和符号写法。没有自动风险提示的段落仍须逐段核实。
- 跨页追踪题干、读数、单位、续表和任务。页首小数加计量单位可能是前题数据。结合上下页、版式和后续任务判断，避免把真正的小节标题纳入题内。核对每个 boundaries 的指向及 followups。遇到双栏、表头延续、公式截断须回看原页。
- 用 `coverage29.observe(line, strict=True, v10=True)` 复现本版原句特征，保留测量数值与单位之间的空格。核对摄氏度、微秒、米²等物理单位，防止将读数误认作小节标题。
- “解释均值”须定位到解释依据（`interpretation`），“检查异常”须另定位到核查步骤（`check`）。未给出异常判据时说明限制，不能凭大小断定异常。
- 同时对照原页 leaves 与成品 `part_obligations(q, part, position)`。按组别、父问、子问和题尾指令逐个核实每条要求与解析中的实际位置。并列小问分别保留依据。明确的豁免只影响指向的小问，保留其余要求。指令有冲突、可选范围含糊或出现 instructionRisk 时核对原件并记录问题，不按顺序猜测，不删除指令。
- 区分最终值、误差、上下界与有效数字。precision 引用应能核对实际结论，不能只摘录末尾的误差。多个值共用一个精度要求时逐个核查。若中心值与误差要求不同，按原文分别定位和核对，尚不能可靠核验时保留待核。自动检查书写精度之外，还要独立复算舍入前后的实际数值。

回归使用 `python3 -B -m unittest discover -s tests -p 'test_source*.py'`，另对本次材料中真实的跨页、分栏与精度要求逐项复查。
