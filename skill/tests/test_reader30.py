"""Use only public fixtures. These tests never mark a real review as complete."""
import copy,sys,json,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import deep_reading as dr, incremental as inc, pipeline

def sample():
    return tuple(json.loads((ROOT/'examples'/('subjects-'+name+'.json')).read_text(encoding='utf-8')) for name in ['course','inventory'])

class Focus(unittest.TestCase):
    def setUp(self):
        self.d,self.i=sample()
        self.d['sourceIntegrity']['profile']='3.0'
        self.before=inc.review_checkpoint(self.d,self.i)

    def changes(self):
        return inc.review_delta(self.before,inc.review_checkpoint(self.d,self.i))

    def test_source_container_change_requires_reconciliation_not_every_lesson(self):
        ev=self.i['pageEvidence'][0]
        self.d['sources'][0]['sha256']=ev['sha256']='d'*64
        ev['scanDigest']='e'*64
        diff=self.changes()
        self.assertTrue(diff['reconcileSources'])
        self.assertFalse(diff['targets'])
        self.assertTrue(diff['unresolvedSources'])

    def test_one_changed_paragraph_does_not_expire_unrelated_subjects(self):
        ev=self.i['pageEvidence'][0]
        self.d['sources'][0]['sha256']=ev['sha256']='c'*64
        ev['pages'][0]['sha256']='6'*64
        ev['scanDigest']='1'*64
        next(p for p in ev['paragraphs'] if p.get('targetId')=='s-models')['sha256']='2'*64
        diff=self.changes()
        self.assertEqual(diff['chapters'],['models'])
        self.assertIn('q-models',diff['targets'])
        self.assertTrue(diff['reconcileSources'])
        self.assertEqual(diff['changedPages'],['src/1'])

    def test_transfer_is_scoped_and_cannot_invent_training(self):
        self.d['transferKinds']={'q-math':{'new-t':'combined','not-a-variant':'method'}}
        self.assertIn('transferKinds',str(pipeline.validate(self.d,self.i)))
        self.assertIn('q-math',self.changes()['targets'])
        self.d['transferKinds']={'q-math':{'new-t':'combined'}}
        self.assertIn('transferKinds',str(pipeline.validate(self.d,self.i)))
        self.d['transferKinds']={'q-math':{'new-t':'numbers'}}
        self.assertNotIn('transferKinds',str(pipeline.validate(self.d,self.i)))

    def test_guide_needs_reason_and_counterexample(self):
        g=self.d['deepReading']['s-models']
        g['bridge']=dict(question='为什么？',intuition='略',reason='略',contrast='略',check='略')
        g['review']['fingerprint']=dr.fingerprints(self.d)['s-models']
        self.assertIn('bridge',str(dr.validate(self.d)))
        g['bridge']=dict(question='为什么投资会带动消费？',intuition='新增订单带来了新的收入。',reason='居民会将新增收入的一部分用于消费。',contrast='边际消费倾向为零时不再发生后续消费。',check='价格固定且有余力时，逐轮相加，与均衡式对照。')
        g['review']['fingerprint']=dr.fingerprints(self.d)['s-models']
        self.assertEqual(dr.validate(self.d),[])
        g['bridge']['reason']='把原因换成错误说明。'
        self.assertIn('stale',str(dr.validate(self.d)))
