"""Misplaced requirements and arithmetic that coincidentally gives the right answer."""
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import source_integrity as si
import grade_proofs as gp


class Scope30(unittest.TestCase):
    base = '①求甲。②求乙。③求丙。'

    def question(self, text, count=3):
        return {'id':'q','prompt':[{'type':'paragraph','text':text}],
                'parts':[{'id':str(i),'fields':[]} for i in range(1,count+1)]}

    def demands(self, text, count=3):
        q = self.question(text,count)
        return [si.part_obligations(q,p,n)-{'result'} for n,p in enumerate(q['parts'],1)]

    def test_first_two(self):
        self.assertEqual(self.demands(self.base+'前两问均须说明理由。'),[{'reason'},{'reason'},set()])

    def test_last_two_and_single(self):
        self.assertEqual(self.demands(self.base+'仅第2问须写出计算过程。后两问注明单位。'),
                         [set(),{'calculation','unit'},{'unit'}])

    def test_ranges_and_waivers(self):
        self.assertEqual(self.demands(self.base+'除第2问外，其余各问均须说明理由。'),
                         [{'reason'},set(),{'reason'}])
        self.assertEqual(self.demands('各问均须写出计算过程。'+self.base+'第（二）问无需写出计算过程。'),
                         [{'calculation'},set(),{'calculation'}])
        self.assertEqual(self.demands(self.base+'第1至2问列出步骤，第3问说明理由。'),
                         [{'calculation'},{'calculation'},{'reason'}])

    def test_multiple_selectors_on_separate_lines(self):
        self.assertEqual(self.demands(self.base+'\n第1、3问分别说明理由。\n每一问均须注明单位。'),
                         [{'reason','unit'},{'unit'},{'reason','unit'}])

    def test_nested_with_inherited_request(self):
        text='（1）写出方法。\n（2）计算下列各项，注明单位。①求乙。②求丙并说明理由。\n（3）证明。'
        self.assertEqual(self.demands(text,4),[{'method'},{'unit'},{'unit','reason'},{'proof'}])
        self.assertEqual(self.demands(text+'第（2）问须代回验证。',4),
                         [{'method'},{'unit','check'},{'unit','reason','check'},{'proof'}])

    def test_ambiguous_or_incomplete_needs_review(self):
        for text in [self.base+'部分小问须说明理由。',self.base+'仅第4问说明理由。',
                     '（1）求甲。（2）①求乙。②求丙。（3）求丁。']:
            with self.subTest(text=text),self.assertRaisesRegex(ValueError,'范围'):
                self.demands(text)

    def test_shared_and_specific_clauses(self):
        self.assertEqual(self.demands(self.base+'前两问均须说明理由，各问均须注明单位。'),
                         [{'reason','unit'},{'reason','unit'},{'unit'}])
        self.assertEqual(self.demands(self.base+'第1问和第3问须说明理由。'),
                         [{'reason'},set(),{'reason'}])
        self.assertEqual(self.demands(self.base+'所有小问均须说明理由，除第2问外。'),
                         [{'reason'},set(),{'reason'}])
        self.assertEqual(self.demands(self.base+'第二问无需说明理由，其余各问说明理由。'),
                         [{'reason'},set(),{'reason'}])

    def test_direct_nested_reference(self):
        self.assertEqual(self.demands('（1）求甲。（2）①求乙。②求丙。③求丁。第（2）问中①③须注明单位。',4),
                         [set(),{'unit'},set(),{'unit'}])

    def test_nested_solution_rejects_sibling(self):
        text='（1）求甲。（2）①求乙。②求丙。（3）求丁。'
        blocks=[{'type':'paragraph','text':'（1）甲为五。（2）①乙为六。②丙为七。（3）丁为八。'}]
        for n,result in enumerate(['甲为五','乙为六','丙为七','丁为八'],1):
            leaf=si._scope(text,n,4,location=True)
            row={'blocks':[0],'conclusion':{'block':0,'quote':result}}
            self.assertIsNone(si._conclusion(row,blocks,n,{},True,True,True,leaf),n)
            row['conclusion']['quote']='乙为六' if n==3 else '丙为七'
            self.assertIn('其他小问',si._conclusion(row,blocks,n,{},True,True,True,leaf))

    def test_dependency_not_a_numbered_command(self):
        self.assertEqual(self.demands('（1）计算甲。（2）根据第（1）问的结果写出计算过程。（3）描述现象。'),
                         [set(),{'calculation'},set()])

    def test_actual_missing_requirement(self):
        q=self.question(self.base+'前两问均须说明理由。')
        blocks=[{'type':'paragraph','text':'结论是五。'}]
        con={'block':0,'quote':'结论是五。'}
        row={'reviewNote':'逐问核查','conclusion':con,'requirements':{'result':con},'blocks':[0]}
        for n,p in enumerate(q['parts'],1):
            q['answer']={'blocks':blocks}
            row['reviewedDigest']=si.part_fingerprint(q,p,row)
            self.assertEqual('缺少题意要求的理由证据' in si._requirements(q,p,n,row,blocks,True),n<=2)


