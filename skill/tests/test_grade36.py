"""A plausible sum cannot certify the wrong weights or the wrong groups."""
import unittest
from test_grade33 import gp, formula, example


def check(expr, result):
    d=formula(expr)
    d['sourceIntegrity']['profile']='3.6'
    row=gp.grade_report(d)['stepReview'][0]
    d['calculationReviews']={row['key']:dict(targetId='k',sourceId='book',locator='第1页',
        expression=row['expression'],method='根据原题核实各组加权过程',result=result,status='verified',issues=[])}
    return gp.grade_report(d)


def weighted(expansion='(2*10+8*20)/(2+8)'):
    d=example()
    d['sourceIntegrity']['profile']='3.6'
    q=d['questions'][0]
    q['prompt'][0]['text']='甲组2人，均分10分。乙组8人，均分20分。计算两组合并均分。'
    q['grading']['rules'][0]['expected']=18
    q['parts'][0]['fields'][0]['label']='均分（分）'
    text=expansion+'=18分。'
    q['answer']['blocks'][0]['text']=text
    d['partSolutions']['q-mean']['a']['conclusion']['quote']=text
    d['gradeProofs']['q-mean']['mean']=dict(quote='=18分',wrong='15',
        compute=dict(op='weightedMean',tokens=['2','10','8','20'],indices=[0,1,2,3]),
        inputs=dict(positions=[0,1,2,3],unit='分',basis='按组绑定人数和组内平均分后合并',
                    groups=[dict(name='甲组',weight=0,value=1),dict(name='乙组',weight=2,value=3)],exclude={}))
    return d


class Weighted36(unittest.TestCase):
    def test_divisor_is_weight_sum(self):
        for n,value,ok in [(10,18,True),(9,20,False),(2,90,False),(30,6,False)]:
            with self.subTest(n=n):
                r=check(r'\bar{x}=(2*10+8*20)/'+str(n),'加权等式中人数为二和八，平均值为'+str(value)+'。')
                self.assertEqual((r['status'],r['reviewedSteps'],r['checkedSteps']),
                                 ('pass' if ok else 'needs-review',int(ok),0))

    def test_sources_orientation_and_denominator_terms(self):
        note='甲乙两组人数依次为2人、8人，组均分依次为10分、20分，加权平均值为18。'
        for e,ok in [(r'\frac{2\times10+8\times20}{2+8}',True),
                      ('(10*2+20*8)/10',True), ('(2*10+20*8)/10',True),
                      ('(2*10+8*20)/(1+9)',False), ('(2*14+8*19)/10',False)]:
            with self.subTest(e=e):
                self.assertEqual(check('加权平均数='+e,note)['status']=='pass',ok)
        for n in ['人数为三和七，结论平均值为18。','核算分母与原始人数，平均值为18。',
                  '人数为2和8，分母为2，平均值为18。','人数为2和8，平均值为19。']:
            self.assertEqual(check(r'\bar x=(2*10+8*20)/10',n)['status'],'needs-review',n)

    def test_weights_are_not_inferred_from_final_value(self):
        self.assertEqual(check(r'\bar x=(1*10+1*20)/2','等权人数为1和1，平均值为15。')['status'],'pass')
        self.assertEqual(check(r'\bar x=(2*10+8*20)/30','加权人数为2和8，平均值为6。')['status'],'needs-review')
        self.assertEqual(check(r'\bar x=(0.2*10+0.8*20)/1','组权重为0.2和0.8，平均值为18。')['status'],'pass')

    def test_bound_inputs_and_earlier_steps(self):
        for expansion,ok in [('(2*10+8*20)/(2+8)',True),('(20*8+10*2)/10',True),
                             ('(2*14+8*19)/10',False),('(2*10+8*20)/(4+6)',False),
                             ('(2*14+8*19)=180。180/10',False),('180/10',False)]:
            with self.subTest(expansion=expansion):
                r=gp.grade_report(weighted(expansion))
                self.assertEqual((r['status'],r['recomputed']),('pass' if ok else 'fail',int(ok)),r)
        for field,val in [('name','乙组'),('weight',1),('value',3)]:
            d=weighted()
            d['gradeProofs']['q-mean']['mean']['inputs']['groups'][0][field]=val
            self.assertEqual(gp.grade_report(d)['status'],'fail')
        d=weighted()
        d['questions'][0]['prompt'][0]['text']=d['questions'][0]['prompt'][0]['text'].replace('20分','20秒')
        self.assertEqual(gp.grade_report(d)['status'],'fail')

    def test_shortcuts_need_group_evidence(self):
        for expr in ['180/2','2*10+8*20','180/10','(2*10+8*20)/10']:
            note='原始人数为2和8，最终平均值为'+{'180/2':'90','2*10+8*20':'180'}.get(expr,'18')+'。'
            self.assertEqual(check('加权均值='+expr,note)['status']=='pass',expr.startswith('('))
        for note in ('人数为2和8，组均值分别为14和19，平均值为18。','人数为2和8，分母为4+6，平均值为18。'):
            self.assertEqual(check('加权均值=(2*10+8*20)/10',note)['status'],'needs-review')

    def test_earlier_false_expansion_cannot_hide_behind_right_result(self):
        for earlier in ['(2*14+8*19)=180。','(10+8+162)=180。','(1+9)=10。']:
            r=gp.grade_report(weighted(earlier+'(2*10+8*20)/(2+8)'))
            self.assertEqual(r['status'],'fail')
        self.assertEqual(gp.grade_report(weighted('2*10+8*20=180。180/10'))['status'],'pass')

    def test_explicit_weights_also_apply_to_named_values(self):
        for lhs in ('加权平均值','x','均值',r'\bar{x}'):
            note='人数为2和8，组均值为10和20，加权平均值为18。'
            self.assertEqual(check(lhs+'=(2*10+8*20)/10',note)['status'],'pass')
            note='人数为2和8，加权平均值为90。'
            self.assertEqual(check(lhs+'=(2*10+8*20)/2',note)['status'],'needs-review')

    def test_three_groups_exact_fraction_and_zero_weight(self):
        for weights,expected in [('0、3、7',17),('0、5、5',15)]:
            expr='(0*50+'+weights[2]+'*10+'+weights[4]+'*20)/10'
            self.assertEqual(check('均值='+expr,'人数为'+weights+'，平均值为'+str(expected)+'。')['status'],'pass')
        self.assertEqual(check('均值=(1*10+1*20)/2','人数为−1、3，平均值为15。')['status'],'needs-review')
        self.assertEqual(check('均值=(2*10+8*20)/(2+8)','权重依次是2和8，组均分为10和20，结果为18。')['status'],'pass')

    def test_explicit_weighted_arithmetic_is_not_just_a_numeric_equality(self):
        for label in ('加权平均','加权平均分','加权均分','加权平均数'):
            for op in ('=','为'):
                with self.subTest(label=label,op=op):
                    for den,val,ok in [(2,90,False),(10,18,True),(30,6,False)]:
                        suffix=('='+str(val)) if op=='为' else ''
                        expr=label+op+'(2*10+8*20)/'+str(den)+suffix
                        r=check(expr,'按原题人数为2和8，平均值为'+str(val)+'。')
                        self.assertEqual(r['status']=='pass',ok,r)
