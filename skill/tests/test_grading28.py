"""Small mixed question with a journal, exact ratio and choice. No original data."""
import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from grading import validate_grading


class MixedGrading(unittest.TestCase):
    def setUp(self):
        self.specs = [
            {'partId':'a','kind':'self','provenance':'teacher'},
            {'partId':'b','kind':'numeric','provenance':'ai',
             'rules':[{'fieldId':'n','allowFraction':True,'expected':'-1/3'}]},
            {'partId':'c','kind':'choice','provenance':'original',
             'rules':[{'fieldId':'c','expected':'0'}]}]
        self.q = {'id':'exercise','answer':{'status':'ready','provenance':'unconfirmed'},
                  'parts':[{'id':'a','fields':[{'id':'j','kind':'journal'}]},
                           {'id':'b','fields':[{'id':'n','kind':'number'}]},
                           {'id':'c','fields':[{'id':'c','kind':'choice','options':['降低','上升']}]}],
                  'grading':{'kind':'mixed','rationale':'逐问核对', 'parts':self.specs}}
        self.solutions = {'exercise':{s['partId']:{'provenance':s['provenance'],'status':'ready'} for s in self.specs}}

    def test_separate_sources(self):
        self.assertEqual(validate_grading(self.q, self.solutions), [])
        self.assertTrue(validate_grading(self.q, {}))
        self.solutions['exercise']['b']['provenance']='teacher'
        self.assertTrue(validate_grading(self.q, self.solutions))

    def test_fraction_rules_are_opt_in(self):
        spec=self.specs[1]
        for value in ['1/0', '1/−0', '1/3+1', '1/3/1', '1'*201+'/3', '1e2/3', True]:
            spec['rules'][0]['expected']=value
            self.assertTrue(validate_grading(self.q))
        spec['rules'][0].update(expected='−２／６',allowFraction=False)
        self.assertTrue(validate_grading(self.q))
        spec['rules'][0]['allowFraction']=True
        self.assertEqual(validate_grading(self.q), [])

    def test_boundaries(self):
        for edit in (lambda p:p.pop(), lambda p:p[0].update(rules=[]),
                     lambda p:p[1].update(partId='a'),lambda p:p[1].update(kind='mixed'),
                     lambda p:p[1]['rules'][0].update(fieldId='j'),
                     lambda p:p[2].update(provenance='unknown')):
            q=copy.deepcopy(self.q);edit(q['grading']['parts'])
            self.assertTrue(validate_grading(q))
