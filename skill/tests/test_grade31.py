"""3.1 regression tests on synthetic prompts and a copy of the mean example."""
import json
from pathlib import Path
import sys
import unittest

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import source_integrity as si
from grade_proofs import grade_report


class Demands31(unittest.TestCase):
    stem='（1）解方程 x+2=4。（2）解方程 3x=6。（3）解方程 2x−5=1。'

    def obligations(self,tail,stem=None):
        q={'prompt':[dict(type='paragraph',text=(stem or self.stem)+tail)],
           'parts':[dict(fields=[]) for i in range(3)]}
        return [si.part_obligations(q,p,n)-{'result'} for n,p in enumerate(q['parts'],1)]

    def test_clause_connectors(self):
        for link in ['还须','另须','必须','则应','也需要','仍需','务必','还应当','还需进一步','须']:
            with self.subTest(link=link):
                self.assertEqual(self.obligations('第1、2问均须说明理由，第三问'+link+'代回验证。'),
                                 [{'reason'},{'reason'},{'check'}])

    def test_distinct_scopes(self):
        for link in ['而','但','并且','对于','其中','另请']:
            with self.subTest(link=link):
                self.assertEqual(self.obligations('前两问注明单位，'+link+'第3问须说明理由并举例。'),
                                 [{'unit'},{'unit'},{'reason','example'}])

    def test_scope_waiver_and_shared(self):
        self.assertEqual(self.obligations('各问均须代回验证，第二问无需代回验证。'),
                         [{'check'},set(),{'check'}])
        self.assertEqual(self.obligations('各问须写出计算过程，除第3问外。第3问还要解释经济含义。'),
                         [{'calculation'},{'calculation'},{'interpretation'}])
        self.assertEqual(self.obligations('第1、2问须注明单位，第三问须保留两位小数。'),
                         [{'unit'},{'unit'},{'precision'}])

    def test_cannot_infer_unknown_command_as_sibling(self):
        for tail in ['部分小问还需验算。','第1问应给出理由，第三问酌情代回验证。',
                     '第二问须说明理由，最后几问还必须代回验证。','第1、2问分别写出理由和计算过程。','前两问均需给出理由，尤其是第三问还要代回验证。','第1问须给出理由，第三问的最终答案酌情代回验证。']:
            with self.subTest(tail=tail), self.assertRaisesRegex(ValueError,'范围|对应'):
                self.obligations(tail)

    def test_global_and_remaining_selectors(self):
        self.assertEqual(self.obligations('第1问须说明理由，第三问必须验算，其余各问写出计算过程。'),
                         [{'reason'},{'calculation'},{'check'}])
        self.assertEqual(self.obligations('前两问须说明理由，此外最后一问须代回验证，且各问须注明单位。'),
                         [{'reason','unit'},{'reason','unit'},{'check','unit'}])
        self.assertEqual(self.obligations('第1问须写出过程，第2问的结果还须代回验证。'),
                         [{'calculation'},{'check'},set()])

    def test_references_are_dependencies(self):
        self.assertEqual(self.obligations('第3问还须根据第（1）问的结果说明理由。'),
                         [set(),set(),{'reason'}])

    def test_check_must_have_real_evidence(self):
        q={'id':'q','prompt':[dict(type='paragraph',text=self.stem+'第1、2问均须说明理由，第三问还须代回验证。')],
           'parts':[dict(fields=[]) for i in range(3)],'answer':{'blocks':[dict(type='paragraph',text='解为 3。')]}}
        con={'block':0,'quote':'解为 3。'}
        row={'reviewNote':'逐问核查','conclusion':con,'requirements':{'result':con},'blocks':[0]}
        def review():
            row['reviewedDigest']=si.part_fingerprint(q,q['parts'][2],row)
            return si._requirements(q,q['parts'][2],3,row,q['answer']['blocks'],True)
        self.assertIn('代回',str(review()))
        row['requirements']['check']=con
        self.assertIn('代回',str(review()))
        q['answer']['blocks'][0]['text']+='代入 2×3−5=1，符合原式。'
        row['requirements']['check']={'block':0,'quote':'2×3−5=1'}
        self.assertEqual(review(),[])


