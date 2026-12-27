"""Profile 3.3. All examples below are in-memory; no answer history is used."""
from pathlib import Path
import json
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import grade_proofs as gp


def example():
    d = json.loads((ROOT/'examples/demo-course.json').read_text(encoding='utf8'))
    d['sourceIntegrity']['profile']='3.3'
    d['gradeProofs']={'q-mean':d['gradeProofs']['q-mean']}
    d['questions']=[q for q in d['questions'] if q['id']=='q-mean']
    d.update(chapters=[],deepReading={},active={},recallItems=[],calculationReviews={})
    return d


def formula(*expr):
    return dict(version='1',sourceIntegrity={'profile':'3.3'},
                sources=[dict(id='book',locator='第1页',sha256='a'*64)],
                deepReading={'k':{'whySteps':[dict(tex=x) for x in expr]}})


class Trace33(unittest.TestCase):
    def mean(self,*clauses):
        d=example()
        blocks=[dict(type='paragraph',text=c) for c in clauses]
        blocks[-1]['text']+='=1000毫米。'
        d['questions'][0]['answer']['blocks']=blocks
        row=d['partSolutions']['q-mean']['a']
        row['blocks']=list(range(len(blocks)))
        row['conclusion']=dict(block=len(blocks)-1,quote=blocks[-1]['text'])
        d['gradeProofs']['q-mean']['mean']['quote']='=1000毫米'
        return gp.grade_report(d)

    def test_total_can_hide_incorrect_readings(self):
        for clauses in [('700+1000+1300=3000。3000/3',),
                        ('700+1000+1300=3000','3000/3'),
                        ('700/3+1000/3+1300/3',),
                        ('700+1000+1400=3100。3000/3',),
                        ('2000/2',),('1000/3+(700+1300)/3',),
                        (r'\frac{700}{3}+\frac{1000}{3}+\frac{1300}{3}',),
                        ('700+1000=1700','1700+1300=3000','3000/3'),
                        ('700+1000+1300=3000毫米。3000÷3',)]:
            with self.subTest(clauses=clauses):
                r=self.mean(*clauses)
                self.assertEqual(r['status'],'fail',r)
                self.assertIn('取数',str(r['errors']))

    def test_correct_partial_sums_and_reordering(self):
        for clauses in [('800+1000=1800','1800+1200=3000','3000/3'),
                        ('800+1000+1200=3000。3000/3',),
                        ('1200/3+800/3+1000/3',),('1000/3+(800+1200)/3',),
                        ('1200+1000+800=3000毫米。3000÷3',),
                        ('（１２００＋１０００＋８００）／３',)]:
            with self.subTest(clauses=clauses):
                r=self.mean(*clauses)
                self.assertEqual(r['status'],'pass',r)

    def test_change_prediction_does_not_hide_wrong_equality(self):
        d=formula()
        d['deepReading']['k']['changeCase']=dict(prompt='1+1=3')
        r=gp.grade_report(d)
        self.assertEqual(r['status'],'fail')
        self.assertEqual(r['stepReview'][0]['path'],['changeCase','prompt'])

    def test_units_both_directions(self):
        for eq in ['5%=0.05米','0.05米=5%','5％=0.05个百分点','1秒=1米',
                   r'5\%=0.05\,\mathrm{kg}',r'0.05\,\mathrm{kg}=5\%']:
            with self.subTest(eq=eq):
                self.assertEqual(gp.grade_report(formula(eq))['status'],'fail')
        for eq in ['5%=0.05','0.05=5%','1米=100厘米','3+3=6元','25-20=5个百分点','120×25%=30件']:
            with self.subTest(eq=eq):
                self.assertEqual(gp.grade_report(formula(eq))['status'],'pass')
        for eq in ['3=3米','3米=3']:
            self.assertEqual(gp.grade_report(formula(eq))['status'],'needs-review')


