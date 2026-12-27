"""Regression pairs for displayed relations and evidence in profile 3.4."""
import unittest
from test_grade33 import gp, formula


def model(*equations):
    d=formula(*equations)
    d['sourceIntegrity']['profile']='3.4'
    return d


def reviewed(expr, result):
    d=model(expr)
    row=gp.grade_report(d)['stepReview'][0]
    d['calculationReviews']={row['key']:dict(targetId='k', sourceId='book', locator='第1页',
            expression=row['expression'],method='原始数据代入验算',result=result,status='verified',issues=[])}
    return d


class Relations34(unittest.TestCase):
    def test_comparison_regressions(self):
        for x in ('1/2>1','4≥9','2+2≠4','5<=3','3<4=5','1≥2>1',r'2\leq 1',
                  '3≠3',r'2\ne 2','10<4/0','1/0>x',r'1/2 \gt 1','1<4<2','4×(−3)>2×(−3)'):
            with self.subTest(x=x):
                self.assertEqual(gp.grade_report(model(x))['status'],'fail')
        for x in ('1/2<1','4≤9','2+2!=5',r'2\leq 2',r'1\lt2\leqslant3',
                  '−3<−1','5=10/2>4','1≤2<3','0.3≥30%'):
            with self.subTest(x=x):
                self.assertEqual(gp.grade_report(model(x))['status'],'pass')
        r=gp.grade_report(model('1<2≤2≠4'))
        self.assertEqual(r['checkedSteps'],3)
        self.assertEqual(gp.grade_report(formula('4≥9'))['status'],'not-applicable')

    def test_compares_distances_in_same_units(self):
        self.assertEqual(gp.grade_report(model('1米<150厘米','1米≥100厘米'))['checkedSteps'],2)
        for s in ('10元>5秒','1米<90厘米','20% < 10个百分点','2元>1万元'):
            self.assertEqual(gp.grade_report(model(s))['status'],'fail',s)
        self.assertEqual(gp.grade_report(model('1<2米'))['status'],'needs-review')

    def test_open_conditions_and_intentional_counterexamples(self):
        for x in ('反例：3<1','错误示范：3=4','错误选项，1>2','若 3<2，则判断有误。',
                  '假设 2>3','1<x<3','x>5','n\\geq1'):
            with self.subTest(x=x):
                self.assertEqual(gp.grade_report(model(x))['status'],'needs-review')
        self.assertEqual(gp.grade_report(model('0 ≤ c < 1'))['pendingSteps'],2)
        self.assertEqual(gp.grade_report(model('已知条件：2>3'))['status'],'needs-review')

    def test_feedback_and_context_are_not_options(self):
        d=model('x=2')
        d['deepReading']['k']['whySteps'][0].update(
            feedback={'reason':'代入得 $1/2>1$。'}, options=['4<2'])
        r=gp.grade_report(d)
        self.assertEqual((r['status'],r['failedSteps']),('fail',1))
        self.assertEqual(r['stepReview'][1]['path'],['whySteps',0,'feedback','reason'])

    def test_bounded_real_square_roots_and_absolute_values(self):
        for good,bad in [(r'\sqrt{9}=3',r'\sqrt{9}=-3'),('√(16)≥4','√(-1)=2'),
                         ('|−3|=3','|−3|<1')]:
            self.assertEqual(gp.grade_report(model(good))['status'],'pass')
            self.assertEqual(gp.grade_report(model(bad))['status'],'fail')
        self.assertEqual(gp.grade_report(model(r'\sqrt{2}>1'))['status'],'needs-review')

    def test_pairs_inside_chain(self):
        r=gp.grade_report(model('x=4<3<1'))
        self.assertEqual((r['pendingSteps'],r['failedSteps']),(1,2))


class Receipts34(unittest.TestCase):
    def test_scalar_against_prose_and_unit(self):
        for x,msg in [(r'\bar{x}=\frac{3000}{3}=1000\ \mathrm{mm}','按同样的三次测量代入计算，平均数为 900 毫米。'),
                      (r'\bar{x}=\frac{3000}{3}=1000毫米','回到这三次测量，平均数为 1000 米。'),
                      ('t=1.5','原式两端加三再除二，最终得到 t=2。'),
                      ('t=1.5','回到原式，代入 t=1.5，最终结果为 2。'),
                      ('x=4/2','按两项原始数据代回，最终得到 3。'),
                      ('t=1.5','回到原式，环节的全部细节都确认通过。'),
                      ('t=1.5','代回检验两侧相等，但这一步 3>4。')]:
            with self.subTest(msg=msg):
                r=gp.grade_report(reviewed(x,msg))
                self.assertNotEqual(r['status'],'pass',r)

    def test_positive_controls_and_wrong_target(self):
        for msg in ('回到三笔毫米读数取得平均值为 1000 毫米。','按三次记录反算，平均值为 1 米。'):
            d=reviewed(r'\bar{x}=\frac{3000}{3}=1000毫米',msg)
            self.assertEqual(gp.grade_report(d)['status'],'pass')
            rec=next(iter(d['calculationReviews'].values()))
            rec['targetId']='other'
            self.assertEqual(gp.grade_report(d)['status'],'needs-review')
            del rec['targetId']
            self.assertEqual(gp.grade_report(d)['status'],'pass')
        self.assertEqual(gp.grade_report(reviewed('t=1.5','原式两端加三再除二，最终得到 t=3/2。'))['status'],'pass')

    def test_inequality_requires_evidence(self):
        d=reviewed('t>0','此处只能取严格正数，故采用 t=-1。')
        self.assertNotEqual(gp.grade_report(d)['status'],'pass')
        d=reviewed('t>0','题中要求正数，代入 t=3 后满足范围。')
        self.assertEqual(gp.grade_report(d)['status'],'pass')

    def test_no_shape_only_claim(self):
        d=reviewed('t=1.5','按原式计算，最终得到 t=1.5。')
        self.assertEqual(gp.grade_report(d)['status'],'pass')
        d['sources'][0]['sha256']='f'*64
        self.assertEqual(gp.grade_report(d)['status'],'fail')

