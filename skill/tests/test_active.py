"""Active practice must never become a shortcut around source and answer checks."""
import copy, json, sys, tempfile, unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import pipeline as p

class ActiveTests(unittest.TestCase):
    def setUp(self):
        self.d=p.read(ROOT/'examples/subjects-course.json')
        self.i=p.read(ROOT/'examples/subjects-inventory.json')
        self.d.pop('chapterChecks',None)
        self.d['active']={'sections':{'s-math':{'version':'1','recall':{'prompt':'行列式有什么几何含义？','reason':'有向面积。'}}},
                          'questions':{'q-math':{'version':'1','steps':[{'id':'a','prompt':'先判断什么？','reason':'两列是否共线。'}],
                              'parts':{'a':'math-vector'},'variants':[{'id':'swap','kind':'condition','change':'对调列','method':'判断符号','prompt':'面积改变吗？','reason':'面积保持。'}]}}}
        self.a=self.d['active']
        self.q=self.a['questions']['q-math']
    def errors(self):return ' '.join(p.validate(self.d,self.i))
    def test_missing_review(self):self.assertIn('active review',self.errors())
    def test_foreign_target(self):
        self.a['sections']['unknown']=self.a['sections']['s-math']
        self.assertIn('active target',self.errors())
    def test_no_untrusted_script_or_unsupported_rule(self):
        self.q['steps'][0]['score']='return eval(x)'
        self.assertIn('active fields',self.errors())
    def test_no_empty_reference(self):
        self.q['steps'][0]['reason']='   '
        self.assertIn('active text',self.errors())
    def test_predict_index(self):
        self.a['sections']['s-math']['predict']={'prompt':'同向吗','choices':['甲','乙'],'correct':2,'reason':'说明'}
        self.assertIn('active choices',self.errors())
    def test_no_duplicate_variant(self):
        self.q['variants']*=2
        self.assertIn('active duplicate',self.errors())
    def test_bad_target(self):
        self.q['variants'][0].update(questionId='q-math')
        self.assertIn('active link',self.errors())
    def test_invalid_part(self):
        self.q['parts']={'nonexistent':'math-vector'}
        self.assertIn('active part',self.errors())
    def test_not_some_other_point(self):
        self.q['steps'][0]['pointId']='other'
        self.assertIn('active point',self.errors())
    def test_number_limits(self):
        for value in [True,1e100,float('nan'),'0.3']:
            self.q['steps'][0]['expected']=value
            self.assertIn('active number',self.errors())
    def test_math_audited(self):
        self.q['steps'][0]['reason']='先算 $2t-3$，再比较 $t$。'
        self.assertIn('2t-3',list(p.math_expressions(self.d)))
    def test_invalidate_per_chapter(self):
        cp=p.checkpoint(self.d);before=p.chapter_binding(self.d,self.i,'math')
        self.q['steps'][0]['reason']='与原先的两列比较'
        self.assertEqual(p.changed(cp,p.checkpoint(self.d)),['math'])
        self.assertNotEqual(before,p.chapter_binding(self.d,self.i,'math'))
    def test_no_practice_bypass(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError,'active review'):
                p.build(self.d,self.i,Path(tmp)/'x.html',tmp,True)

    def test_recheck_if_reference_changes(self):
        original=p.active_learning.bindings(self.d)
        self.d['questions'][0]['answer']['version']='revised'
        current=p.active_learning.bindings(self.d)
        self.assertNotEqual(original['q-math'],current['q-math'])
        self.assertEqual(original['s-math'],current['s-math'])
    def test_keep_training_if_only_target_id_changes(self):
        former=p.active_learning.bindings(self.d)
        self.d['questions'][0]['id']='new-math'
        self.a['questions']['new-math']=self.a['questions'].pop('q-math')
        self.assertEqual(former['q-math'],p.active_learning.bindings(self.d)['new-math'])
    def test_only_empty_groups_rejected(self):
        self.d['active']={'sections':{},'questions':{}}
        self.assertIn('invalid active configuration',self.errors())
    def test_bad_mapping_is_reported(self):
        self.d['studyPoints']=None
        self.assertIn('invalid studyPoints sections',self.errors())
