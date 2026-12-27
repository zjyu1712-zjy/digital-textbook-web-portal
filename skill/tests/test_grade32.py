"""3.2 adversarial examples. Only synthesized data and in-memory example copies."""
import copy
import json
from pathlib import Path
import shutil
import subprocess
import sys
import unittest

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import grade_proofs as gp


def sample():
    d=json.loads((ROOT/'examples/demo-course.json').read_text(encoding='utf8'))
    # Use the original 3.2 authored calculation receipts. No current evidence is
    # downgraded or re-keyed to make the older validator accept the sample.
    d['sourceIntegrity']['profile']='3.2'
    d['calculationReviews']={
        "f5a63c74b4abf65d41aaa0b4dec0b306802cb3d439f880d9f88226cb0f9692f3": "设有效观测有 n 次，求和保留重复值，n 至少为一。分子与分母使用同一批数据。",
        "6913ec9ae9486089e02c96db05badb29a53c5636105f0623c962046bd7717e64": "原页有 800、1000、1200 毫米三项，缺失记录不算零，总和 3000 毫米，除三得 1000 毫米。",
        "075fb922d1af19a0765bef240f527a5c99503363d32e37ed4ba7cb4d3b0a869f": "按有效值逐笔计数为三，另一个空白不能增加样本量。",
        "ef58801862f25ebdee0cd15bd7c791d0fa6e61fd76fa1fdb1e3a3276a453579a": "三笔毫米数相加得 3000，等权分配到这三次，每次 1000 毫米。",
        "13cc140082c605db5082d5889b8b6f0f358dd504437cc3c2528ccf00fb448f36": "求和下标从首笔到第 n 笔，恰有 n 项。有效次数正，允许除以 n。",
        "13c9c9579f5789599f2a00225671706ece283cbb1aca17b0f2375f9c9e2ad1ca": "每个观测各贡献一个计数，三笔相加和为 3000，分母为三个一的和。"
    }
    return d


class Inputs32(unittest.TestCase):
    def mean(self,expr):
        d=sample()
        q=next(q for q in d['questions'] if q['id']=='q-mean')
        q['answer']['blocks'][0]['text']=expr+'=1000毫米。'
        d['partSolutions']['q-mean']['a']['conclusion']['quote']=q['answer']['blocks'][0]['text']
        d['gradeProofs']['q-mean']['mean']['quote']='=1000毫米'
        return gp.grade_report(d)

    def test_mean_checks_all_steps_against_source(self):
        for expr in ('(700+1000+1300)/3=(800+1000+1200)/3',
                     r'\frac{700+1000+1300}{3}=\frac{3000}{3}',
                     r'\bar x=\dfrac{(700+1000)+1300}{3}=3000/3',
                     r'(800 + 1,000 + 1,200)÷3=\frac{1,000+2,000}{3}',
                     r'\frac{800+1000+1200+1000}{4}'):
            with self.subTest(expr=expr):
                r=self.mean(expr)
                self.assertEqual(r['status'],'fail',r)
                self.assertIn('取数',str(r['errors']))

    def test_means_allow_reordering_fullwidth_and_thousands(self):
        for expr in (r'\bar{x}=\frac{1200+800+1000}{3}=3000/3',
                     '(800+1,000+1,200)÷3=3000/3','（８００＋１０００＋１２００）／３'):
            with self.subTest(expr=expr):
                r=self.mean(expr)
                self.assertFalse(r['errors'])
                self.assertGreater(r['checkedSteps'],0)

    def test_reciprocal_times_expanded_readings(self):
        for template in ('1/3×({})','({})×(1/3)',r'\frac{1}{3}\cdot({})',
                         r'({})\times\dfrac{1}{3}',r'\frac{1}{3}\left({}\right)',
                         r'({})\frac{1}{3}'):
            with self.subTest(template=template):
                good=self.mean(template.replace('{}','800+1000+1200'))
                bad=self.mean(template.replace('{}','700+1000+1300'))
                self.assertIn('取数',str(bad['errors']))
                self.assertFalse(good['errors'])
                self.assertEqual(good['pendingSteps'],0)

    def test_tex_units_share_source_and_conclusion_rules(self):
        for suffix,expected in [(r'\,\mathrm{kg}',False),(r'\!\text{cm}',False),
                                 (r'\quad\text{ 米 }',False),(r'\,\mathrm{mm}',True),
                                 (r'\ \text{毫米}',True),(r'\;\text{ mm }',True)]:
            with self.subTest(suffix=suffix):
                d=sample()
                q=next(q for q in d['questions'] if q['id']=='q-mean')
                tex='(800+1000+1200)/3=1000'+suffix
                q['answer']['blocks'][0]=dict(type='math',tex=tex)
                d['partSolutions']['q-mean']['a']['conclusion']['quote']=tex
                d['gradeProofs']['q-mean']['mean']['quote']='=1000'
                report=gp.grade_report(d)
                if expected:
                    self.assertFalse(report['errors'])
                    self.assertEqual(report['pendingSteps'],0)
                else:
                    self.assertIn('结论单位',str(report['errors']))

    def test_mixed_units(self):
        for spelling,factor in [('m',1),('mm',1000),('kg',1),('cm',100),('未知',1),('m²',1000)]:
            with self.subTest(spelling=spelling):
                d=sample()
                q=next(q for q in d['questions'] if q['id']=='q-mixed')
                q['grading']['parts'][0]['rules'][0]['units'][spelling]=factor
                self.assertIn('单位',str(gp.grade_report(d)['errors']))

    @unittest.skipUnless(shutil.which('node'),'requires Node.js for real grader')
    def test_equivalent_units_actual_mixed_grader(self):
        d=sample()
        q=next(q for q in d['questions'] if q['id']=='q-mixed')
        q['grading']['parts'][0]['rules'][0]['units'].update(mm=1,m=1000,cm=10)
        self.assertFalse(gp.grade_report(d)['errors'])
        js="""const g=require('./assets/grading.js'),q=JSON.parse(require('fs').readFileSync(0,'utf8'));
        console.log(JSON.stringify(['1m','1米','1000mm','100厘米','1000m','1kg'].map(n=>g.parts(q,{n})[0].status)))"""
        out=subprocess.run(['node','-e',js],input=json.dumps(q),cwd=ROOT,capture_output=True,
                           text=True,check=True,timeout=20)
        self.assertEqual(json.loads(out.stdout),['correct']*4+['incorrect','invalid-input'])
        r=gp.grade_report(d,probes=True)
        probe=subprocess.run(['node','scripts/check_grading.cjs'],input=json.dumps(r['probes']),
                             cwd=ROOT,capture_output=True,text=True,check=True,timeout=20)
        self.assertEqual(json.loads(probe.stdout)['unitChecks'],13)
        self.assertEqual(r['unitChecks'],13)


