"""Controlled mistakes in one point must block the comparison, even in a valid target."""
import json,sys,unittest,copy
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import independent_audit as audit, pipeline

class Evidence35(unittest.TestCase):
    def setUp(self):
        self.course,self.inv=[json.loads((ROOT/'examples'/f'demo-{n}.json').read_bytes()) for n in ['course','inventory']]
        self.review=self.course['independentReview']
        self.pairs=next(x['comparisons'] for x in self.review['records'] if x['sampleId']=='i3')
        self.assertTrue(audit.audit_independent(self.course,self.inv)['complete'])

    def blocked(self):
        self.assertFalse(audit.audit_independent(self.course,self.inv)['complete'])
        errors=pipeline.validate(self.course,self.inv,strict_integrity=True,require_profile='3.5')
        self.assertTrue(any('independent' in x for x in errors),errors)

    def test_only_source_cannot_stand_for_content(self):
        self.pairs[:]=[dict(point=i,targetId='q1',provenance='ai') for i in range(3)]
        self.blocked()

    def test_same_words_for_different_claims(self):
        self.pairs[:]=[dict(point=i,targetId='q1',quote='样本') for i in range(3)]
        self.blocked()

    def test_swap_quotations_from_same_block(self):
        a,b=self.pairs[:2]
        a['quote'],b['quote']=b['quote'],a['quote']
        self.blocked()

    def test_swap_whole_records_keep_point_numbers(self):
        a,b=self.pairs[:2]
        a['point'],b['point']=b['point'],a['point']
        self.blocked()

    def test_bad_path_or_wrong_part(self):
        row=self.pairs[0]
        before=copy.deepcopy(row)
        for extra in [dict(path=['target','prompt',0,'text']),dict(path=['target','answer','blocks',False,'text']),
                      dict(partId='b'),dict(partId='missing'),dict(path=['target','answer','blocks',-1,'text'])]:
            with self.subTest(extra=extra):
                row.clear();row.update(before,**extra)
                self.blocked()

    def test_wrong_origin_type(self):
        self.pairs[2].update(provenance='teacher')
        self.blocked()

    def test_no_boilerplate_or_wrong_source(self):
        row=self.pairs[0]
        before=copy.deepcopy(row)
        for extra in [dict(why='原文已核对全部通过'),dict(why=self.pairs[1]['why']),
                      dict(sourceKey='统计显著性'),dict(quoteKey='不存在的片段'),dict(targetId='k2'),
                      dict(path=['target','grading','kind'],quote='self')]:
            with self.subTest(extra=extra):
                row.clear();row.update(before,**extra)
                self.blocked()

    def test_pending_optional_result_is_not_clean(self):
        self.review['required']=False
        row=self.review['records'][0]
        row.update(result='pending',issues=[dict(aspect='sourceFidelity',description='原件和摘引尚未完成对照')])
        row['checks']['sourceFidelity']='pending'
        self.assertEqual(audit.audit_independent(self.course,self.inv)['status'],'pending')
        self.blocked()

    def test_source_phase_cannot_exempt_every_claim(self):
        first=self.review['sourceRead']
        row=first['observations'][0]
        row['pointKinds']=['origin']*len(row['expectedPoints'])
        with self.assertRaisesRegex(ValueError,'来源声明'):
            audit.review_packet(self.course,self.inv,self.review['plan'],'compare',first)

    def test_shared_passage_needs_distinct_anchor_and_explanation(self):
        from review35 import problem
        sample={'targetIds':['s']}
        target={'s':{'blocks':[{'text':'温度增加一度，体积增加三毫升。'}]}}
        points={'expectedPoints':['温度改变的幅度','体积改变的幅度']}
        rows=[dict(point=i,targetId='s',path=['target','blocks',0,'text'],sourceKey=k,quoteKey=a,
                   quote='温度增加一度，体积增加三毫升。',why=why)
              for i,(k,a,why) in enumerate([('温度','一度','温度增加一度是本实验的输入条件'),
                                             ('体积','三毫升','对应体积增加三毫升是观测到的结果')])]
        def check():return problem(sample,{'comparisons':rows},points,target,{})
        self.assertIn('重复引文',check())
        rows[1].update(sharedReason='原文用一个因果句同时陈述实验条件和测量结果')
        self.assertIsNone(check())
        rows[1].update(quoteKey='一度',why='体积随温度升高一度而发生改变')
        self.assertIn('重复引文',check())
