"""Counterexamples are in-memory copies of the public measurement sample."""
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
import independent_audit as audit
import pipeline


class Evidence37(unittest.TestCase):
    def setUp(self):
        self.book, self.inv = [json.loads((ROOT/'examples'/f'demo-{k}.json').read_bytes())
                               for k in ('course','inventory')]

    def mutate(self, note, sid='i8', pair=False):
        row = next(x for x in self.book['independentReview']['records'] if x['sampleId']==sid)
        if pair:
            row['comparisons'][1]['why'] = note
        else:
            row['evidence'] = note

    def blocked(self):
        state = audit.audit_independent(self.book, self.inv)
        self.assertFalse(state['complete'])
        errors = pipeline.validate(self.book,self.inv,strict_integrity=True,require_profile='3.7')
        self.assertIn('comparisons',str(errors))

    def test_review_summary_numeric_truth(self):
        for text in ['三次有效观测平均值为1500毫米，已核对单位和分母。',
                     '平均值为1000厘米，读数和题面单位均核实。',
                     '复算三次结果，原答案应为1001，题目与解答相符。',
                     '复核记录显示均值是1.5米，和原题相同。']:
            with self.subTest(text=text):
                self.mutate(text)
                self.blocked()

    def test_expressions_in_summary(self):
        for e in ['1200+1000+800=4000','3÷3=50%','2×3+5=12','(2+3)*5=26',
                  '5/0=1','20%-10%=5%','8-3=5=4','1000毫米=100厘米=2米']:
            with self.subTest(e=e):
                self.mutate('对照原件逐步复算，'+e+'，末值与题面数据一致。')
                self.blocked()

    def test_correct_scales_and_multiple_operations(self):
        for e in ['观测平均值为1米','800+1000+1200=3000','1÷4=25%','2×(3+5)=16',
                  '1000毫米=100厘米=1米','分子合计为3000毫米，三次均值为1000毫米']:
            with self.subTest(e=e):
                self.mutate('保留有效观测的毫米单位，'+e+'，并核对了原题说明。')
                self.assertTrue(audit.audit_independent(self.book,self.inv)['complete'])

    def test_wrong_value_in_why(self):
        self.mutate('解析三数相加得到3000毫米，除以3，最终数值为2000毫米，与1000毫米的原答案一致。',pair=True)
        self.blocked()

    def test_false_inference(self):
        for text,pair in [('两条记录相邻就可以证明采集日期相同，第二问结论准确。',False),
                          ('相邻样本的位置只说明相邻记录的次序，因此这两份样本一定是在同一天采集的。',True)]:
            with self.subTest(text=text):
                self.mutate(text,'i3',pair)
                self.blocked()

    def test_negative_statement_and_conditional(self):
        for s in ['相邻记录并不能证明两份样本采集日期相同，日期须回查。',
                  '相邻记录不足以说明同日采集，不能用邻行填写缺少的日期。']:
            self.mutate(s,'i3')
            self.assertTrue(audit.audit_independent(self.book,self.inv)['complete'])
