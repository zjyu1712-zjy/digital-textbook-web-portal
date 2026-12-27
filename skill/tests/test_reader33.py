import copy
import unittest
from test_reader30 import dr, sample


class Support(unittest.TestCase):
    def setUp(self):
        self.book,_=sample()
        self.guide=self.book['deepReading']['s-models']
        self.guide['support']={'step':0,'concept':'乘数来自支出和收入的逐轮变化。','example':'消费倾向为一半，每轮支出会减半。','pitfall':'约束供给的情况下不能机械套用。','task':'若首轮增加十元，下一轮增加多少？','solution':'沿用二分之一的消费倾向，下一轮增加五元。'}

    def check(self):
        self.guide['review']['fingerprint']=dr.fingerprints(self.book)['s-models']
        return dr.validate(self.book)

    def test_support_is_optional_and_local(self):
        self.assertFalse(self.check())
        self.guide['support']['example']='在另一种情形中，实际供给跟不上支出变化。'
        self.assertIn('stale',str(dr.validate(self.book)))

    def test_invalid_support(self):
        original=copy.deepcopy(self.guide['support'])
        for change in [{'solution':original['task']},{'example':'待补'},{'step':True},{'step':-1},{'step':100},{'task':None}]:
            self.guide['support']={**original,**change}
            self.assertIn('support',str(self.check()))
