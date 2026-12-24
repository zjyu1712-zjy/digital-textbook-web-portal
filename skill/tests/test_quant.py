"""Cross-check quantitative experiments against independent exact arithmetic."""
from fractions import Fraction
import json
import os
from pathlib import Path
import shutil
import statistics
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from quant import validate_quant

NODE = os.environ.get("NODE_BINARY") or shutil.which("node")
BASIS = {"kind":"basis","matrix":[[3,1],[0,2]]}
SAMPLE = {"kind":"sample","values":[4,5,5,6,10],"index":4,"min":0,"max":30,"unit":"分钟"}
VALID = [
    BASIS, dict(BASIS,matrix=[[-5,1],[1,0]]), dict(BASIS,matrix=[[0,0],[3,0]]),
    SAMPLE, dict(SAMPLE,index=0,values=[0,0,0]), dict(SAMPLE,index=3,values=[5,1,2,4]),
    dict(SAMPLE,index=0,values=[-999,999,999],min=-999,max=999),
    {k:v for k,v in SAMPLE.items() if k!='unit'}
]
BAD = [
    None, [], {}, {"kind":[]}, {"kind":"__proto__"}, dict(BASIS,onclick="return false"),
    dict(BASIS,matrix=[[1,2,3],[4,5,6]]), dict(BASIS,matrix=[[0,3],[0,1]]),
    dict(BASIS,matrix=[[1,2],None]), dict(BASIS,matrix=[[-6,2],[1,1]]),
    dict(BASIS,matrix=[["1",0],[0,1]]), dict(BASIS,matrix=[[True,0],[2,3]]),
    dict(SAMPLE,values=[]), dict(SAMPLE,values=[1,2,3]), dict(SAMPLE,values=[2]*16),
    dict(SAMPLE,index=True), dict(SAMPLE,index=-1), dict(SAMPLE,min=5), dict(SAMPLE,max=9),
    dict(SAMPLE,min=0,max=0,values=[0]*5), dict(SAMPLE,max=1000), dict(SAMPLE,values=[1.25]*5),
    dict(SAMPLE,unit="元\n"), dict(SAMPLE,unit="<b>"),dict(SAMPLE,unit=2),
    dict(SAMPLE,unit=""), dict(SAMPLE,script="<script>")
]


def run_component(cases):
    # The journal contains values read back from the actual input handler, not the renderer options.
    script = r"""
const handlers = {};
global.DTHExperiments = {register:(k, v)=>handlers[k]=v};
global.window = global;
require(process.argv[1]);
const cases=JSON.parse(require("node:fs").readFileSync(0,'utf8'));
const results=cases.map(exp=>{
 const q=Object.hasOwn(handlers,exp?.kind) ? handlers[exp.kind] : null;
 if (!q || !q.valid(exp)) return false;
 const initial=JSON.stringify(exp),html=q.render(exp,s=>s);
 const slider={},nodes={};
 const root={querySelector(selector){
  return nodes[selector]??={addEventListener:(type,fn)=>{if(selector==='.xp-control')slider[type]=fn;},
    setAttribute(){},style:{setProperty(){}}};
 }};
 q.mount(root,exp,s=>s);
 const control=nodes['.xp-control'],rows=[];
 for(let x=Number(html.match(/\bmin="(-?\d+)"/)[1]);x<=Number(html.match(/\bmax="(-?\d+)"/)[1]);x++){
  control.value=String(x);slider.input();
  const updated=nodes['.q-board'].innerHTML;
  rows.push([x,...[...updated.matchAll(/data-quant="(-?\d+)"/g)].map(m=>Number(m[1]))]);
 }
 if(JSON.stringify(exp)!==initial)throw Error('mutated source');
 if(/NaN|undefined|Infinity|<script/.test(html))throw Error('invalid initial graph');
 return rows;
});
process.stdout.write(JSON.stringify(results));
"""
    out = subprocess.run([NODE, "-e", script, str(ROOT/"assets/quant.js")],
                         input=json.dumps(cases), capture_output=True, text=True,
                         encoding="utf-8", check=True)
    return json.loads(out.stdout)


class QuantTests(unittest.TestCase):
    def test_strict_shape_range_units(self):
        for item in VALID:
            self.assertEqual(validate_quant(item), [], item)
        for item in BAD:
            self.assertTrue(validate_quant(item), item)
        for item in (BASIS, SAMPLE):
            for key in item.keys()-{'unit'}:
                self.assertTrue(validate_quant({k:v for k,v in item.items() if k!=key}))

    @unittest.skipUnless(NODE, "Requires Node.js")
    def test_browser_rejects_invalid_fields(self):
        self.assertEqual(run_component(BAD),[False]*len(BAD))

    @unittest.skipUnless(NODE, "Requires Node.js")
    def test_oriented_area_both_axes_and_collinear(self):
        cases = [dict(BASIS,matrix=[[a,b],[c,d]]) for a,b,c,d in (
            (3,1,0,2), (0,1,-3,0), (-2,3,1,4), (1,1,5,5), (-1,2,-1,1), (4,0,3,0))]
        for item,rows in zip(cases,run_component(cases)):
            (a,b),(c,d)=item['matrix']
            k=max(abs(a),abs(c))
            self.assertEqual(len(rows),12*k+1)
            for x,det,area in rows:
                y=Fraction(x,k)
                expected=a*y-c*b if abs(a)>=abs(c) else a*d-c*y
                self.assertEqual((det,area),(expected,abs(expected)))
            self.assertIn(0,[row[1] for row in rows])

    @unittest.skipUnless(NODE, "Requires Node.js")
    def test_odd_even_repeats_negative_shift(self):
        cases=[item for item in VALID if item['kind']=='sample']
        for item,rows in zip(cases,run_component(cases)):
            self.assertEqual(len(rows),item['max']-item['min']+1)
            for x,total,median_twice in rows:
                values=item['values'].copy()
                values[item['index']]=x
                self.assertEqual(total,sum(values))
                self.assertEqual(median_twice,2*statistics.median(values))


if __name__=='__main__':
    unittest.main()
