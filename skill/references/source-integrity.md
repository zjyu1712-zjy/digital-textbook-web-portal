# 3.2 原页反查与小问答案

## 在整理清单之前

先按约定范围从授权原件独立导出 UTF-8 页文本，按物理页顺序用换页符 U+000C 隔开。扫描或手写资料须查看原页。将低置信度页标作 `uncertain:true`，核对原图后再撤销标记并记录 `checkedReason`。页数来自原文件或已明确的节选范围。单个无分页文本为 1 页。

```sh
python3 scripts/source_integrity.py --source-id src1 --original textbook.pdf --text pages.txt --first 1 --count 120 --out scan.json
```

每份来源分别执行。直接使用原 TXT 时省略 `--original`。参数 `--numbered` 也检查以“1.”或“1、”起首的题。工具不运行资料中的代码，不保存原页正文，不自动执行 OCR。记录物理页、原件与提取页摘要、例题与练习等题号候选、疑似跳号及跨页小问。题号识别是启发式补查，公式序号、脚注可能误报，图片、异形编号和无编号段落可能漏识。仍须逐页核实所有教学段落、证明、图表、注释及续页。更新来源后重新扫描，不能编辑扫描结果来消除错误。

## 3.0 原段与解答要素

命令行默认扫描版本 7，先按[排除项与分问核查](sources32.md)逐项检查，按[逐次对读](sources31.md)和[图形位置](understanding31.md)记录接续、重排和图例，按[逐图表核对](sources30.md)和[图文一致性](understanding32.md)登记各页 visualCount 及原图表证据。每个非空提取行作为一个原段，补扫同行多题、方括号、思考题、部分无空格题号和制表符分栏。带 `--numbered` 时补查分栏裸编号。保留物理页和行列。提取前先按实际阅读顺序拆开双栏、页边注及正文中不同教学段，OCR 缺字、图像及版面顺序仍需看原件。版本 2、3、4 观察仅适用于旧核查。

逐条对读 `pageEvidence[].paragraphs`。填同页 `sourceItemId`、清单覆盖的 `targetId` 和实质内容块索引数组 `blocks`。小节以正文为准，题目按 `prompt + answer.blocks` 合并后自零编号。题首段须指向对应原题。标题、页眉、页脚、来源说明、版式、约定外内容分别用 `classification` 取 heading、header、footer、metadata、layout、out-of-scope，另写实际 `excludedReason`，不与映射混用。完成下述逐句核对后由 scripts/source_integrity.py 中的 `p['binding']=paragraph_fingerprint(p,完整目标块数组)` 绑定，改动后逐段复核。原段观察只放在私有清单。

### 从原段核对到具体语句

第 5 至 7 版扫描在每个原段内保留按顺序排列的 `sentences`，记录字句摘要及条件、否定、数值、单位等特征的摘要。扫描本身不保存原句，用原件定位核对。分句由标点启发，混排、OCR、公式和表格需要回看原页。核对时按原句次序一一填写私有清单 `p.passages`，有几个句段就需要几组定位。逐步处理如下。

