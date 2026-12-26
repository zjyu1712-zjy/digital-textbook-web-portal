# 2.6 原页反查与小问答案

## 在整理清单之前

先按约定范围从授权原件独立导出 UTF-8 页文本，按物理页顺序用换页符 U+000C 隔开。扫描或手写资料须查看原页。将低置信度页标作 `uncertain:true`，核对原图后再撤销标记并记录 `checkedReason`。页数来自原文件或已明确的节选范围。单个无分页文本为 1 页。

```sh
python3 scripts/source_integrity.py --source-id src1 --original textbook.pdf --text pages.txt --first 1 --count 120 --out scan.json
```

每份来源分别执行。直接使用原 TXT 时省略 `--original`。参数 `--numbered` 也检查以“1.”或“1、”起首的题。工具不运行资料中的代码，不保存原页正文，不自动执行 OCR。记录物理页、原件与提取页摘要、例题与练习等题号候选、疑似跳号及跨页小问。题号识别是启发式补查，公式序号、脚注可能误报，图片、异形编号和无编号段落可能漏识。仍须逐页核实所有教学段落、证明、图表、注释及续页。更新来源后重新扫描，不能编辑扫描结果来消除错误。

## 独立观察对应清单

- 将各次 scan.json 对象放入独立清单顶层数组 `pageEvidence`。原件 SHA-256 必须对应课程来源，逐页补上 `pages[].itemIds`，列出该页出现的全部清单条目。封面、空白或纯目录等无实质内容页写明 `checkedReason`，不能用理由掩盖不清晰的教学内容。
- 对每个 `candidates[]` 观察，核对实际题干和编号，填 `sourceItemId` 与 `questionId`。共同材料和各小问保留同一父题。跨页小问起止页均应列出该条目。扫描出现跳号时先检查是否漏页或漏题，确认无误再记录 `checkedReason`。确属非题目的误识别可填 `excludedReason` 并保留观察。扫描摘要仅检出变更，不能证明独立性或学科正确。
- 章节来源完整后，在教材顶层设置 `"sourceIntegrity":{"required":true}`。新增 `partSolutions`，按题目 ID、小问 ID 对应到答案中的顶层内容块，以 0 起算。一个小问可以引用多块，多个小问可以共享同一推导。每个实质性块都应归属。映射与答案均需实际对读，不能只因存在某块就判定解析正确。

```json
{
  "partSolutions": {
    "q1": {
      "a": {"status":"ready","provenance":"original","blocks":[0],"sourceRefs":[{"sourceId":"src1","locator":"第 45 页 第 1 问答案"}]},
      "b": {"status":"ready","provenance":"ai","blocks":[1,2],"sourceRefs":[]},
      "c": {"status":"pending","provenance":"unconfirmed","reason":"原页右下角缺损，缺少边界条件"}
    }
  }
}
```

原书、教师和待确认参考答案提供实际出处，原书与教师定位同时列入整题答案来源。AI 补解按非官方参考答案展示。不同小问来源不同时，整题使用 `unconfirmed`，按小问显示真实身份。同一问的辅助讲解须在相应内容块单独标明。缺解或歧义用 `missing` 或 `pending` 并填写原因，整题不能视为完整。保留旧题快照及来源，实际解答改动时按新答案版本处理。

## 验收

新制成品运行 `pipeline.py validate` 和 `build` 时都加 `--strict-integrity`。明确标为未完成的副本可以省略此参数并用 `--allow-incomplete`，缺口会留在报告。未提供新字段的历史输入继续兼容，状态为 `not-configured`。修改来源、逐问定位或内容后重新对读受影响目标，更新审校和复测证据。不要复制旧验收结论。原页观察留在私有工作区，HTML 内含汇总及逐问答案对应关系。

在技能根目录执行 `python3 -B -m unittest discover -s tests -p test_source_integrity.py` 可复现原页与成品同时漏题、删除小问解答、跨页、混合归属、扫描异常、旧数据与强制验收边界。