class Expanded32(unittest.TestCase):
    def setUp(self):
        self.d={'sourceIntegrity':{'profile':'3.2'},'deepReading':{'k':{'whySteps':[
            {'tex':r'\Delta Y=\frac{20}{1-0.75}=80'}]}}}

    def test_deeper_reasoning_mutation(self):
        r=gp.grade_report(self.d)
        self.assertEqual((r['checkedSteps'],r['pendingSteps']),(1,1))
        self.d['deepReading']['k']['whySteps'][0]['tex']=r'\Delta Y=\frac{20}{1-0.75}=60'
        bad=gp.grade_report(self.d)
        self.assertEqual(bad['status'],'fail')
        self.assertEqual(bad['failedSteps'],1)
        self.assertIn('k',bad['errors'][0])

    def test_bindings_are_local_and_cannot_override_errors(self):
        r=gp.grade_report(self.d)
        self.assertEqual(r['status'],'needs-review')
        x=r['stepReview'][0]
        self.assertEqual((x['targetId'],x['scope'],x['status']),('k','deepReading','pending'))
        self.d['calculationReviews']={x['key']:'固定价格的两部门模型，乘数四乘投资增量二十。'}
        r=gp.grade_report(self.d)
        self.assertEqual((r['status'],r['reviewedSteps'],r['pendingSteps']),('pass',1,0))
        self.d['deepReading']['k']['whySteps'].append({'tex':'1+1=3'})
        bad=gp.grade_report(self.d)
        self.assertEqual((bad['reviewedSteps'],bad['failedSteps']),(1,1))
        self.d['deepReading']['k']['whySteps'][0]['tex']=r'\Delta Y=\frac{10}{1-0.75}=40'
        self.assertEqual(gp.grade_report(self.d)['pendingSteps'],1)

    def test_supporting_regions_have_independent_paths(self):
        d=copy.deepcopy(self.d)
        d['chapters']=[{'id':'c','sections':[{'id':'k','blocks':[
            {'type':'table','rows':[['1+2=4']]},{'type':'math','tex':'2+2=3'}],
            'teaching':{'story':{'steps':[{'tex':r'\frac{2}{3}=1'}]}}}]}]
        d['active']={'questions':{'q':{'steps':[{'reason':'代入得 $2(-1)-3=-6$。'}],
                                       'variants':[{'reason':'8-3=4'}]}}}
        d['recallItems']=[{'id':'i','sectionId':'k','reason':'2×3=7'}]
        r=gp.grade_report(d)
        self.assertEqual(r['failedSteps'],6,r)
        self.assertEqual(len({x['key'] for x in r['stepReview']}),7)
        self.assertEqual({x['scope'] for x in r['stepReview']},
                         {'body','teaching','deepReading','activeQuestion','recall'})

    def test_dimensioned_steps_and_indeterminate_cases(self):
        for expr,status in [('1米=100厘米','pass'),('1m=1000mm','pass'),
                            ('1秒=1米','fail'),('1m=10mm','fail'),('0.1+0.2=0.3','pass'),
                            ('1/3≈0.33','needs-review'),('2^100000=3','needs-review'),
                            ("__import__('os')=3",'needs-review'),('错误示例，1+2=4','needs-review')]:
            with self.subTest(expr=expr):
                self.d['deepReading']['k']['whySteps'][0]['tex']=expr
                self.assertEqual(gp.grade_report(self.d)['status'],status)

    def test_legacy_profile_unchanged(self):
        self.d['sourceIntegrity']['profile']='3.1'
        self.d['deepReading']['k']['whySteps'][0]['tex']='1=0'
        r=gp.grade_report(self.d)
        self.assertEqual(r['status'],'not-applicable')
        self.assertNotIn('pendingSteps',r)
