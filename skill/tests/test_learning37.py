"""Feedback belongs to one objective field. Check untouched control and mutations."""
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
import deep_reading


class Guidance37(unittest.TestCase):
    def setUp(self):
        self.d = json.loads((ROOT/'examples/subjects-course.json').read_bytes())
        self.d['sourceIntegrity']['profile'] = '3.7'
        self.steps = self.d['deepReading']['s-statistics']['whySteps']
        self.step = next(t for t in self.steps if t.get('match', {}).get('fieldId') == 'after_mean')

    def check_feedback(self):
        self.d['deepReading']['s-statistics']['review']['fingerprint'] = deep_reading.fingerprints(self.d)['s-statistics']
        return [e for e in deep_reading.validate(self.d) if 'whySteps' in e]

    def test_no_sibling_answer_in_cue(self):
        self.assertEqual(self.check_feedback(), [])
        for key in ['check', 'selfCheck', 'reason']:
            with self.subTest(key=key):
                current = self.step['feedback'][key]
                self.step['feedback'][key] = current + '中位数为 7 分钟。'
                self.assertTrue(self.check_feedback())
                self.step['feedback'][key] = current

    def test_unrelated_numbers_allowed_but_not_sibling_equation(self):
        self.step['feedback']['selfCheck'] = '先排好顺序，对照中位数的位置，再考虑七分钟和 7 条记录的不同。'
        self.assertEqual(self.check_feedback(), [])
        self.step['question'] = '中位数（分钟）＝７，求均值还需要哪些量？'
        self.assertTrue(self.check_feedback())
        self.d['sourceIntegrity']['profile'] = '3.6'
        self.assertEqual(self.check_feedback(), [])