1. 向 `scripts/coverage29.py` 的 `propose(p, blocks)` 传入已填写映射的段落及完整目标块数组。它只为在指定块中唯一匹配的字句提供定位，缺失或重复时保留空数组。对照原文核对自动匹配并补完每个空位。用 `sentences(原段)` 查看顺序，`observe(原段)` 应与扫描记录相同。
2. 每个句段记录的 `refs` 非空。用 `anchor(块号, flatten(blocks[块号]), 成品中的精确引文)` 生成含 `block/start/end/stamp` 的定位，出现多次的引文另给从零开始的字符偏移 `start`。一处原句拆成多处讲解时保留多条定位。多个原句引用完全相同的位置时，后续不同原句写出 `sharedReason`，说明共用内容如何同时保留各自的要求。仅登记整段或标题不能证明条件完整。
3. 图表按 `flatten` 的行、列和标注定位。题目选项与材料片段可用 `slots(course)[targetId]` 中允许的槽位，如 `options:fieldId`、`material:0`、`term:0`、`check`、`chapter`、`number` 或 `aiNotice`。额外槽位只定位可见的相应内容，不能代替整段的实质教学块。无可识别文字的图片应附对读过的文字说明，并人工核实图中关系。
4. 非原句转述写明具体 `review`。用 `differences(扫描句条目, 用单空格连接的精确引文)` 查看缺少的特征组。先核实是否漏内容，若漏了必须补回，不能靠记录理由消除。单位换算、题号单列、等价公式等确为合理转写时，按 `number`、`condition`、`negative`、`unit` 在 `differences` 中分别记录可复核的变换。禁止批量生成通用审阅用语。核对后计算 `claim['audited'] = reviewed_stamp(扫描句条目, claim)`。检查只提示可能遗漏和定位失效，无法证明改写等价。
5. 核对 `sentences`、`locatedSentences` 与 `reviewedParaphrases`，检查 `excludedParagraphs` 逐项依据。禁止把教学内容改成版式排除项。原页清单与解释留在本地，不加入成品。每次材料变化先重新扫描。若完全沿用已核查的 2.8 原件及提取文本，`source_integrity.upgrade_scan(旧观察, 原提取字节, 按目标ID索引的完整块数组, original=原件字节)` 会先复核旧版摘要，原 TXT 可省略 original。确认原文未变化才逐级生成新版的映射建议，4 版升到 5 版后重新登记原图表，转述与歧义仍需对读。

假设原文第二段提及跨午夜时刻，若正文仅写“记录日期”，应先补充具体时刻。以下代码展示经对读的等价表述如何定位。只在实际保留了条件时才能填写说明。

```python
import coverage29 as a
src = a.observe('若观察时间跨越午夜，另注明具体时刻。')[0]
line = '跨日观察须另外记下具体时刻。'
claim = {
    'refs': [a.anchor(0, line)],
    'review': '跨日仍须在日期之外记下时刻。',
    'differences': {'condition': '跨日观察限定的是观察跨过午夜的情况。'},
}
claim['audited'] = a.reviewed_stamp(src, claim)
```

### 公共题干、小问和统一要求

先读公共材料和作答要求，再分别核对每问，最后回看题末统一说明。要求的作用范围以原件为准。正文、列表和分块中的号码可辅助定位，未编号、题号和公式混用或部分小问适用的要求必须逐项复核。对“各问列出计算过程并解释经济含义”，为每一问分别标出计算和解释。对“仅第二问说明理由”，不把这条指令当作其他小问的理由证据。尊重明确的免答说明。缺页、冲突、含糊或无法归属时保持待核。

先从题意列出每问的作答要求。下方示例展示原有基础字段，3.0 及以后版本的 ready 行还需另填 `requirements` 对象。result 与 conclusion 相同。按题意增补 reason 理由、proof 证明、cases 分支、calculation 计算、comparison 对比、diagram 图、condition 条件、interpretation 解释、material 材料、entry 分录、unit 单位、method 方法、check 代回。各项均用解答块的 block 和段落内唯一 quote 定位，理由和证明须单独指向推理片段。脚本 `part_obligations(q,part,从1开始的序号)` 只做最低要求提示，须根据原文补全。逐项对读后填写具体的 `reviewNote`，再用 `row['reviewedDigest']=part_fingerprint(q,part,row)` 绑定本次核查。详见 examples/demo-course.json 的 q1/b。题干、答案或证据改变时须重新审校，禁止只重算摘要。自动检查无法判断语义正确性。

## 分页与结论核对

