"""A guide cannot change grading or claim that a wrong choice proves a diagnosis."""
import copy, unittest
from test_reader30 import sample, dr


class Why(unittest.TestCase):
    def setUp(self):
        self.d,_=sample()
        self.guide=self.d['deepReading']['s-math']
        self.match=dict(questionId='q-math',fieldId='det',value='5')
        self.step=dict(question='交换两列会发生什么？',reason='有向面积变号，几何面积仍保留原大小。',
                       tex=r'\det B=-5',check='把两列交换两次，看符号是否恢复。',match=self.match)
        self.guide['whySteps']=[self.step]

    def validate(self):
        self.guide['review']['fingerprint']=dr.fingerprints(self.d)['s-math']
        return dr.validate(self.d)

    def test_bound_and_typeset(self):
        self.assertFalse(self.validate())
        self.assertIn(self.step['tex'],list(dr.formulas(self.d)))
        self.step['reason']='改动后必须重新对照原文。'
        self.assertIn('stale',str(dr.validate(self.d)))

    def test_wrong_scope_or_correct_value(self):
        for update in [dict(questionId='q-accounting'),dict(fieldId='wrong'),dict(value='-5'),dict(value='nan')]:
            self.step['match']={**self.match,**update}
            self.assertIn('whySteps',str(self.validate()))

    def test_no_empty_or_duplicate(self):
        for other in [copy.deepcopy(self.step),{},dict(self.step,question='为什么？',reason='')]:
            self.guide['whySteps']=[self.step,other]
            self.assertIn('whySteps',str(self.validate()))
