"""Independent source reverse checks and per-part answer coverage."""
import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import pipeline
from source_integrity import report_integrity, scan_pages


class SourceChecks(unittest.TestCase):
    def setUp(self):
        self.d = pipeline.read(ROOT/'tests/fixtures/general.json')
        self.i = pipeline.read(ROOT/'tests/fixtures/inventory.json')
        self.d['sourceIntegrity'] = {'required': True}
        source = self.d['sources'][0]
        raw = (ROOT/'tests/fixtures/general-source.txt').read_bytes()
        ev = scan_pages(source['id'], raw)
        source['sha256'] = ev['sha256']
        self.i['pageEvidence'] = [ev]
        ev['pages'][0]['itemIds'] = ['i1', 'i2', 'i3']
        self.ev = ev
        for c, iid, qid in zip(ev['candidates'], ['i2', 'i3'], ['ex1', 'q1']):
            c.update(sourceItemId=iid, questionId=qid)
        self.d['partSolutions'] = {
            'ex1': {'a': {'blocks': [0], 'provenance': 'original', 'sourceRefs': self.d['questions'][0]['answer']['sourceRefs'], 'status': 'ready'}},
            'q1': {p: {'blocks': [0], 'provenance': 'ai', 'status': 'ready'} for p in ('a', 'b')}}
    def report(self):
        return report_integrity(self.d, self.i)
    def test_source_matches(self):
        result = self.report()
        self.assertEqual(result['errors'], [])
        self.assertEqual(result['verifiedParts'], 3)
        self.assertEqual(result['candidates'], 2)
    def test_no_config_is_not_pass(self):
        del self.d['sourceIntegrity'], self.d['partSolutions'], self.i['pageEvidence']
        self.assertEqual(self.report()['status'], 'not-configured')
    def test_simultaneous_omission(self):
        self.d['questions'] = self.d['questions'][1:]
        del self.d['partSolutions']['ex1']
        self.i['items'].pop(1)
        self.ev['pages'][0]['itemIds'].remove('i2')
        self.d['coverage'].pop(1)
        self.assertIn('例1-1',str(self.report()['errors']))
    def test_missing_part_answer(self):
        del self.d['partSolutions']['q1']['b']
        self.assertIn('q1/b', str(self.report()['errors']))
        self.assertIn('q1/b', str(pipeline.validate(self.d, self.i)))
    def test_deleted_answer_block(self):
        self.d['questions'][1]['answer']['blocks'] = [{'type':'paragraph','text':'第一问答案。'}]
        self.d['partSolutions']['q1']['b']['blocks'] = [1]
        self.assertIn('q1/b', str(self.report()['errors']))
    def test_cross_page(self):
        raw = '例1-1 （1）说出单位。\f（2）解释原因。\n练习2 计算。'
        ev = scan_pages('a', raw.encode())
        self.assertEqual(ev['candidates'][0]['lastPage'], 2)
        self.assertEqual(ev['candidates'][0]['parts'], [1, 2])
    def test_scan_does_not_export_raw_text(self):
        ev = scan_pages('a', '例1-1 机密手稿\f练习3 私密资料'.encode())
        self.assertNotIn('机密手稿', str(ev))
        self.assertNotIn('私密资料', str(ev))
    def test_missing_page_count_and_ocr(self):
        for ev in [scan_pages('s1',b'one',count=2), scan_pages('s1','\ufffd'.encode())]:
            self.d['sources'][0]['sha256'] = ev['sha256']
            ev['pages'][0]['itemIds'] = ['i1','i2','i3']
            self.i['pageEvidence'] = [ev]
            self.assertEqual(self.report()['status'], 'fail')
    def test_jump_and_bare_number(self):
        ev=scan_pages('s1','1. 已知\n3. 分析'.encode(),numbered=True)
        self.assertEqual(len(ev['candidates']),2)
        self.assertTrue(ev['candidates'][1]['warnings'])
    def test_scan_tampering(self):
        self.ev['candidates'].pop()
        self.assertIn('重新扫描',str(self.report()['errors']))
    def test_pending_does_not_count(self):
        self.d['partSolutions']['q1']['b'].update(status='pending',reason='缺页')
        self.assertEqual(self.report()['verifiedParts'],2)
        self.assertIn('缺页', str(self.report()['errors']))
    def test_mixed_provenance(self):
        ans=self.d['questions'][1]['answer']
        ans['sourceRefs']=[{'sourceId':'s1','locator':'供测试的第1问出处'}]
        self.d['partSolutions']['q1']['a'].update(provenance='teacher',sourceRefs=ans['sourceRefs'])
        self.assertIn('整题标注',str(self.report()['errors']))
        ans['provenance']='unconfirmed'
        self.assertEqual(self.report()['errors'],[])
        del self.d['partSolutions']['q1']['a']['sourceRefs']
        self.assertIn('答案出处',str(self.report()['errors']))
    def test_strict_cannot_be_bypassed(self):
        del self.d['sourceIntegrity'], self.d['partSolutions'], self.i['pageEvidence']
        self.assertFalse(pipeline.validate(self.d,self.i))
        self.assertTrue(pipeline.validate(self.d,self.i,strict_integrity=True))
        with tempfile.TemporaryDirectory() as td:
            with self.assertRaisesRegex(ValueError,'strict source integrity'):
                pipeline.build(self.d,self.i,Path(td)/'bad.html',td,allow_incomplete=True,strict_integrity=True)
    def test_review_binding_and_snapshot(self):
        old=copy.deepcopy(self.d['questions'])
        fp=pipeline.review_fingerprint(self.d,self.i,['q1'])
        self.d['partSolutions']['q1']['a']['provenance']='unconfirmed'
        self.assertNotEqual(fp,pipeline.review_fingerprint(self.d,self.i,['q1']))
        self.assertEqual(old,self.d['questions'])
    def test_private_scan_not_shipped(self):
        self.ev['pages'][0]['checkedReason']='PRIVATE-CONTROL'
        with tempfile.TemporaryDirectory() as td:
            path=Path(td)/'ok.html'
            summary=pipeline.build(self.d,self.i,path,td,strict_integrity=True)
            self.assertEqual(summary['sourceIntegrity']['status'],'pass')
            self.assertNotIn('PRIVATE-CONTROL',path.read_text(encoding='utf-8'))
    def test_cli_preserves_previous_scan(self):
        with tempfile.TemporaryDirectory() as td:
            out=Path(td)/'observation.json'
            cmd=[sys.executable,'-B',str(ROOT/'scripts/source_integrity.py'),'--text',
                 str(ROOT/'tests/fixtures/general-source.txt'),'--source-id','s1','--scan-version','5','--count','1','--out',str(out)]
            subprocess.run(cmd,check=True,capture_output=True)
            self.assertEqual(json.loads(out.read_text(encoding='utf-8'))['scanDigest'],self.ev['scanDigest'])
            self.assertNotEqual(subprocess.run(cmd,capture_output=True).returncode,0)