- 新制原页观察由当前工具生成，标记 `scanVersion:7`。按行补查中文、字母和常见罗马编号，保留括号、圈号和“第几问”形式的小问，识别行首“例：”“练习：”等无编号题。跨页续题、续表和后续小问之间的每一页都要关联父题条目。未识别的普通续段仍须看原页核对。检查题号跳跃、编号重置、括号变量误识和双栏提取次序。保留实际页码与核查原因，不能直接删除误识别项。
- 对 `fragments` 中的定义、定理、证明、图表和注释候选，逐项在原件核查并填写同页的 `sourceItemId`。图形、表格必须在对应目标保留可读的结构化内容或清晰本地图像。同一来源中的多个图表候选逐个核对。合图、原图复用时在后续观察填 `sharedReason`，逐项核对标题、图例、数据、坐标与说明。数量相符仍要验证一一对应。图形线坐标遵循 640 × 360 画布，各线至少两个不同的数值点。核实属于标题引用等误识别时单独填 `excludedReason`。无标记图片、脚注和无编号段落需自行补入清单并对读。
- 每个 ready 小问都给出 `conclusion.block`，即该问已绑定的解答块之一。段落结论另给 `quote`，摘取能唯一定位结论的连续原句，含行内公式时按各段文字或 tex 原样拼接。公式、图形、表格等可直接以块为结论。多问共用推导时，分别定位互不重叠的结论。确有共同答案时使用相同位置并在各自的 `conclusion.sharedReason` 中记录一致的原文依据。不能以同一提示语或第一问的答案填充余下小问。
- 逐问核对题意、条件、推理、结论及来源，并把真实审阅记录写入语义审校。脚本仅核对位置、编号和结构，形式上的分段不能证明答对所问。旧版未配置 profile 的材料保留 2.6 兼容核查，不可当作完成了新版审查。升级教材前先重扫原页、补结论、再重审受影响的证据。

## 独立观察对应清单

- 将各次 scan.json 对象放入独立清单顶层数组 `pageEvidence`。原件 SHA-256 必须对应课程来源，逐页补上 `pages[].itemIds`，列出该页出现的全部清单条目。封面、空白或纯目录等无实质内容页写明 `checkedReason`，不能用理由掩盖不清晰的教学内容。
- 对每个 `candidates[]` 观察，核对实际题干和编号，填 `sourceItemId` 与 `questionId`。共同材料和各小问保留同一父题。跨页小问起止页均应列出该条目。扫描出现跳号时先检查是否漏页或漏题，确认无误再记录 `checkedReason`。确属非题目的误识别可填 `excludedReason` 并保留观察。扫描摘要仅检出变更，不能证明独立性或学科正确。
- 新制教材在顶层设置 `"sourceIntegrity":{"required":true,"profile":"3.2"}`。新增 `partSolutions`，按题目 ID、小问 ID 对应到答案中的顶层内容块，以 0 起算。一个小问可以引用多块，多个小问可以共享同一推导。每个实质性块都应归属。映射与答案均需实际对读，不能只因存在某块就判定解析正确。

```json
{
  "partSolutions": {
    "q1": {
      "a": {"status":"ready","provenance":"original","blocks":[0],"conclusion":{"block":0,"quote":"第一问结论所在原句"},"sourceRefs":[{"sourceId":"src1","locator":"第 45 页 第 1 问答案"}]},
      "b": {"status":"ready","provenance":"ai","blocks":[1,2],"conclusion":{"block":2,"quote":"第二问结论所在原句"},"sourceRefs":[]},
      "c": {"status":"pending","provenance":"unconfirmed","reason":"原页右下角缺损，缺少边界条件"}
    }
  }
}
```

原书、教师和待确认参考答案提供实际出处，原书与教师定位同时列入整题答案来源。AI 补解按非官方参考答案展示。不同小问来源不同时，整题使用 `unconfirmed`，按小问显示真实身份。同一问的辅助讲解须在相应内容块单独标明。缺解或歧义用 `missing` 或 `pending` 并填写原因，整题不能视为完整。保留旧题快照及来源，实际解答改动时按新答案版本处理。

## 验收

新制成品运行 `pipeline.py validate` 和 `build` 时都加 `--strict-integrity --require-profile 3.2`。单独使用 `--strict-integrity` 可重新验证按 2.6 合同制作的教材，不能用它跳过新制核查。明确标为未完成的副本可以省略这两项参数并用 `--allow-incomplete`，缺口会留在报告。未提供新字段的历史输入继续兼容，状态为 `not-configured`。修改来源、逐问定位或内容后重新对读受影响目标，更新审校和复测证据。不要复制旧验收结论。原页观察留在私有工作区，HTML 内含汇总及逐问答案对应关系。

在技能根目录执行 `python3 -B -m unittest discover -s tests -p "test*integrity*.py"` 可复现原页与成品同时漏题、删除小问解答、跨页、混合归属、扫描异常、旧数据与强制验收边界。
