"""Each prompt is a separate training stream, never coverage for a source item."""
from pathlib import Path
import copy, json, sys, tempfile, unittest
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import pipeline as p
import active_learning as a


class RecallItems(unittest.TestCase):
    def setUp(self):
        self.d=p.read(ROOT/'examples/demo-course.json')
        self.d.pop('chapterChecks',None)
        self.inv=p.read(ROOT/'examples/demo-inventory.json')
        self.s=self.d['chapters'][0]['sections'][0]
        self.one={'id':'one','version':'1','sectionId':'k1','pointId':'label-fields',
                  'sourceRefs':self.s['sourceRefs'][:1],'prompt':'哪一项便于联系核查？','reason':'观察者。'}
        self.two=dict(self.one,id='two',prompt='标签缺失怎么处理？',reason='标为缺失，回查原始记录。',prerequisites=['one'])
        self.d['recallItems']=[self.one,self.two]
        self.bind()

    def bind(self):
        b=a.bindings(self.d)
        for r in self.d['recallItems']:
            r['review']=dict(reviewer='test only',evidence='synthetic',fingerprint=b['@'+r['id']])

    def test_compatible(self):
        old=copy.deepcopy(self.d)
        old.pop('recallItems')
        self.assertFalse(p.validate(self.d,self.inv))
        a.prepare(old);a.prepare(self.d)
        self.assertEqual(old['activeVersions'],self.d['activeVersions'])
        self.assertEqual(old['questions'],self.d['questions'])

    def test_bad_locator(self):
        self.two['sourceRefs']=[{'sourceId':'s1','locator':'not present'}]
        self.assertIn('sourceRefs',' '.join(a.validate(self.d)))

    def test_no_fake_target(self):
        self.one['pointId']='mean-count'
        self.assertIn('pointId',' '.join(a.validate(self.d)))

    def test_invalid_id(self):
        for bad in ('two','../x','__proto__'):
            self.one['id']=bad
            self.assertIn('item id',' '.join(a.validate(self.d)))

    def test_unknown_prerequisite(self):
        self.two['prerequisites']=['mistyped']
        self.assertIn('prerequisite',' '.join(a.validate(self.d)))

    def test_cyclic_prerequisite(self):
        self.one['prerequisites']=['two']
        self.assertIn('cycle',' '.join(a.validate(self.d)))

    def test_stale_own_revision(self):
        old=a.bindings(self.d)
        self.two['reason']='标为缺失并核查。'
        now=a.bindings(self.d)
        self.assertEqual(now['@one'],old['@one'])
        self.assertNotEqual(now['@two'],old['@two'])
        self.assertIn('review',' '.join(a.validate(self.d)))

    def test_checkpoint_formula(self):
        old=p.checkpoint(self.d)
        self.one['prompt']='编号 $x$ 表示什么？'
        self.assertIn('x',a.formulas(self.d))
        self.assertEqual(p.changed(old,p.checkpoint(self.d)),['ch1'])

    def test_disallow_incomplete_bypass(self):
        self.two['review']['fingerprint']='no'
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError,'recallItems'):
                p.build(self.d,self.inv,Path(tmp)/'bad.html',tmp,True)

    def test_invalid_without_legacy_active(self):
        self.d.pop('active',None)
        for change in [dict(hints=['']),dict(prompt=self.one['reason']),dict(run='unsupported'),dict(reason='bad $tex')]:
            with self.subTest(change=change):
                x=copy.deepcopy(self.d)
                x['recallItems'][0].update(change)
                self.assertTrue(a.validate(x))
