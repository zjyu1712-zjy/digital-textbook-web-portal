"""Independent content checks for a small guided comparison, not a new exercise."""
import sys, unittest, copy
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import pipeline, deep_reading

class Coach28(unittest.TestCase):
    def setUp(self):
        self.d=pipeline.read(ROOT/'tests/fixtures/general.json')
        s=self.d['chapters'][0]['sections'][0]
        q=next(q for q in self.d['questions'] if s['id'] in q['knowledgeIds'])
        self.c={'prompt':'缺少日期，先看哪里？','choices':[
            {'label':'相邻日期','why':'相邻的标本可能来自另一批。','fits':False},
            {'label':'采集笔记','why':'原始记录有可追溯的日期。','fits':True}],
            'steps':['用编号找到原始记录。','核对日期和观察者。'],
            'boundary':'找不到时，明确记为缺失。','practiceId':q['id']}
        self.g={'origin':'ai','sourceRefs':s['sourceRefs'][:1],'title':'缺项','coach':self.c,
                'layers':[{'kind':'condition','text':'不要猜测。'}]}
        self.d['deepReading']={s['id']:self.g}
        self.refresh()
    def refresh(self):
        self.g['review']={'reviewer':'fixture','evidence':'对照自编标签原文',
                          'fingerprint':next(iter(deep_reading.fingerprints(self.d).values()))}
    def test_explanation_is_bound_and_optional(self):
        self.assertEqual(deep_reading.validate(self.d),[])
        self.c['steps'][0]='先改掉日期。'
        self.assertIn('stale',str(deep_reading.validate(self.d)))
        self.g.pop('coach')
        self.refresh()
        self.assertEqual(deep_reading.validate(self.d),[])
    def test_rejects_invalid_choices_steps_and_unrelated_target(self):
        for key,val in [('practiceId','absent'),('choices',[]),('choices',[self.c['choices'][0]]*2),
                        ('steps',['通用回答','通用回答']),('boundary',''),('html','<iframe>')]:
            with self.subTest(key=key):
                self.g['coach']={**self.c,key:val}
                self.refresh()
                self.assertIn('coach',str(deep_reading.validate(self.d)))
    def test_no_answer_reuse_without_rechecking(self):
        q=next(q for q in self.d['questions'] if q['id']==self.c['practiceId'])
        q['answer']['version']='another'
        self.assertIn('stale',str(deep_reading.validate(self.d)))
    def test_demo_guides_link_to_actual_questions(self):
        for name,n in [('examples/demo-course.json',2),('tests/fixtures/preparation.json',2),('examples/subjects-course.json',5)]:
            d=pipeline.read(ROOT/name)
            self.assertEqual(sum('coach' in g for g in d['deepReading'].values()),n)
            self.assertFalse(deep_reading.validate(d))
