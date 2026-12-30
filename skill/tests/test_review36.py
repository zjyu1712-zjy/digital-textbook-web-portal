"""Paired source, extract and evidence controls. Never contact a model."""
import copy
import json
from pathlib import Path
import sys
import unittest

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import independent_audit as ia
import pipeline
import deep_reading as dr

class Claims(unittest.TestCase):
    def setUp(self):
        self.d,self.i=[json.loads((ROOT/'examples'/f'demo-{n}.json').read_bytes()) for n in ['course','inventory']]
        self.a=self.d['independentReview']
        self.b=self.get('i3')['comparisons'][1]

    def get(self,sid):
        return next(r for r in self.a['records'] if r['sampleId']==sid)

    def problem(self,sid='i3'):
        import review36
        sample=next(x for x in self.a['plan']['samples'] if x['sampleId']==sid)
        obs=next(x for x in self.a['sourceRead']['observations'] if x['sampleId']==sid)
        return review36.problem(sample,self.get(sid),obs,ia._context(self.d,self.i)[3],self.d)

    def test_narrower_and_wider_quote(self):
        a=self.get('i3')['comparisons'][0]
        self.b.update(quote=a['quote']+self.b['quote'],partId='a')
        self.assertTrue(self.problem())
        self.b.update(partId='b',quote='相邻记录不证明采集日期相同')
        self.assertIsNone(self.problem())

    def test_not_inferred(self):
        self.b['why']='对应相邻样本的判断，相邻记录不证明采集日期相同。'
        self.assertIsNone(self.problem())
        self.b['why']=self.b['why'].replace('不证明','证明')
        self.assertTrue(self.problem())

    def test_paraphrased_inference(self):
        self.b['why']='相邻样本的位置只说明相邻记录的次序，可以据此推出同日采集，第二问有结论也有理由。'
        self.assertTrue(self.problem())

    def test_record_pending_and_valid_percent(self):
        self.get('i8')['evidence']='三条读数的计算仍待复核，本条存在冲突。'
        self.assertTrue(self.problem('i8'))
        import review36
        for text in ['比例 5÷10=50%', '(3+5)/4=2', '三次之和减去 6÷2=3']:
            self.assertIsNone(review36._math_issue(text))

    def test_unresolved(self):
        for signal in ['存在冲突','尚未核对','需回查原页','无法确认','仍待复核']:
            self.b['why']='相邻样本与相邻记录的依据'+signal+'，请再对读。'
            self.assertTrue(self.problem(),signal)

    def test_changed_divisor(self):
        pair=self.get('i8')['comparisons'][1]
        pair['why']='解析将三数相加再除以4，得1000毫米，与原答案同值。'
        self.assertTrue(self.problem('i8'))
        pair['why']=pair['why'].replace('除以4','除以三')
        self.assertIsNone(self.problem('i8'))

    def test_review_evidence_disagrees(self):
        self.get('i8')['evidence']='(800+1000+1200)/4=1000毫米，三次有效求和，结论相符。'
        self.assertTrue(self.problem('i8'))

    def test_common_assertions(self):
        import review36
        for one,two in [('相邻记录不能推出同日采集','相邻记录可以推出同日采集'),
                        ('费用增长了10%','费用下降了10%'),('样本量至少为30','样本量至多为30'),
                        ('存款记入贷方','存款记入借方'),('样本独立是必要条件','样本独立是充分条件'),
                        ('总计达20万元','总计达20元'),('平均值是1.20米','平均值是1.20千克'),
                        ('读数为5米','读数为9米'),('产出变化量为−60亿元','产出变化量为60亿元'),
                        ('均值为15','均值为16'),('系数为0.75','系数为0.57')]:
            with self.subTest(two=two):
                self.assertTrue(review36.contradiction(one,two))
                self.assertFalse(review36.contradiction(one,one))
        for one,two in [('第一次读数为5米','第二次读数为9米'),('甲的均值为10分','乙的均值为20分'),
                        ('读数为5米','读数为500厘米'),('价格下降了5%','价格下降了5.0%')]:
            self.assertFalse(review36.contradiction(one,two))

    def test_strict_requires_valid_conclusion(self):
        self.assertEqual(self.d['sourceIntegrity']['profile'],'3.7')
        self.assertTrue(ia.audit_independent(self.d,self.i)['complete'])
        self.assertEqual(pipeline.validate(self.d,self.i,strict_integrity=True,require_profile='3.7'),[])
        self.b['why']='对应相邻样本的判断，相邻记录证明采集日期相同。'
        self.assertFalse(ia.audit_independent(self.d,self.i)['complete'])
        self.assertIn('comparisons',str(pipeline.validate(self.d,self.i,strict_integrity=True,require_profile='3.7')))

    def test_field_advice_binding(self):
        guide=self.d['deepReading']['k-mean']
        item=next(t for t in guide['whySteps'] if t.get('match',{}).get('questionId')=='q-mean')
        item['feedback']['selfCheck']='   '
        guide['review']['fingerprint']=dr.fingerprints(self.d)['k-mean']
        self.assertIn('whySteps',str(dr.validate(self.d)))

    def test_competing_guidance_for_single_field(self):
        guide=self.d['deepReading']['k-mean']
        item=next(t for t in guide['whySteps'] if t.get('match',{}).get('questionId')=='q-mean')
        twin=copy.deepcopy(item)
        twin['question']='哪一项是容易漏掉的读数？'
        twin['match']['value']='750.00'
        guide['whySteps'].append(twin)
        guide['review']['fingerprint']=dr.fingerprints(self.d)['k-mean']
        self.assertIn('whySteps',str(dr.validate(self.d)))
