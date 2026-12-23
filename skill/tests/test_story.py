"""Supplementary derivations and directed relationships. No private material."""
from copy import deepcopy
from pathlib import Path
import json
import os
import shutil
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from story import validate_story, story_math

NODE = os.environ.get("NODE_BINARY") or shutil.which("node")
STEPS = {"kind": "steps", "title": "行变换", "steps": [
    {"title": "确定主元", "text": "首项非零。", "why": "可用它消元。",
     "tex": r"\begin{pmatrix}1&1\\2&3\end{pmatrix}"},
    {"title": "消去首项", "text": "第二行减第一行的两倍。", "why": "初等行变换不改变秩。",
     "tex": r"\begin{pmatrix}1&1\\0&1\end{pmatrix}"},
    {"title": "计算秩", "text": "秩为 2。", "why": "有两个主元。"}
]}
CHAIN = {"kind": "chain", "title": "从交易到账户", "nodes": [
    {"title": "买设备", "text": "银行存款支付设备款。"},
    {"title": "固定资产增加", "text": "设备符合固定资产确认条件。"}
], "links": ["验收并入账"]}


class StoryTests(unittest.TestCase):
    def test_all_formulae_preserved_in_order_without_mutation(self):
        for specimen in (STEPS, CHAIN):
            story = deepcopy(specimen)
            self.assertEqual(validate_story(story), [])
            self.assertEqual(list(story_math(story)), [s["tex"] for s in story.get("steps", []) if "tex" in s])
            self.assertEqual(story, specimen)

    def test_invalid_and_unknown_keys_are_not_silently_dropped(self):
        for value in [None, [], "x", True, 23, {}, {"kind": "graph"}, {**CHAIN, "kind": []},
                      {**STEPS, "title": " "}, {**STEPS, "steps": [{}]}, {**STEPS, "nodes": []},
                      {**STEPS, "steps": [True, 7]}, {**STEPS, "steps": STEPS["steps"]*3},
                      {**STEPS, "steps": STEPS["steps"][:1]}, {**CHAIN, "nodes": "abc"},
                      {**CHAIN, "nodes": None}, {**CHAIN, "nodes": [None, {}]}, {**CHAIN, "links": {}},
                      {**CHAIN, "links": []}, {**CHAIN, "links": [False]}, {**CHAIN, "links": ["","x"]},
                      {**CHAIN, "links": ["a","b"]}, {**CHAIN, "links": ["\n\t"]}]:
            with self.subTest(value=value):
                self.assertTrue(validate_story(value))
                list(story_math(value))  # malformed input must not crash the formula scanner

    def test_no_missing_reason_no_blank_formula_no_bogus_node(self):
        for specimen, key, patches in (
            (STEPS, "steps", [{"why": " "}, {"why": 1}, {"tex": ""}, {"tex": ["x"]}, {"tex": None},
                              {"title": ""}, {"text": " \n"}, {"html": "<u/>"}]),
            (CHAIN, "nodes", [{"text": False}, {"title": ""}, {"url": "about:blank"}, {"tex": "x"}])):
            for patch in patches:
                with self.subTest(patch=patch):
                    story = deepcopy(specimen)
                    story[key][1].update(patch)
                    self.assertTrue(validate_story(story))
        story = deepcopy(STEPS)
        del story["steps"][1]["why"]
        self.assertTrue(validate_story(story))

    @unittest.skipUnless(NODE, "Node.js unavailable")
    def test_renderer_keeps_all_steps_escapes_labels_and_uses_katex(self):
        unsafe = '<img src=x onerror="alert(1)">'
        steps, chain = deepcopy(STEPS), deepcopy(CHAIN)
        steps["steps"][0]["why"] = steps["title"] = unsafe
        chain["nodes"][1]["text"] = chain["links"][0] = unsafe
        code = r"""
const fs = require('node:fs'), assert = require('node:assert/strict');
global.window = {};
const katex = require('./assets/vendor/katex.min.js');
require('./assets/story.js');
const [steps,chain] = JSON.parse(fs.readFileSync(0, 'utf8'));
const esc = s => String(s).replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const math = (tex,display) => katex.renderToString(tex,{trust:false,strict:'error',throwOnError:true,displayMode:display});
const render = data => window.DTHStory.render(data,esc,math);
const s = render(steps), c = render(chain);
for (const html of [s,c]) {
  assert(!html.includes('<img'));
  assert.match(html,/&lt;img/);
}
assert.equal((s.match(/class="katex-display"/g)||[]).length,2);
assert(s.includes('有两个主元。'));
assert(c.includes('银行存款支付设备款。'));
assert(c.includes('固定资产增加'));
"""
        proc = subprocess.run([NODE, "-e", code], input=json.dumps([steps,chain]),
                              text=True, encoding="utf-8", cwd=ROOT, capture_output=True, timeout=20)
        self.assertEqual(proc.returncode, 0, proc.stderr)


if __name__ == "__main__":
    unittest.main()