class Derivation34(unittest.TestCase):
    def test_negative_scale_and_interval_boundaries(self):
        for statement in ('-2x<6 ⇒ x<-3',r'-2t+3\geq 7 \Rightarrow t<-2',
                          '3x + 2 = 11 ⇒ x=4', '3>−2t ⇒ t<−1.5', 'x=1/0'):
            with self.subTest(statement=statement):
                self.assertEqual(gp.grade_report(model(statement))['status'],'fail')
        for statement in ('-2x<6 ⇒ x>-3',r'-2t+3\geq 7 \Rightarrow t≤-2',
                          '3x + 2 = 11 ⇒ x=3', '3>−2t ⇒ t>−1.5',
                          '错解：-2x<6 ⇒ x<-3','若 a<0，则 ax>3 ⇒ x<3/a'):
            with self.subTest(statement=statement):
                r=gp.grade_report(model(statement))
                self.assertEqual(r['status'],'needs-review')
                self.assertFalse(r['errors'])

    def test_domain_and_back_substitution(self):
        for statement in ('x^2=4 ⇒ x=3','(x+1)/(x-2)=3 ⇒ x=2','x^2=4 ⇒ x=−3'):
            with self.subTest(statement=statement):
                self.assertEqual(gp.grade_report(model(statement))['status'],'fail')
        for statement in ('(x+1)/(x-2)=3 ⇒ x=3.5','已知条件：x^2=4 ⇒ x=2','x^2=4 ⇒ x=2'):
            self.assertEqual(gp.grade_report(model(statement))['status'],'needs-review')

    def test_unsupported_arithmetic_chains_and_counterpoints(self):
        self.assertEqual(gp.grade_report(model('x^3+1=9 ⇒ x=2'))['status'],'needs-review')
        self.assertEqual(gp.grade_report(model('若 t>0，则 t^2=4 ⇒ t=2'))['status'],'needs-review')
        self.assertEqual(gp.grade_report(model('题设给定 x^2=4 ⇒ x=2'))['status'],'needs-review')

    def test_comparison_sign_reversal_and_ambiguous_source(self):
        for expression in ('−2x<6 ⇒ x<−3','2t−3=0 ⇒ t=2'):
            self.assertEqual(gp.grade_report(model(expression))['status'],'fail')
        self.assertEqual(gp.grade_report(formula('−2x<6 ⇒ x<−3'))['status'],'not-applicable')

class SourceClaims34(unittest.TestCase):
    def test_recalculation_checks_readings_individually(self):
        for clause,ok in [('三笔原始读数为 800、1000、1200 毫米。',True),
                          ('将 800+1000+1200=3000 代入。',True),
                          ('原始读数为 700、1000、1300 毫米。',False),
                          ('逐笔求和得 700+1000+1300=3000。',False)]:
            with self.subTest(clause=clause):
                d=reviewed(r'\bar{x}=\frac{800+1000+1200}{3}',clause+'逐笔复算，均值为 1000 毫米。')
                self.assertEqual(gp.grade_report(d)['status']=='pass',ok)

    def test_wrong_result_before_subject(self):
        for value in ('2','-4'):
            d=reviewed('0<t','核查定义域后，取 t='+value+' 代回。')
            self.assertEqual(gp.grade_report(d)['status']=='pass',value=='2')

    def test_value_and_unit_both_required_with_dimension(self):
        d=reviewed('x=3米','按题给高度复核，结果为 3。')
        self.assertEqual(gp.grade_report(d)['status'],'needs-review')
        d=reviewed('x=3米','按题给高度复核，结果为 300 厘米。')
        self.assertEqual(gp.grade_report(d)['status'],'pass')

    def test_location_page_ten_is_not_page_one(self):
        d=reviewed('t=1.5','移项除以二，t 等于 1.5。')
        rec=next(iter(d['calculationReviews'].values()))
        rec['locator']='第10页'
        self.assertNotEqual(gp.grade_report(d)['status'],'pass')
