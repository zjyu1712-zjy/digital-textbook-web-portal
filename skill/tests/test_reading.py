"""Tests on real inputs. Supplements must never satisfy body or question coverage."""
import copy,json,sys,unittest,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import pipeline as p

class ReadingTests(unittest.TestCase):
    def setUp(self):
        self.d=p.read(ROOT/'tests/fixtures/general.json')
        self.s=self.d['chapters'][0]['sections'][0]
        self.inv=p.read(ROOT/'tests/fixtures/inventory.json')
        self.t=self.s['teaching']={'origin':'ai','question':'先看什么？','lead':'观察代号和日期。','terms':[{'label':'代号','meaning':'连接实物和记录。'}]}
    def test_no_coverage_substitution(self):
        self.s['blocks']=[]
        self.assertIn(self.s['id']+': title without body',p.validate(self.d,self.inv))
    def test_no_question_substitution(self):
        self.d['questions'][0]['prompt']=[]
        self.assertIn('problem statement absent',p.validate(self.d,self.inv))
    def test_reject_unsupported_and_malformed(self):
        for key,value in [('origin','official'),('question',''),('lead',False),('unknown',1),('terms',[]),('terms',[{'label':'a'}]),('check',{'prompt':'a'}),('lab',None),('lab',{'kind':'script'}),('story',{}),('terms',self.t['terms']*2)]:
            with self.subTest(key=key,value=value):
                self.s['teaching']={**self.t,key:value}
                self.assertTrue(any('teaching' in x for x in p.validate(self.d,self.inv)))
    def test_invalid_widget_blocks_partial_build_too(self):
        self.t['lab']={'kind':'ratio','base':20,'current':103}
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'preview.html'
            with self.assertRaisesRegex(ValueError,'teaching'):
                p.build(self.d,self.inv,path,tmp,allow_incomplete=True)
            self.assertFalse(path.exists())
    def test_story_math_goes_through_local_strict_renderer(self):
        self.t['story']={'kind':'steps','title':'验证','steps':[
            {'title':'一次','text':'例子','tex':r'\notARealCommand','why':'占位'},
            {'title':'二次','text':'例子','why':'占位'}]}
        self.assertIn(r'\notARealCommand',list(p.math_expressions(self.d)))
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError,'formula validation failed'):
                p.build(self.d,self.inv,Path(tmp)/'bad.html',tmp)
    def test_tones_are_explicit(self):
        self.s['blocks'][0]['tone']='dangerous'
        self.assertTrue(any('tone' in x for x in p.validate(self.d,self.inv)))
    def test_injection_is_data_only(self):
        payload='</script><script>window.unexpected=true</script>'
        self.t['question']=payload
        self.assertEqual(p.validate(self.d,self.inv),[])
        with tempfile.TemporaryDirectory() as tmp:
            dest=Path(tmp)/'x.html'
            p.build(self.d,self.inv,dest,tmp)
            self.assertNotIn(payload,dest.read_text(encoding='utf-8'))
            self.assertEqual(p.inspect_html(dest),[])
    def test_teaching_changes_invalidate_review_and_checkpoint(self):
        d=p.read(ROOT/'tests/fixtures/preparation.json')
        inv=p.read(ROOT/'tests/fixtures/preparation-inventory.json')
        self.assertFalse(p.validate(d,inv))
        before=p.checkpoint(d)
        d['chapters'][0]['sections'][0]['teaching']=self.t
        self.assertTrue(p.audit_reviews(d,inv)['errors'])
        self.assertEqual(p.changed(before,p.checkpoint(d)),['c1'])
