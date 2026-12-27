"""No student data. Compare changed, weak and unrelated review evidence."""
import json, sys, unittest
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import independent_audit as audit, incremental as inc, chapter_status, pipeline
class Checks(unittest.TestCase):
    def setUp(self):
        self.d,self.i=[json.loads((ROOT/'examples'/('demo-'+k+'.json')).read_bytes()) for k in ('course','inventory')]

    def test_vague_reviews_fail(self):
        s=self.d['independentReview']
        for row in s['records']:row['evidence']='已核对'
        self.assertFalse(audit.audit_independent(self.d,self.i)['complete'])

    def test_review_matches_actual_passage(self):
        row=self.d['independentReview']['records'][0]
        row['comparisons'][0]['quote']='这一段在任何位置都不存在'
        self.assertFalse(audit.audit_independent(self.d,self.i)['complete'])

    def test_every_point_requires_comparison(self):
        rows=self.d['independentReview']['records']
        row=next(x for x in rows if x['sampleId']=='i3')
        last=row['comparisons'].pop()
        self.assertFalse(audit.audit_independent(self.d,self.i)['complete'])
        row['comparisons'].append(dict(last,provenance='textbook'))
        self.assertFalse(audit.audit_independent(self.d,self.i)['complete'])

    def test_review_change_expires_prior_evidence(self):
        c,i=self.d,self.i
        r=next(x for x in c['calculationReviews'].values() if '{3000}' in x['expression'])
        prior=pipeline.checkpoint(c)
        steps=inc.review_checkpoint(c,i)
        r['result']='按同样的三次测量代入计算，平均数为 900 毫米。'
        changed=inc.review_delta(steps,inc.review_checkpoint(c,i))
        self.assertEqual(pipeline.changed(prior,pipeline.checkpoint(c)),['ch2'])
        self.assertTrue(changed['targets'])
        self.assertLess(len(changed['chapters']),len(c['chapters']))
        self.assertFalse(audit.audit_independent(c,i)['complete'])
        self.assertTrue(pipeline.validate(c,i,strict_integrity=True,require_profile=c['sourceIntegrity']['profile']))

    def test_rule_files_invalidate_checks(self):
        digest=chapter_status.renderer_fingerprint()
        raw=Path.read_bytes
        for name in ('sources33.py','visual33.py','steps33.py','sources34.py','visual34.py','steps34.py'):
            with self.subTest(name=name),patch.object(Path,'read_bytes',lambda p:raw(p)+(b'# changed' if p.name==name else b'')):
                self.assertNotEqual(digest,chapter_status.renderer_fingerprint())
