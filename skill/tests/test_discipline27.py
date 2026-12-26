"""Fail a wrong method even when totals or dimensions look right."""
from pathlib import Path
import sys, unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
from discipline_checks import report_discipline_checks

def loc(n):
    return dict(targetId='s',area='blocks',blockPath=[n])
def run(kind, rows, **options):
    blocks=[dict(type='matrix' if kind=='matrix_values' else 'table',columns=['x']*len(r[0]),rows=r) for r in rows]
    course={'chapters':[{'sections':[dict(id='s',blocks=blocks)]}],'questions':[],
            'disciplineChecks':[dict(id='r',kind=kind,target=loc(0),**options)]}
    return report_discipline_checks(course)['status']

class Discipline27(unittest.TestCase):
    def test_debt_repayment(self):
        opt=dict(accountColumn=0,debitColumn=1,creditColumn=2,blankAsZero=True,
                 entries=[dict(account='应付账款',side='debit',amount='650'),dict(account='银行存款',side='credit',amount='650')])
        for a,b,status in [(['银行存款','','650'],['应付账款','650',''],'pass'),
                           (['应付账款','','650'],['银行存款','650',''],'fail'),
                           (['银行存款','','650'],['原材料','650',''],'fail'),
                           (['银行存款','','640'],['应付账款','640',''],'fail')]:
            self.assertEqual(run('journal_entries',[[a,b]],**opt),status)
        self.assertNotEqual(run('journal_entries',[[['应付账款',650,''],['银行存款','',650]]],**dict(opt,blankAsZero=False)),'pass')

    def test_substitution_and_inverse(self):
        a=[[1,2],[0,1]]
        for op,extra,correct,bad in [('inverse',[],[[1,-2],[0,1]],[[1,2],[0,1]]),
                ('solve',[[[7],[3]]],[[1],[3]],[[2],[3]]),
                ('row_equivalent',[],[[0,1],[1,0]],[[1,2],[2,4]])]:
            def trial(out):
                return run('matrix_values',[a,out]+extra,operation=op,result=loc(1),**({'other':loc(2)} if extra else {}))
            self.assertEqual(trial(correct),'pass')
            self.assertNotEqual(trial(bad),'pass')
        self.assertNotEqual(run('matrix_values',[[[1,2]],[[0,1]]],operation='row_equivalent',result=loc(1)),'pass')
        self.assertEqual(run('matrix_values',[[[1,2],[0,1]],[[1,4],[0,1]]],operation='add_row',sourceRow=1,targetRow=0,factor=2,result=loc(1)),'pass')

    def test_statistics(self):
        for op,expected in [('weighted_mean',18),('median',15),('sample_sd','7.07'),('population_sd','5.00')]:
            opt=dict(column=0,indices=[0,1],operation=op,expected={**loc(0),'row':2,'column':0},decimalPlaces=2)
            if op=='weighted_mean':opt['weightColumn']=1
            def calc(num,w=2):
                return run('statistic',[[[10,w],[20,8],[num,'']]],**opt)
            self.assertEqual(calc(expected),'pass')
            self.assertEqual(calc(17),'fail')
            if op=='weighted_mean':self.assertNotEqual(calc(expected,-2),'pass')
        self.assertEqual(run('statistic',[[[1],[3],[1.414]]],operation='sample_sd',column=0,indices=[0,1],expected={**loc(0),'row':2,'column':0}),'invalid')

    def test_models_and_units(self):
        for op,cols in [('standard_score',[18,12,3,2]),('output_change',[35,23,.8,-60]),
                        ('planned_spending',[45,.8,23,340,340]),('margin_lower',[10,2,1.96,6.08]),
                        ('margin_upper',[10,2,1.96,13.92]),('unit_scale',[2.5,1000,2500])]:
            def trial(values):
                return run('relation',[[values]],row=0,columns=list(range(len(values))),operation=op)
            self.assertEqual(trial(cols),'pass',op)
            self.assertEqual(trial(cols[:-1]+[0]),'fail')
        self.assertNotEqual(run('relation',[[[18,12,0,2]]],row=0,columns=[0,1,2,3],operation='standard_score'),'pass')

    def test_argument(self):
        opt=dict(kind='argument_chain',columns=[0,1,2,3],row=0)
        self.assertEqual(run(rows=[[['规则','适用条件','材料中的观察','具体结论']]],**opt),'pass')
        for row in [['规则','适用条件','','具体结论'],['规则','条件','观察','观察']]:
            self.assertNotEqual(run(rows=[[row]],**opt),'pass')
