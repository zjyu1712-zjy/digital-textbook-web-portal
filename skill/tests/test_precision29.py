"""Counterexamples for exact marking and incremental review. No learner data."""
import copy, json, sys, unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import pipeline
from review_audit import review_fingerprint
from independent_audit import audit_independent

class Precision(unittest.TestCase):
    def setUp(self):
        self.d=pipeline.read(ROOT/'examples/demo-course.json')
        self.inv=pipeline.read(ROOT/'examples/demo-inventory.json')
        self.mean=next(q for q in self.d['questions'] if q['id']=='q-mean')

    def test_wrong_rule_distinguished_from_stale_review(self):
        self.mean['grading']['rules'][0]['expected']=999
        errors=pipeline.validate(self.d,self.inv)
        self.assertTrue(any('q-mean/mean' in err and '判分值' in err for err in errors),errors)

    def test_metadata_only_does_not_expire_teaching(self):
        self.inv['pageEvidence'][0]['paragraphs'][0]['excludedReason']+='（补充排版说明）'
        self.assertEqual(pipeline.validate(self.d,self.inv),[])
        self.assertEqual(audit_independent(self.d,self.inv)['status'],'sampled-pass')

    def test_recompute_even_when_two_wrong_values_agree(self):
        self.mean['grading']['rules'][0]['expected']=999
        self.mean['answer']['blocks'][0]['text']='(800+1000+1200)/3=999毫米。'
        self.d['partSolutions']['q-mean']['a']['conclusion']['quote']=self.mean['answer']['blocks'][0]['text']
        self.d['gradeProofs']['q-mean']['mean']['quote']='=999毫米'
        self.assertIn('复算',str(pipeline.validate(self.d,self.inv)))

    def test_choice_and_rule(self):
        next(q for q in self.d['questions'] if q['id']=='q-count')['grading']['rules'][0]['expected']='b'
        self.assertIn('q-count/count',str(pipeline.validate(self.d,self.inv)))

    def test_no_substring_or_negated_choice(self):
        q=next(q for q in self.d['questions'] if q['id']=='q-count')
        q['parts'][0]['fields'][0]['options'][0]['label']='能'
        for text,proof in [('不能','不能'),('不能','能'),('答案为 a、b','答案为 a'),('答案为 a、b','答案为 a、b')]:
            q['answer']['blocks'][0]['text']=text
            self.d['partSolutions']['q-count']['a']['conclusion']['quote']=text
            self.d['gradeProofs']['q-count']['count']['quote']=proof
            with self.subTest(text=text,proof=proof):
                self.assertEqual(pipeline.grade_report(self.d)['status'],'fail')

    def test_missing_evidence(self):
        del self.d['gradeProofs']['q-mean']
        self.assertIn('q-mean/mean',str(pipeline.validate(self.d,self.inv)))

    def test_local_review_and_global_identity(self):
        def state():
            return pipeline.review_checkpoint(self.d,self.inv)
        before=state()
        self.mean['answer']['blocks'][0]['text']+='有改动'
        after=state()
        delta=pipeline.review_delta(before,after)
        self.assertIn('q-mean',delta['targets'])
        self.assertNotIn('k1',delta['targets'])
        self.assertFalse(delta['reconcileSources'])
        self.assertIn('ch2',delta['chapters'])
        self.assertNotIn('ch1',delta['chapters'])
        self.d['sources'][0]['sha256']='a'*64
        self.assertTrue(pipeline.review_delta(after,state())['reconcileSources'])

    def test_scope_and_coverage_do_not_disappear(self):
        fp=lambda:review_fingerprint(self.d,self.inv,['k1'])
        before=fp()
        p=next(p for p in self.inv['pageEvidence'][0]['paragraphs'] if p.get('targetId')=='k1')
        p['blocks']=[4]
        self.assertNotEqual(before,fp())
        self.assertTrue(pipeline.validate(self.d,self.inv))

    def test_legacy_grading_not_reinterpreted(self):
        self.d['sourceIntegrity']['profile']='2.8'
        self.d.pop('gradeProofs',None)
        self.assertEqual(pipeline.grade_report(self.d)['status'],'not-configured')