class Steps31(unittest.TestCase):
    def setUp(self):
        d=json.loads((ROOT/'examples/demo-course.json').read_text(encoding='utf-8'))
        self.q=next(q for q in d['questions'] if q['id']=='q-mean')
        d['sourceIntegrity']['profile']='3.1'
        d['questions']=[self.q]
        d['gradeProofs']={'q-mean':d['gradeProofs']['q-mean']}
        self.book=d

    def chain(self,s):
        block=self.q['answer']['blocks'][0]
        block['text']=s+'=1000毫米。'
        row=self.book['partSolutions']['q-mean']['a']
        row['conclusion']['quote']=block['text']
        self.book['gradeProofs']['q-mean']['mean']['quote']='=1000毫米'
        row['reviewedDigest']=si.part_fingerprint(self.q,self.q['parts'][0],row)
        return grade_report(self.book)

    def test_outcome_right_chain_wrong(self):
        good=self.chain('(800+1000+1200)/3=3000/3')
        self.assertEqual((good['status'],good['recomputed'],good['checkedSteps'],good['uncheckedSteps']),
                         ('pass',1,2,0))
        bad=self.chain('(800+1000+1200)/3=3000/4')
        self.assertEqual(bad['status'],'fail')
        self.assertIn('等号',str(bad['errors']))

    def test_wrong_method_but_same_value(self):
        for exp in ['(800+1000+1200+1000)/4=4000/4','(700+1000+1300)/3=3000/3']:
            with self.subTest(exp=exp):
                self.assertEqual(self.chain(exp)['status'],'fail')

    def test_same_value_reordered_and_mismatched_readings(self):
        self.assertEqual(self.chain('均值=(1200+1000+800)/3=3000/3')['status'],'pass')
        for expr in ['均值=(600+1200+1200)/3=3000/3','平均值=(900+1100)/2=2000/2']:
            with self.subTest(expr=expr):
                self.assertEqual(self.chain(expr)['status'],'fail')

    def test_old_profile_untouched(self):
        self.book['sourceIntegrity']['profile']='3.0'
        r=self.chain('(800+1000+1200)/3=3000/3')
        self.assertEqual(r['status'],'pass')
        self.assertNotIn('checkedSteps',r)

    def inspect(self,s,kind='paragraph'):
        block=dict(type=kind)
        block['tex' if kind=='math' else 'text']=s
        question={'id':'free','answer':{'blocks':[dict(type='details',blocks=[block])]},'grading':{'kind':'self'},'parts':[]}
        return grade_report(dict(sourceIntegrity={'profile':'3.1'},questions=[question]))

    def test_numeric_chains(self):
        for expr in ('（８＋４）÷３＝４','1/4=25%=0.25','-(-3 + 1) × 2 = 4',
                     '1,800 − 650 = 1,150 元。','3.50 − 3.4 = 0.1','0.1+0.2=0.3',
                     '4×(3+5)=32','-2^2=-4','2×(−1)−3=−5',r'2\,\times\,3=6',r'\frac{1}{1-0.8}=5',
                     r'45+0.8\times340+23=340','5(23-35)=-60'):
            with self.subTest(expr=expr):
                r=self.inspect(expr)
                self.assertEqual(r['errors'],[],r)
                self.assertGreater(r['checkedSteps'],0)
                self.assertEqual(r['uncheckedSteps'],0)

    def test_numeric_failures(self):
        for expr in ('（８＋４）÷３＝４＝６','1/4=24%','100 ÷ 0=3','3+2=6=5',
                     '450−10=420 元',r'\frac{1}{1-0.8}=4','a=3000/4=1000'):
            with self.subTest(expr=expr):
                r=self.inspect(expr)
                self.assertEqual(r['status'],'fail')
                self.assertIn('free',str(r['errors']))

    def test_no_guessing_with_unsupported_input(self):
        for expr in ('1/3 ≈ 0.33','x+1=4',r'\sqrt{4}=2','1米=100厘米','2^1000000=3',
                     '('*150+'2'+')'*150+'=3','sum([2,3])=4','__import__("sys").exit(1)=3',
                     '2x+3=4','2!=3','1+2=3.0x','2<3=4','误写为 2+2=5。','错误示例，2+2=5。','1/3=0.33，结果保留两位小数。','错误示例：2+2=5。','2:3=4:6','8÷2(2+2)=1','1:30=90分钟','2+2=5并不对','2+2=5是错的','3=1+2个十','1+2=3倍'):
            with self.subTest(expr=expr):
                r=self.inspect(expr)
                self.assertEqual(r['errors'],[],r)
                self.assertEqual(r['checkedSteps'],0)
                self.assertGreater(r['uncheckedSteps'],0)
                self.assertEqual(r['stepReview'][0]['questionId'],'free')

    def test_nested_numeric_blocks_counted_once(self):
        q={'id':'q','answer':{'blocks':[
           {'type':'list','items':['2+2=4','5+5=10']},
           {'type':'table','rows':[['2*2=4']]},
           {'type':'matrix','rows':[['4/2=2']]},
           {'type':'paragraph','runs':[{'text':'核对结果为 '},{'type':'math','tex':'8-4=4'}]}]}}
        r=grade_report(dict(sourceIntegrity={'profile':'3.1'},questions=[q]))
        self.assertEqual((r['checkedSteps'],r['uncheckedSteps']),(5,0))

    def test_numeric_multiline(self):
        for s in ['(800+1000+1200)/3=3000/3\n=1000', '2+3=\n5=5']:
            r=self.inspect(s)
            self.assertEqual((r['checkedSteps'],r['uncheckedSteps']),(2,0))
        self.assertEqual(self.inspect('2+3=5\n=6')['status'],'fail')

    def test_unverified_symbolic_prefix_not_a_numeric_step(self):
        r=self.inspect(r'k=\frac{1}{1-0.8}=5','math')
        self.assertEqual((r['checkedSteps'],r['uncheckedSteps']),(1,1))

    def test_embedded_arithmetic(self):
        r=self.inspect('银行余额为 7,000 − 650 = 6,350 元。另一账户余额为 1,800 − 650 = 1,150 元。')
        self.assertEqual((r['checkedSteps'],r['uncheckedSteps']),(2,0))
