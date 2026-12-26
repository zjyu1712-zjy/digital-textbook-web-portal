import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from discipline_checks import report_discipline_checks
def loc(n):
    return {'targetId':'s','area':'blocks','blockPath':[n]}
def check(kind, rows, **options):
    data={'questions':[], 'chapters':[{'id':'ch','sections':[{'id':'s','blocks':[
          {'type': 'matrix' if kind=='matrix_values' else 'table','columns':['x']*len(r[0]),'rows':r} for r in rows]}]}],
          'disciplineChecks':[dict(id='calc',kind=kind,target=loc(0),**options)]}
    return report_discipline_checks(data)['status']
class NumericalAudit(unittest.TestCase):
    def test_matrix_elements(self):
        a=[['0.1','0.3'],[0,1]]
        for op,rest in [('multiply',dict(other=loc(1))),('transpose',{})]:
            b,c=([[10],[10]],[[4],[10]]) if rest else (a,[[.1,0],[.3,1]])
            self.assertEqual(check('matrix_values',[a,b,c],operation=op,result=loc(2),**rest),'pass')
            c[1][0]=9
            self.assertEqual(check('matrix_values',[a,b,c],operation=op,result=loc(2),**rest),'fail')
        self.assertEqual(check('matrix_values',[[['x']],[[1]]],operation='transpose',result=loc(1)),'invalid')
    def test_matrix_inverse_conditions_and_substitution(self):
        self.assertEqual(check('matrix_values',[[[0,1],[1,2]],[[-1]]],operation='determinant',result=loc(1)),'pass')
        self.assertEqual(check('matrix_values',[[[0,1],[1,2]],[[1]]],operation='determinant',result=loc(1)),'fail')
        self.assertEqual(check('matrix_values',[[[0,1],[0,2]],[[0]]],operation='determinant',result=loc(1)),'pass')
    def test_statistics(self):
        for op,num in [('mean',2),('sample_variance',4),('population_variance','2.67')]:
            opt=dict(operation=op,indices=[0,1,2],column=0,expected={**loc(0),'row':3,'column':0},decimalPlaces=2)
            self.assertEqual(check('statistic',[[[0],[2],[4],[num]]],**opt),'pass')
            self.assertEqual(check('statistic',[[[0],[2],[4],[3]]],**opt),'fail')
            self.assertNotEqual(check('statistic',[[[None],[2],[4],[num]]],**opt),'pass')
    def test_accounts_and_equilibrium(self):
        for op,values,wrong in [('balance',[500,20,70,450],550),('equilibrium',[100,.8,500],400),('multiplier',[.8,5],4)]:
            opt=dict(operation=op,columns=list(range(len(values))),row=0)
            self.assertEqual(check('relation',[[values]],**opt),'pass')
            self.assertEqual(check('relation',[[values[:-1]+[wrong]]],**opt),'fail')
        self.assertNotEqual(check('relation',[[[1,0]]],operation='multiplier',columns=[0,1],row=0),'pass')
