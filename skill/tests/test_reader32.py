"""The explanation must remain bound to its own lesson, condition and exercise."""
import copy, unittest
from test_reader30 import dr, sample

def case():
    return dict(prompt='假设产能已经用满，同样的投资会带来相同的增量吗？',fixed='假设居民愿意将新增收入的四分之三用于消费。',
                change='只把闲置产能改为产能已满。',reason='订单增加后工厂无法照单增产，下一轮收入也就不能沿用原值。',
                boundary='还需要知道供给和价格的反应才能确定产出。',practiceId='q-models')

class ChangeCase(unittest.TestCase):
    def setUp(self):
        self.d,_=sample()
        self.g=self.d['deepReading']['s-models']
        self.g['changeCase']=case()
    def inspect(self):
        self.g['review']['fingerprint']=dr.fingerprints(self.d)['s-models']
        return dr.validate(self.d)
    def test_related_question_change_invalidates(self):
        self.assertEqual(self.inspect(),[])
        next(q for q in self.d['questions'] if q['id']=='q-models')['version']='revised'
        self.assertIn('stale',str(dr.validate(self.d)))
    def test_misdirected_or_incomplete_case(self):
        for edit in ({'practiceId':'q-math'},{'change':'略'},{'fixed':case()['change']},{'reason':None},
                     {'boundary':'待补材料'},{'boundary':self.g['layers'][0]['text']}):
            with self.subTest(edit=edit):
                self.g['changeCase']={**case(),**edit}
                self.assertIn('changeCase',str(self.inspect()))
    def test_mixed_feedback_does_not_target_correct_or_subjective(self):
        import json
        from pathlib import Path
        d=json.loads((Path(__file__).resolve().parents[1]/'examples/demo-course.json').read_text(encoding='utf-8'))
        questions={q['id']:q for q in d['questions']}
        m=dict(questionId='q-mixed',fieldId='n',value='750')
        self.assertTrue(dr._why_match('k-mean',m,questions))
        for edit in ({'value':'1000'},{'fieldId':'why'},{'fieldId':'c','value':'0'}):
            self.assertFalse(dr._why_match('k-mean',{**m,**edit},questions))

    def test_substantive_change_to_exclusion_requires_review(self):
        from test_sources32 import fixture, exclude, si
        d,i=fixture('正文。\n第 5 页')
        ev=i['pageEvidence'][0]
        row=ev['paragraphs'][1]
        exclude(row)
        row['exclusionReview']='对照页码的位置，正文与此行互相独立。'
        row['exclusionDigest']=si.exclusion_fingerprint(ev,row)
        self.assertEqual(si.report_integrity(d,i)['status'],'pass')
        row['excludedReason']+='（另含公式的条件限制）'
        self.assertEqual(si.report_integrity(d,i)['status'],'fail')
