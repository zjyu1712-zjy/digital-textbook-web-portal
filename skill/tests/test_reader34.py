"""Part-local feedback uses a confirmed wrong response and an actual answer."""
import unittest
from test_reader30 import dr, sample


class PartFeedback(unittest.TestCase):
    def setUp(self):
        self.book, _ = sample()
        self.guide = self.book['deepReading']['s-math']
        self.step = self.guide['whySteps'][0]
        self.feedback = dict(partId='b', reason='代入负一后，主对角线的积为负二。',
                             check='先写出两个对角线的积，再相减。', exampleTitle='换用第一列水平的矩阵')
        self.step['feedback'] = self.feedback
        self.sol = self.book['partSolutions']['q-math']['b']

    def errors(self):
        self.guide['review']['fingerprint'] = dr.fingerprints(self.book)['s-math']
        return dr.validate(self.book)

    def test_valid_advice_and_local_edit_need_new_review(self):
        self.assertFalse(self.errors())
        self.feedback['check'] = '如果两列交换，符号会怎样？'
        self.assertIn('stale', str(dr.validate(self.book)))

    def test_wrong_part_or_missing_cue_is_blocked(self):
        for change in [dict(partId='a'),dict(reason='同上'),dict(partId=None),
                       dict(exampleTitle=''),dict(check=self.feedback['reason']),dict(unexpected=True)]:
            with self.subTest(change=change):
                self.step['feedback'] = {**self.feedback, **change}
                self.assertIn('whySteps', str(self.errors()))
        self.step['feedback'] = self.feedback
        self.step.pop('match')
        self.assertIn('whySteps', str(self.errors()))

    def test_stale_or_unavailable_answer_cannot_be_quoted(self):
        for ref in [dict(block=0),dict(block=3,quote='陈旧的补充数据'),dict(block=42),dict(block=3)]:
            with self.subTest(ref=ref):
                self.sol['conclusion'] = ref
                self.assertIn('whySteps', str(self.errors()))
        self.sol['conclusion'] = dict(block=3,quote='行列式')
        self.sol['status'] = 'pending'
        self.assertIn('whySteps', str(self.errors()))

    def test_optional_link_requires_a_local_example(self):
        self.guide.pop('explore')
        self.assertIn('whySteps', str(self.errors()))
        self.feedback.pop('exampleTitle')
        self.assertNotIn('whySteps', str(self.errors()))

    def test_legacy_advice_not_required_to_add_fields(self):
        self.step.pop('feedback')
        self.assertFalse(self.errors())
