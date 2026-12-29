# 3.6 教学条件、跨页续题与逐项核对

新书使用 `--strict-integrity --require-profile 3.6`，保留[此前原件与逐问要求](sources35.md)。从带物理分页的 UTF-8 副本生成第 11 版观察。

~~~sh
python3 scripts/source_integrity.py --source-id book --text /work/pages.txt --original /work/book.pdf --first 1 --count 6 --scan-version 11 --out /work/scan-v11.json
~~~

原件就是文本时省略 `--original`。程序调用 `scan_pages(...,version=11)`。旧书按各自实际版本核对。只有原件与提取文本都未变化时才用 `upgrade_scan(ev, raw, content, original=original)` 从第 10 版生成新候选，重新对读并保留旧结果。逐句比较可用 `coverage29.observe(line,strict=True,v11=True)`。

1. 逐段对照原件，检查误排页眉、遗漏的条件、固定变量、抽样方式和例外。即使每页重复，也要映射教学条件。超出用户指定范围的内容单独记录范围依据，不能把教学内容当排版信息排除。
2. 复查 `boundaries`、`followups` 及页尾未完成的题干。读数核对量级、单位、并列数值和所接续的小问。核对遇到相同短单位的并列数据是否确实来自同一道题。标题、分栏和跨页续表须按物理版面确认。多行同列窄间隔会触发 `layoutWarnings`，先核实左右栏先后和表头，记录 `layoutReview`。扫描不自动重排，文本顺序错误应重建提取副本。
3. 对照原题叶节点与成品作答项，按组、父问、子问核查理由、过程、单位和豁免。“前者、后者”须有明确的一对对象。“除……外”只影响当前共同指令，不得删掉题干已有要求。指向不确定、任选或分配矛盾时回看原页。未解决的 `instructionRisk` 不得通过。
4. 一个小问有多项结果时，用明确变量分别写出终值及单位，逐个核对精度、误差和上下界，检查完整结论。单独摘出最后一个数字不足以证明全部合规。中间推导与最终答案分别复算，复杂结构仍需人工或独立上下文逐项确认。

运行 `python3 -B -m unittest discover -s tests -p 'test_source*.py'`，并抽查当前教材遇到的跨页、分栏、嵌套编号和多结果题。
