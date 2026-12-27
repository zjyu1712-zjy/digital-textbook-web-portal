"""Calculation probes use synthetic data with intentionally identical means."""
import unittest
import test_grade33 as prior
import test_grade34 as old
from test_grade34 import gp

def report(result, expr=r'\bar{x}=\frac{800+1000+1200}{3}', method='逐项代回原页数据'):
    d=old.model(expr)
    d['sourceIntegrity']['profile']='3.5'
    row=gp.grade_report(d)['stepReview'][0]
    d['calculationReviews']={row['key']:dict(targetId='k',sourceId='book',locator='第1页',
         expression=row['expression'],method=method,result=result,status='verified',issues=[])}
    return gp.grade_report(d)

class Readings(unittest.TestCase):
    def test_distinct_same_mean(self):
        for values in ('700,1000,1300 毫米','700 毫米、1000 毫米、1300 毫米','700，1000 和 1300 毫米',
                       '700、1000、1300 毫米','700 1000 1300 毫米','1000,1000,1000 毫米','700、1000、1300、0 毫米'):
            with self.subTest(values=values):
                r=report('原始读数为 '+values+'。逐笔复算，均值为 1000 毫米。')
                self.assertEqual((r['status'],r['reviewedSteps']),('needs-review',0))

    def test_exact_readings_and_conversions(self):
        for values in ('800、1000、1200 毫米','800,1000,1200 毫米','800 mm, 100 cm, 1.2 m',
                       '800、1,000、1,200 毫米','0.8 米、100 厘米和 1200 毫米','８００、１０００、１２００ 毫米'):
            with self.subTest(values=values):
                r=report('原始数据为 '+values+'。逐笔复算，均值为 1000 毫米。',r'\bar{x}=\frac{800+1000+1200}{3}毫米')
                self.assertEqual((r['status'],r['reviewedSteps']),('pass',1),r)
    def test_wrong_dimensions_and_counts(self):
        for values in ('800米、1000米、1200米','800、1000、1200 千克','800米、1000毫升、1200厘米',
                       '800、1000、1200、1200 毫米','800、1000、若干 毫米'):
            with self.subTest(values=values):
                r=report('原始数据为 '+values+'。计算可得均值为 1000 毫米。')
                self.assertEqual(r['status'],'needs-review')
    def test_method_and_result_both_checked(self):
        self.assertEqual(report('计算所得均值为1000毫米。',method='原始观测值为700,1000,1300毫米。')['status'],'needs-review')
    def test_ambiguous_grouping(self):
        self.assertEqual(report('原始读数为100,200,300 毫米。复核的均值为200毫米。',r'\bar{x}=(100+200+300)/3')['status'],'needs-review')
        self.assertEqual(report('原始读数为100, 200, 300 毫米。复核的均值为200毫米。',r'\bar{x}=(100+200+300)/3')['status'],'pass')
    def test_repeated_values_counted(self):
        for values,ok in [('1、1、4',True),('1、4',False),('2、2、2',False)]:
            self.assertEqual(report('原始读数为'+values+'。核对后均值为2。',r'\bar{x}=(1+1+4)/3')['status']=='pass',ok)
    def test_unchanged_old_books(self):
        old_d=old.reviewed(r'\bar{x}=(800+1000+1200)/3','原始读数为800、1000、1200毫米。复算均值1000毫米。')
        self.assertEqual(gp.grade_report(old_d)['status'],'pass')
        old_d['sourceIntegrity']['profile']='3.5'
        self.assertEqual(gp.grade_report(old_d)['staleReviews'],1)
    def test_answer_prose_checked_against_prompt(self):
        for values,ok in [('800,1000,1200 毫米',True),('700,1000,1300 毫米',False)]:
            d=prior.example()
            d['sourceIntegrity']['profile']='3.5'
            blocks=d['questions'][0]['answer']['blocks']
            row=d['partSolutions']['q-mean']['a']
            blocks[:]=[dict(type='paragraph',text='原始读数为'+values+'。'),dict(type='paragraph',text='(800+1000+1200)/3=1000毫米。')]
            row.update(blocks=[0,1],conclusion=dict(block=1,quote=blocks[1]['text']))
            r=gp.grade_report(d)
            self.assertEqual(r['status']=='pass',ok,r)

    def test_denominator_and_order(self):
        self.assertEqual(report('原始数据为800、1000、1200毫米。最终均值为1500毫米。',
                                r'\bar{x}=(800+1000+1200)/2')['status'],'needs-review')
        self.assertEqual(report('原始读数依次为 1000、800、1200 毫米。复核均值为 1000 毫米。')['status'],'needs-review')
        self.assertEqual(report('原始读数依次为 800、1000、1200 毫米。复核均值为 1000 毫米。')['status'],'pass')
        self.assertEqual(report('原始数据都是 700、1000、1300 毫米。最终均值为1000毫米。')['status'],'needs-review')
        self.assertEqual(report('原始数据为800 毫米、1000、1200。最终均值为1000毫米。')['status'],'needs-review')
    def test_alternative_equations_and_units(self):
        for txt,ok in [('原始读数为 800+1000+1200=3000。',True),('原始数据为700+1000+1300=3000。',False),
                       ('800 毫米+1000 毫米+1200 毫米=3000 毫米。',True),
                       ('700 毫米+1000 毫米+1300 毫米=3000 毫米。',False)]:
            with self.subTest(txt=txt):
                self.assertEqual(report(txt+'复核后均值为1000毫米。')['status']=='pass',ok)
    def test_denominator_and_subtotal_in_prose(self):
        for text,ok in [('总和 3000 毫米，除以三',True),('总和为 3 米，分母等于3',True),
                        ('原始三次的总和是 2000 毫米',False),('总和为 3 秒',False),
                        ('除以四',False),('有效样本量为4',False),('分母为 2',False)]:
            with self.subTest(text=text):
                self.assertEqual(report(text+'，逐笔复核后均值为1000毫米。')['status']=='pass',ok)
    def test_frequency_weights(self):
        for n,ok in [(10,True),(9,False)]:
            r=report('加权等式中人数为二和八，平均值为18。' if ok else '计算核对完毕，平均值为20。',
                     r'\bar{x}=(2*10+8*20)/'+str(n))
            self.assertEqual(r['status']=='pass',ok)