class Review33(unittest.TestCase):
    def case(self):
        d=formula('x=20/4')
        report=gp.grade_report(d)
        self.assertEqual(report['status'],'needs-review')
        row=report['stepReview'][0]
        obj=dict(status='verified',expression=row['expression'],sourceId='book',
                 locator='第1页',method='代入题设回算',result='四个同量包装每份五件，乘四还原总件数二十。',issues=[])
        d['calculationReviews']={row['key']:obj}
        return d,obj

    def test_text_receipt_never_clears_pending(self):
        for msg in ['以后再核对这个公式。','此步骤推导有误，需要检查。','已经逐项复核无误。']:
            d,obj=self.case()
            key=next(iter(d['calculationReviews']))
            d['calculationReviews'][key]=msg
            self.assertNotEqual(gp.grade_report(d)['status'],'pass')

    def test_disputed_missing_wrong_location(self):
        for changes in [dict(status='failed'),dict(status='pending'),dict(sourceId='other'),
                        dict(method='检查'),dict(issues=['单位不明确']),dict(expression='y=4'),
                        dict(locator='第2页'),dict(result='此步骤推导有误，需要检查。'),
                        dict(result='已经逐项复核无误。'),dict(result='以后再核对这个公式。')]:
            d,obj=self.case()
            obj.update(changes)
            with self.subTest(changes=changes):
                self.assertNotEqual(gp.grade_report(d)['status'],'pass')

    def test_pass_only_current_version_and_source(self):
        d,obj=self.case()
        self.assertEqual(gp.grade_report(d)['status'],'pass')
        d['sources'][0]['sha256']='b'*64
        self.assertNotEqual(gp.grade_report(d)['status'],'pass')
        d,obj=self.case()
        d['version']='2'
        self.assertNotEqual(gp.grade_report(d)['status'],'pass')

    def test_duplicate_evidence_and_numerical_failure(self):
        d,obj=self.case()
        d['deepReading']['k']['whySteps'].append(dict(tex='y=21/3'))
        d['calculationReviews']={r['key']:dict(obj,expression=r['expression']) for r in gp.grade_report(d)['stepReview']}
        self.assertNotEqual(gp.grade_report(d)['status'],'pass')
        d=formula('1+1=3')
        d['calculationReviews']={r['key']:dict(obj,expression=r['expression']) for r in gp.grade_report(d)['stepReview']}
        self.assertEqual(gp.grade_report(d)['status'],'fail')

    def test_strict_template_rejected_in_official_fixture(self):
        import pipeline
        d=json.loads((ROOT/'examples/subjects-course.json').read_text(encoding='utf8'))
        inv=json.loads((ROOT/'examples/subjects-inventory.json').read_text(encoding='utf8'))
        d['sourceIntegrity']['profile']='3.3'
        d['calculationReviews']={r['key']:'此步骤推导有误，需要检查。' for r in gp.grade_report(d)['stepReview']}
        self.assertTrue(gp.grade_report(d)['pendingSteps'])
        self.assertTrue(pipeline.validate(d,inv,strict_integrity=True,require_profile='3.3'))


class FieldCalculations33(unittest.TestCase):
    def check(self,text,op,readings,expected):
        from fractions import Fraction
        import steps33
        steps33.check_trace([dict(type='paragraph',text=text)],
                            dict(conclusion=dict(block=0),blocks=[0]),text+'=',
                            op,[Fraction(x) for x in readings],Fraction(expected))

    def test_model_direction_and_distinct_data(self):
        self.check('5(23-35)','outputChange',['0.8',23,35],-60)
        self.check('(45+23)/0.2','income',['0.8',45,23],340)
        for expr in ['5(24-36)','3(15-35)','(13-25)/0.2']:
            with self.subTest(expr=expr),self.assertRaisesRegex(ValueError,'取数'):
                self.check(expr,'outputChange',['0.8',23,35],-60)

    def test_determinant_and_accounting_subtraction(self):
        self.check('2*(-1)-3*1','det2',[2,3,1,-1],-5)
        with self.assertRaisesRegex(ValueError,'取数'):
            self.check('2*(-2)-1*1','det2',[2,3,1,-1],-5)
        self.check('7,000-650','difference',[7000,650],6350)
        with self.assertRaisesRegex(ValueError,'取数'):
            self.check('7,100-750','difference',[7000,650],6350)

    def test_bad_equality_inside_review(self):
        d,obj=Review33().case()
        obj['result']='代回四个包装，乘积为 4 × 5 = 18。'
        self.assertNotEqual(gp.grade_report(d)['status'],'pass')
