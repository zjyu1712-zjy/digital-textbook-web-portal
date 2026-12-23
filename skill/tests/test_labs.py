"""The three visual experiments use explicit units and bounded integer inputs."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from labs import validate_lab

RATE = dict(kind="ratio", base=20, current=30)
GROUPS = dict(kind="weighted", countA=1, meanA=10, countB=3, meanB=20, unit="分")
MARKET = dict(kind="market", demand=100, supply=10, demandSlope=2, supplySlope=1, shift=10)
NODE = os.environ.get("NODE_BINARY") or shutil.which("node")


class LabTests(unittest.TestCase):
    def test_parameters_and_endpoints(self):
        for lab in (RATE, GROUPS, MARKET, dict(RATE, base=0, current=100),
                    dict(RATE, base=100, current=0), dict(GROUPS, countB=10, meanA=0),
                    dict(MARKET, shift=-20, demand=21, supply=0), dict(MARKET, shift=20)):
            with self.subTest(lab=lab):
                self.assertEqual(validate_lab(lab), [])

    def test_cannot_embed_code_or_coerce_invalid_types(self):
        for lab in (None, 0, [], {}, {"kind": []}, {"kind": "script"}, dict(RATE, current=True),
                    dict(RATE, base=-1), dict(RATE, current=101), dict(RATE, current="10"),
                    dict(RATE, current=1.25), dict(RATE, base=float("nan")),
                    dict(RATE, oninput="alert(0)"), dict(GROUPS, countB=0), dict(GROUPS, countA=11),
                    dict(GROUPS, unit='分" onfocus="x'), dict(GROUPS, unit="<b>"),
                    dict(GROUPS, unit=[]), dict(MARKET, supply=80), dict(MARKET, demandSlope=0),
                    dict(MARKET, supplySlope=-1), dict(MARKET, shift=21)):
            with self.subTest(lab=lab):
                self.assertTrue(validate_lab(lab))
        for lab in RATE, GROUPS, MARKET:
            for k in lab:
                with self.subTest(missing=k):
                    self.assertTrue(validate_lab({key: v for key, v in lab.items() if key != k}))

    @unittest.skipUnless(NODE, "Node is required to test rendered experiments")
    def test_initial_results_and_unsafe_markup(self):
        # Render the real component. Its first frame and all slider updates use one function.
        cases = [RATE, dict(RATE, base=0), dict(RATE, base=100, current=0),
                 dict(RATE, base=32, current=33), GROUPS, dict(GROUPS, countB=2),
                 MARKET, dict(MARKET, shift=-15), dict(GROUPS, unit='"><script>'),
                 dict(MARKET, shift="NaN")]
        script = r"""
global.window = {};
require(process.argv[1]);
const labs = JSON.parse(require("node:fs").readFileSync(0,"utf8"));
console.log(JSON.stringify(labs.map(lab => window.DTHLabs.render(lab, s => s.replaceAll('"','&quot;')))));
"""
        out = subprocess.run([NODE, "-e", script, str(ROOT / "assets/labs.js")],
                             check=True, input=json.dumps(cases), capture_output=True,
                             text=True, encoding="utf-8")
        html = json.loads(out.stdout)
        expected = [("10", "50%"), ("30", "无定义"), ("−100", "−100%"), ("1", "≈ 3.13%"),
                    ("70", "17.5"), ("50", "≈ 16.67"), ("≈ 33.33", "≈ 43.33"), ("25", "35")]
        for markup, pair in zip(html, expected):
            for i, value in enumerate(pair, 1):
                self.assertIn(f'class="lab-result-{i}">{value}</strong>', markup)
            self.assertNotRegex(markup, r"NaN|Infinity|undefined|<script")
        for bad in html[-2:]:
            self.assertNotIn("lab-slider", bad)
            self.assertNotIn("<script", bad)
            self.assertIn("图解参数", bad)


if __name__ == "__main__":
    unittest.main()
