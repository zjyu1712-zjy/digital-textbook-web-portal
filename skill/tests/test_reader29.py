"""A linked comparison takes an explicit value, never an expression inferred from prose."""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
import deep_reading as dr

class LinkedPrediction(unittest.TestCase):
    def setUp(self):
        self.book = json.loads((ROOT/'examples/subjects-course.json').read_text(encoding='utf-8'))
        self.guide = self.book['deepReading']['s-models']

    def refreshed(self):
        for sid, token in dr.fingerprints(self.book).items():
            self.book['deepReading'][sid]['review']['fingerprint'] = token
        return dr.validate(self.book)

    def test_reject_script_and_unreachable_values(self):
        for value in ['20', 'x+1', True, -61, 101, None, 1.5]:
            self.guide['coach']['demoValue'] = value
            self.assertIn('demoValue', str(self.refreshed()), value)
        self.guide['coach']['demoValue'] = -60
        self.assertEqual(self.refreshed(), [])
        self.guide.pop('explore')
        self.assertIn('demoValue', str(self.refreshed()))

    def test_new_link_is_optional_and_bound(self):
        self.guide['coach'].pop('demoValue', None)
        self.assertEqual(self.refreshed(), [])
        self.guide['coach']['demoValue'] = 20
        self.assertIn('stale', str(dr.validate(self.book)))
        self.assertEqual(self.refreshed(), [])

    def test_widget_domains_and_scenario_indices(self):
        for sid, good, bad in [('s-math',-2,7),('s-accounting',1,-1),
                                ('s-theory',2,3),('s-statistics',30,31)]:
            c = self.book['deepReading'][sid]['coach']
            c['demoValue'] = bad
            self.assertIn('demoValue', str(self.refreshed()), sid)
            c['demoValue'] = good
            self.assertEqual(self.refreshed(), [], sid)

    def test_missing_measurement_and_preparation_limits(self):
        for file, cases in [('examples/demo-course.json',[('k-mean',0,2)]),
                            ('tests/fixtures/preparation.json',[('ratio',30,101),('weighted',3,0)])]:
            self.book = json.loads((ROOT/file).read_text(encoding='utf-8'))
            for sid, good, bad in cases:
                c = self.book['deepReading'][sid]['coach']
                c['demoValue'] = bad
                self.assertIn('demoValue', str(self.refreshed()))
                c['demoValue'] = good
                self.assertEqual(self.refreshed(), [])
