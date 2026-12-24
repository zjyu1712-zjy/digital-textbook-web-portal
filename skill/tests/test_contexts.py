"""Accounting entries and evidence interpretation. Synthetic fixtures only."""
import copy
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from contexts import validate_context

NODE = os.environ.get('NODE_BINARY') or shutil.which('node')
LEDGER = {
    'kind': 'ledger',
    'accounts': [
        {'name': '银行存款', 'side': 'debit', 'opening': 5000},
        {'name': '原材料', 'side': 'debit', 'opening': 0},
        {'name': '应付账款', 'side': 'credit', 'opening': 600}],
    'cases': [
        {'label': '现购', 'event': '已入库并付清货款，忽略税费。', 'amount': 1200,
         'debit': '原材料', 'credit': '银行存款', 'why': '银行存款减少。'},
        {'label': '赊购', 'event': '已入库但货款未付，忽略税费。', 'amount': 1200,
         'debit': '原材料', 'credit': '应付账款', 'why': '形成应付货款。'}],
}
EVIDENCE = {
    'kind': 'evidence',
    'fragments': [
        {'text': '两地种植同一品种。', 'principle': '共性', 'reason': '作物相同。', 'limit': '环境未必相同。'},
        {'text': '一地排水，另一地保墒。', 'principle': '具体问题具体分析',
         'reason': '根据两地实际水情调整。', 'limit': '缺少水情依据不能推断原因。'}],
}


class ContextTests(unittest.TestCase):
    def test_closed_shape_and_evidence_boundaries(self):
        for obj in (LEDGER, EVIDENCE):
            self.assertEqual(validate_context(obj), [])
        for obj in (None, [], {}, {'kind': []}, dict(EVIDENCE, onclick='call()'),
                    dict(EVIDENCE, fragments=[EVIDENCE['fragments'][0]]),
                    dict(EVIDENCE, fragments=EVIDENCE['fragments'] * 4),
                    dict(LEDGER, accounts=LEDGER['accounts'] * 2),
                    dict(LEDGER, cases=LEDGER['cases'] * 2)):
            with self.subTest(obj=obj):
                self.assertTrue(validate_context(obj))
        for experiment, field in ((LEDGER, 'cases'), (LEDGER, 'accounts'), (EVIDENCE, 'fragments')):
            invalid = copy.deepcopy(experiment)
            invalid[field][1] = None
            self.assertTrue(validate_context(invalid))
            for key in experiment[field][0]:
                for value in (' ', None, True, [], {}):
                    invalid = copy.deepcopy(experiment)
                    invalid[field][0][key] = value
                    with self.subTest(field=field, key=key, value=value):
                        self.assertTrue(validate_context(invalid))
                missing = copy.deepcopy(experiment)
                del missing[field][0][key]
                self.assertTrue(validate_context(missing))

    @unittest.skipUnless(NODE, 'Node needed to exercise real renderers')
    def test_render_and_mount(self):
        script = r"""
const {strict:assert} = require('node:assert');
const seen = new Map();
global.DTHExperiments = {register:(name, impl) => seen.set(name, impl)};
require(process.argv[1]);
const [ledger, ev] = JSON.parse(require('node:fs').readFileSync(0, 'utf8'));
const esc = x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const ledgerImpl=seen.get('ledger'), evImpl=seen.get('evidence');
assert.ok(ledgerImpl.valid(ledger) && evImpl.valid(ev));
const markup=ledgerImpl.render(ledger,esc);
assert.match(markup,/3,800/);
assert.match(markup,/5,000/);
assert.match(markup,/借方余额/);
const plain=evImpl.render(ev,esc);
for (const f of ev.fragments) assert.ok(plain.includes(f.text));
function button(){
  return {addEventListener(name,fn){this[name]=fn},setAttribute(key,v){this[key]=String(v)}};
}
for(const obj of [ledger,ev]){
  const buttons=[button(),button()],reset=button(),output={};
  const root={querySelectorAll(){return buttons},querySelector(s){return s==='.xp-output'?output:reset}};
  const before=JSON.stringify(obj);
  seen.get(obj.kind).mount(root,obj,esc);
  buttons[1].click();
  assert.equal(buttons[0]['aria-pressed'],'false');
  assert.equal(buttons[1]['aria-pressed'],'true');
  if(obj.kind==='ledger'){
    assert.match(output.innerHTML,/1,800/);
    assert.match(output.innerHTML,/贷方余额/);
    assert.match(output.innerHTML,/形成应付货款/);
  }else{
    for(const key of ['principle','reason','limit'])assert.ok(output.innerHTML.includes(obj.fragments[1][key]));
  }
  reset.click();
  assert.equal(buttons[0]['aria-pressed'],'true');
  assert.equal(buttons[1]['aria-pressed'],'false');
  assert.ok(output.innerHTML.includes(obj.kind==='ledger'?'3,800':obj.fragments[0].reason));
  assert.equal(JSON.stringify(obj),before);
}
const bank=ledger.accounts[0];
bank.opening=1200;
assert.match(ledgerImpl.render(ledger,esc),/无余额/);
bank.opening=1100;
const crossed=ledgerImpl.render(ledger,esc);
assert.match(crossed,/贷方余额/);
assert.match(crossed,/方向改变/);
assert.match(crossed,/>100</);
for(const [obj,row] of [[ev,ev.fragments[0]],[ledger,ledger.cases[0]]]){
  const impl=seen.get(obj.kind);
  assert.equal(impl.valid({...obj,onclick:'bad()'}),false);
  for(const key of Object.keys(row)){
    if(typeof row[key]==='string' && !['debit','credit'].includes(key))row[key]='<img onerror="boom()">';
  }
  const rendered=impl.render(obj,esc);
  assert.ok(!rendered.includes('<img'));
  assert.ok(rendered.includes('&lt;img'));
}
"""
        subprocess.run([NODE, '-e', script, str(ROOT / 'assets/contexts.js')], check=True,
                       input=json.dumps([LEDGER, EVIDENCE]), text=True, encoding='utf-8')

    @unittest.skipUnless(NODE, 'Node needed to compare validation')
    def test_invalid_directions_amounts_and_contexts(self):
        trials = [dict(LEDGER, cases=[]), dict(EVIDENCE, fragments=[None, []])]
        for row, key, values in (
            ('cases', 'debit', ['银行存款', '不存在的科目']),
            ('cases', 'amount', [0, -1, 2.5, 10**9, True]),
            ('accounts', 'side', ['借', 'both']),
            ('accounts', 'opening', [-1, 10**9, '5000']),
            ('cases', 'event', [LEDGER['cases'][1]['event']]),
            ('fragments', 'text', [EVIDENCE['fragments'][1]['text']]),
            ('fragments', 'limit', ['  '])):
            for value in values:
                obj = copy.deepcopy(EVIDENCE if row=='fragments' else LEDGER)
                obj[row][0][key] = value
                trials.append(obj)
        for obj in trials:
            self.assertTrue(validate_context(obj), obj)
        script = r"""
const registry=new Map();
global.DTHExperiments={register:(k,v)=>registry.set(k,v)};
require(process.argv[1]);
const rows=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
console.log(JSON.stringify(rows.map(o=>registry.get(o.kind).valid(o))));
"""
        proc = subprocess.run([NODE, '-e', script, str(ROOT / 'assets/contexts.js')],
                              check=True, input=json.dumps(trials), text=True, encoding='utf-8', capture_output=True)
        self.assertEqual(json.loads(proc.stdout), [False]*len(trials))


if __name__ == '__main__':
    unittest.main()
