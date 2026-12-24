"""Run against the same intake, binding and assembler as a user book."""
import sys, tempfile, unittest, copy
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import pipeline as p

MODEL={'kind':'multiplier','consumption':40,'investment':60,'mpc':75,'delta':20}

class ExperimentTests(unittest.TestCase):
    def setUp(self):
        self.d=p.read(ROOT/'tests/fixtures/general.json')
        self.i=p.read(ROOT/'tests/fixtures/inventory.json')
        self.section=self.d['chapters'][0]['sections'][0]
        self.t=self.section['teaching']=dict(origin='ai',question='投资变化有何影响？',lead='假设价格不变。',experiment=MODEL.copy())

    def test_model_boundary_and_guardrails(self):
        self.assertEqual(p.validate(self.d,self.i),[])
        self.assertEqual(p.reading_report(self.d)['sections'][0]['experiment'],'multiplier')
        for change in [{'consumption':-1},{'investment':0},{'mpc':100},{'mpc':False},{'mpc':74.5},
                       {'delta':-61},{'delta':101},{'extra':1},{'kind':'__proto__'},{'kind':[]}]:
            self.t['experiment']={**MODEL,**change}
            with self.subTest(change=change):
                self.assertTrue(any('experiment' in err for err in p.validate(self.d,self.i)))

    def test_partial_build_never_bypasses_component_schema(self):
        with tempfile.TemporaryDirectory() as tmp:
            for bad in [None,{},[],{'kind':'script'},dict(MODEL,delta='1+2')]:
                self.t['experiment']=bad
                with self.assertRaisesRegex(ValueError,'experiment'):
                    p.build(self.d,self.i,Path(tmp)/'x.html',tmp,allow_incomplete=True)

    def test_coverage_and_conflicting_interactions(self):
        self.t['lab']={'kind':'ratio','base':10,'current':50}
        self.assertTrue(any('experiment' in err for err in p.validate(self.d,self.i)))
        self.t.pop('lab')
        self.section['blocks']=[]
        self.assertIn('k1: title without body',p.validate(self.d,self.i))

    def test_binding_and_checkpoint(self):
        old=p.checkpoint(self.d)
        binding=p.chapter_binding(self.d,self.i,'ch1')
        before=copy.deepcopy(self.d)
        self.t['experiment']['mpc']=50
        self.assertNotEqual(p.chapter_binding(self.d,self.i,'ch1'),binding)
        self.assertEqual(p.changed(old,p.checkpoint(self.d)),['ch1'])
        self.assertEqual(before['questions'],self.d['questions'])

    def test_template_tokens_are_inert_in_material(self):
        import json
        hostile='@@JS@@ @@MATH_JS@@ </script><script>throw 1</script> " &'
        self.t['experiment']=dict(kind='evidence',fragments=[
            dict(text=t,principle='条件',reason='理由',limit='范围') for t in [hostile,'另一条']])
        with tempfile.TemporaryDirectory() as tmp:
            dest=Path(tmp)/'x.html'
            p.build(self.d,self.i,dest,tmp)
            html=dest.read_text(encoding='utf-8')
            self.assertNotIn('<script>throw 1</script>',html)
            course=json.loads(html.split('<script id="course-data" type="application/json">')[1].split('</script>')[0])
            self.assertEqual(course['chapters'][0]['sections'][0]['teaching']['experiment'],self.t['experiment'])
            self.assertEqual(p.inspect_html(dest),[])

    def test_only_used_subjects_inline(self):
        with tempfile.TemporaryDirectory() as tmp:
            dest=Path(tmp)/'x.html'
            p.build(self.d,self.i,dest,tmp)
            source=dest.read_text(encoding='utf-8')
            self.assertIn('xp-multiplier',source)
            self.assertEqual(p.inspect_html(dest),[])
            self.t.pop('experiment')
            p.build(self.d,self.i,dest,tmp)
            self.assertNotIn('xp-multiplier',dest.read_text(encoding='utf-8'))
