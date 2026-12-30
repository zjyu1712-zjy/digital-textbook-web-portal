"""Grade derivations from original coordinates, not just displayed totals."""
import unittest

from test_grade36 import weighted, gp, formula
from test_grade33 import example


def book(weights=('千人','万人'), expansion='(2*10+8*20)/10', expected=18):
    d=weighted()
    d['sourceIntegrity']['profile']='3.7'
    q=d['questions'][0]
    q['prompt'][0]['text']=f'甲组2{weights[0]}，均分10分。乙组8{weights[1]}，均分20分。计算两组合并均分。'
    q['grading']['rules'][0].update(expected=expected,allowFraction=True)
    text=f'{expansion}={expected}分。'
    q['answer']['blocks'][0]['text']=text
    d['partSolutions']['q-mean']['a']['conclusion']['quote']=text
    d['gradeProofs']['q-mean']['mean']['quote']=f'={expected}分'
    return d


def arithmetic(*expressions):
    d=formula(*expressions)
    d['sourceIntegrity']['profile']='3.7'
    return gp.grade_report(d)


class Scale37(unittest.TestCase):
    def test_mixed_counts_reject_plausible_average(self):
        for units in [('千人','万人'),('千人','人'),('千件','万件'),('万名','百名')]:
            report=gp.grade_report(book(units))
            self.assertEqual((report['status'],report['recomputed']),('fail',0),report)
        self.assertEqual(gp.grade_report(book(('人','人')))['status'],'pass')

    def test_exact_converted_weights_and_visible_divisor(self):
        for units in [('千人','万人'),('千名','万人'),('千件','万件')]:
            for expression,ok in [('(2000*10+80000*20)/(2000+80000)',True),
                    ('(2*10+8*20)/10=18。(2000*10+80000*20)/82000',False),
                    ('(2000*10+80000*20)/(1000+81000)',False),
                    ('2000*10+80000*20=1620000。1620000/82000',True)]:
                with self.subTest(units=units,expr=expression):
                    r=gp.grade_report(book(units,expression,'810/41'))
                    self.assertEqual((r['status'],r['recomputed']),('pass' if ok else 'fail',int(ok)),r)

    def test_invalid_unit_is_not_unitless(self):
        for units in [('船','船'),('人数桶','人数桶'),('千件','千人'),('英尺','英尺'),('','人'),('万','亿'),('人次','人')]:
            r=gp.grade_report(book(units))
            self.assertEqual((r['status'],r['recomputed']),('fail',0),units)
        for units in [('', ''),('名','人')]:
            self.assertEqual(gp.grade_report(book(units))['status'],'pass')

    def test_measurement_scale_and_unknown_inputs(self):
        for prompt,ok in [('0.8米、100厘米、1200毫米',True),('800英尺、1000英尺、1200毫米',False),
                          ('800、1000、1200毫米',True),('0.8、100厘米、1200毫米',False)]:
            d=example()
            d['sourceIntegrity']['profile']='3.7'
            q=d['questions'][0]
            q['prompt'][0]['text']=prompt+'三次有效观测的平均值是多少？单位已固定为毫米，请只填数值。'
            d['gradeProofs']['q-mean']['mean']['compute']['tokens']=gp.NUMBER.findall(prompt)
            r=gp.grade_report(d)
            self.assertEqual(r['status']=='pass',ok,r)

    def test_legacy_ordinary_case(self):
        self.assertEqual(gp.grade_report(weighted())['status'],'pass')

    def test_arithmetic_scales_and_rates(self):
        for expr in ['2千人=2000人','2千元=0.2万元','3天=72小时','2万元/人=20000元/人','5千件=5000件','3千克/小时=3000克/小时']:
            with self.subTest(expr=expr):
                r=arithmetic(expr)
                self.assertEqual((r['status'],r['checkedSteps']),('pass',1),r)
        for expr in ['3千人=3万人','2千元=2万元','2万元/人=2元/人','2万人=20000件','1天=60小时','3千人=3英尺','1%=1个百分点']:
            r=arithmetic(expr)
            self.assertNotEqual(r['status'],'pass',expr)

    def test_unit_spacing_and_fractional_counts(self):
        d=book((' 千人',' 万人'),'(2000*10+80000*20)/82000','810/41')
        self.assertEqual(gp.grade_report(d)['status'],'pass')
        d['questions'][0]['prompt'][0]['text']=d['questions'][0]['prompt'][0]['text'].replace('2 千','2.0001 千')
        d['gradeProofs']['q-mean']['mean']['compute']['tokens'][0]='2.0001'
        self.assertEqual(gp.grade_report(d)['status'],'fail')

    def test_rounded_final_only_and_mixed_amounts(self):
        for answer,ok in [(19.76,True),(19.75,False)]:
            d=book(expansion='(2000*10+80000*20)/(2000+80000)',expected=answer)
            q=d['questions'][0]
            q['grading']['rules'][0]['tolerance']=0.005
            text=q['answer']['blocks'][0]['text'].replace('=','≈')
            q['answer']['blocks'][0]['text']=text
            d['partSolutions']['q-mean']['a']['conclusion']['quote']=text
            proof=d['gradeProofs']['q-mean']['mean']
            proof['inputs']['decimals']=2
            proof['quote']='≈'+str(answer)+'分'
            r=gp.grade_report(d)
            self.assertEqual(r['recomputed'],int(ok),r)
            # Rounded relations remain in the review queue until independently read.
            self.assertEqual(r['status'],'needs-review' if ok else 'fail')

    def test_explicit_converted_intermediates(self):
        for expr in ['1万元+2千元=12000元','2小时+30分钟=150分钟','1.5千米-250米=1250米']:
            self.assertEqual(arithmetic(expr)['status'],'pass',expr)
        for expr in ['1万元+2千元=3万元','2小时+30分钟=32小时','2千人+5千件=7000人']:
            self.assertEqual(arithmetic(expr)['status'],'fail',expr)

    def test_amounts_with_mixed_scales(self):
        for n in [18,16200]:
            d=book(('人','人'),'(2*1000+8*20000)/10',n)
            q=d['questions'][0]
            q['prompt'][0]['text']='甲组2人，均值1千元。乙组8人，均值2万元。计算平均值。'
            q['parts'][0]['fields'][0]['label']='均值（元）'
            q['answer']['blocks'][0]['text']=q['answer']['blocks'][0]['text'].replace('分','元')
            d['partSolutions']['q-mean']['a']['conclusion']['quote']=q['answer']['blocks'][0]['text']
            proof=d['gradeProofs']['q-mean']['mean']
            proof['inputs']['unit']='元'
            proof['compute']['tokens']=['2','1','8','2']
            proof['quote']=f'={n}元'
            self.assertEqual(gp.grade_report(d)['status']=='pass',n==16200)

    def test_consistent_percentage_handling(self):
        self.assertEqual(arithmetic('2/4=50%')['status'],'pass')
        self.assertEqual(arithmetic('2%+3%=5个百分点')['status'],'fail')
        self.assertEqual(arithmetic('2%+3%=0.05个百分点')['status'],'fail')
        self.assertNotEqual(arithmetic('0.01*100%=1人')['status'],'pass')
        self.assertEqual(arithmetic('10%*200=20人')['status'],'pass')

    def test_equal_calendar_and_scale_readings(self):
        self.assertEqual(arithmetic('3天=72小时','1百人=100人','2千人+3万人=32000人')['checkedSteps'],3)
        self.assertEqual(arithmetic('3天=3小时','7千人+3万人=10000人')['failedSteps'],2)