class Computation30(unittest.TestCase):
    def setUp(self):
        d=json.loads((ROOT/'examples/demo-course.json').read_text(encoding='utf-8'))
        d['sourceIntegrity']['profile']='3.0'
        ids=['q-mean','q-count']
        d['questions']=[q for q in d['questions'] if q['id'] in ids]
        d['gradeProofs']={k:d['gradeProofs'][k] for k in ids}
        self.book=d
        self.q=next(q for q in d['questions'] if q['id']=='q-mean')
        self.proof=d['gradeProofs']['q-mean']['mean']
        self.proof['inputs']={'positions':[0,1,2],'exclude':{},'unit':'毫米',
                              'basis':'三次有效观测等权求平均，分母为三。'}

    def test_actual_recomputation(self):
        result=gp.grade_report(self.book)
        self.assertEqual(result['status'],'pass',result)
        self.assertEqual(result['recomputed'],1)

    def test_single_middle_or_repeated_position(self):
        for indices in [[1],[1,1,1]]:
            with self.subTest(indices=indices):
                self.proof['compute'].update(indices=indices,tokens=['1000']*len(indices))
                self.assertEqual(gp.grade_report(self.book)['status'],'fail')

    def test_false_position_with_same_ledger(self):
        self.proof['compute'].update(indices=[1],tokens=['1000'])
        self.proof['inputs'].update(positions=[1],exclude={'0':'并非有效读数','2':'并非有效读数'})
        self.assertEqual(gp.grade_report(self.book)['status'],'fail')

    def test_unit_not_number(self):
        self.q['answer']['blocks'][0]['text']='(800+1000+1200)/3=1000厘米。'
        self.book['partSolutions']['q-mean']['a']['conclusion']['quote']=self.q['answer']['blocks'][0]['text']
        self.proof['quote']='=1000'
        self.assertEqual(gp.grade_report(self.book)['status'],'fail')

    def test_perturbed_source_and_numerically_correct_rule(self):
        self.q['prompt'][0]['text']=self.q['prompt'][0]['text'].replace('1200','1260')
        self.proof['compute']['tokens'][-1]='1260'
        self.assertEqual(gp.grade_report(self.book)['status'],'fail')
        self.q['grading']['rules'][0]['expected']=1020
        self.q['answer']['blocks'][0]['text']='(800+1000+1260)/3=1020毫米。'
        self.book['partSolutions']['q-mean']['a']['conclusion']['quote']=self.q['answer']['blocks'][0]['text']
        self.proof['quote']='=1020毫米'
        self.assertEqual(gp.grade_report(self.book)['status'],'pass')

    def test_digit_clipping_in_conclusion(self):
        for raw in ('−1000毫米','− 1000毫米','11000毫米','1000.5毫米','1000%'):
            with self.subTest(raw=raw):
                self.q['answer']['blocks'][0]['text']='结果为 '+raw
                self.book['partSolutions']['q-mean']['a']['conclusion']['quote']='1000'
                self.proof['quote']='1000'
                self.assertEqual(gp.grade_report(self.book)['status'],'fail')

    def test_unknown_compute_arity(self):
        with self.assertRaises(ValueError):
            gp.calculate({'op':'multiplier','indices':[0,1,2],'tokens':['0.5','30','60']},'0.5 30 60')

    def test_choice_cannot_inflate_count(self):
        self.book['gradeProofs']['q-count']['count']['compute']={}
        r=gp.grade_report(self.book)
        self.assertEqual((r['status'],r['recomputed']),('fail',1))

    def test_old_profile_still_builds(self):
        self.book['sourceIntegrity']['profile']='2.9'
        self.proof.pop('inputs')
        self.assertEqual(gp.grade_report(self.book)['status'],'pass')

    def test_repeated_value_is_not_repeated_position(self):
        self.q['prompt'][0]['text']='1000、1000、1000毫米三次有效观测的平均值是多少？'
        self.proof['compute']['tokens']=['1000']*3
        self.q['answer']['blocks'][0]['text']='(1000+1000+1000)/3=1000毫米。'
        self.book['partSolutions']['q-mean']['a']['conclusion']['quote']=self.q['answer']['blocks'][0]['text']
        self.assertEqual(gp.grade_report(self.book)['status'],'pass')

    def test_matrix_parameter_reacts_to_all_coefficients(self):
        def solve(a,b,c):
            return gp.calculate({'op':'collinear2','tokens':[a,b,c],'indices':[0,1,2]},' '.join((a,b,c)))
        self.assertEqual(solve('2','3','1'),gp.exact('3/2'))
        self.assertEqual(solve('2','3','-4'),-6)
        with self.assertRaises(ValueError):
            solve('0','3','1')

    def test_missing_or_unsupported_conversion(self):
        self.q['grading']['rules'][0]['units']={'毫米':1,'厘米':100}
        self.assertEqual(gp.grade_report(self.book)['status'],'fail')
        self.q['grading']['rules'][0]['units']={'毫米':1,'厘米':10}
        self.assertEqual(gp.grade_report(self.book)['status'],'pass')

    def test_invalid_mean_expression_still_matches_final_value(self):
        self.q['answer']['blocks'][0]['text']='(800+1000+1200)/4=1000毫米。'
        self.book['partSolutions']['q-mean']['a']['conclusion']['quote']=self.q['answer']['blocks'][0]['text']
        self.assertEqual(gp.grade_report(self.book)['status'],'fail')

    def test_model_boundaries_and_zero_ratio(self):
        for operation,tokens in [('income',['1','45','23']),('ratio',['1','0'])]:
            with self.subTest(op=operation),self.assertRaises((ValueError,ArithmeticError)):
                gp.calculate({'op':operation,'tokens':tokens,'indices':list(range(len(tokens)))},' '.join(tokens))
