# 3.4 原件、跨页与逐问复核

新制教材使用第 9 版扫描及严格配置 3.4。沿用 [第 8 版的逐页绑定要求](sources33.md) 和 [原段对读](sources31.md)。先按实际物理页保存有换页符的 UTF-8 提取副本。纯文本原件可省略 --original。

~~~sh
python3 scripts/source_integrity.py --source-id book --text /work/pages.txt --original /work/book.pdf --first 1 --count 6 --scan-version 9 --out /work/scan-v9.json
~~~

命令行默认第 9 版，库调用显式传入 source_integrity.scan_pages(source_id,raw,original,version=9)。旧书仍可按原配置验收。升级第 8 版清单时，对未改动的原件使用 upgrade_scan(ev,raw,content,original=original) 另存新候选清单。重查范围、定位、题号、图表与所有原页数据，不能继承旧审批结论或改变已用的题目 ID。

## 先反查排除项

- 对照原页逐句检查正文与实质教学要求。所有排除项须记录分类、原因与单独的复核依据，仍要检查页首尾位置及同侧重复规律。
- 即使跨页重复，含定义、适用条件、例外或教学主张的段落也可能是正文。命中 teaching-claim 的内容不能按页眉、题名、排版等舍弃。应映射至对应教学块，保留原来所在的语境。
- 只有明确不在本次约定范围的内容才允许按 out-of-scope 排除。对疑似教学句另写 scopeReview，具体说明本次约定的边界和原页对应位置，至少十二个有效字符，与排除理由和 exclusionReview 分开。核实后再用 exclusion_fingerprint 绑定全部依据。不得以调整分类绕过漏项。
- 语义信号只标出部分风险。必须查看未命中规则的实际原页，尤其是重复的短句和图表下方的限制条件。

## 追踪题目和作答目标

- 题干、补充数据与任务可能分处多页。看见“证明”须区分证明任务与已有解答，页首小数可能是上一页的观测值。对照 boundaries 中的首行及 followups，检查跨页归属和真实终止位置。不能确定时保留待核。
- 为独立求解的父问保留作答区。例如先求总数再分别求甲、乙占比，共有三个作答目标。仅要求分别计算两个分项时，父级只提供共用条件。按 group、path、parentTask 和原件核对每个 leafId 与实际字段、解析及结论。
- 题末“只要求第（1）问的(b)说明理由”只作用于对应子问。多个组共用相同编号时核对组名。引用上问结果不产生新作答框。原页要求与生成题干分别核查，编号、依赖关系或范围含糊时复读原件，不能凭顺序猜测。

## 逐问核验

- 使用 part_obligations(q,part,position) 和原页清单核对题意。每条要求都要定位到本问 partSolutions 的实际解答。指定方法时核对该方法的具体推理，注明原因和条件，结合材料作答时指向实际材料与论证。单个数值不能代替说明。逐项对读后才更新 part_fingerprint。
- precision 应绑定最终结果，引用尽量收窄到唯一的数字与单位。decimalPlaces 表示小数位数，significantFigures 表示有效数字数目。0.030 与 0.0300 分别是两位与三位有效数字。核对科学记数法的系数，别把指数计入位数。不同小问分别处理，不要提前舍入。中间精度与最终要求冲突、整数末尾零有歧义、混合表达或多个终值时须分步人工核实，有未解决的 instructionRisk 不可通过。
- 自动判断检查给定位置的书写和常见语句，不能证明对象、推理、舍入方式和学科结论都正确。先运行 python3 -B -m unittest discover -s tests -p 'test_source*.py' 检查漏项与正常对照，再完成全套测试。
