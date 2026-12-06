"""Synthetic coverage, prerequisite and budget counterexamples for prep mode."""
import copy
import json
from pathlib import Path
import sys
import unittest
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from preparation import report_preparation, validate_preparation

class PreparationTests(unittest.TestCase):
    def setUp(self):
        self.course = json.loads((ROOT/'tests/fixtures/preparation.json').read_text())
        self.p = self.course['preparation']
    def test_absent_preserves_textbook(self):
        self.course.pop('preparation')
        self.assertEqual(report_preparation(self.course)['status'], 'not-configured')
        self.assertEqual(validate_preparation(self.course), [])
    def test_example_covers_all_six(self):
        r = report_preparation(self.course)
        self.assertEqual(r['errors'], [])
        self.assertEqual(r['counts']['targetQuestions'], 6)
        self.assertEqual(r['schedule'][0]['estimatedMinutes'], 41)
        self.assertTrue(r['budgetFeasible'])
    def test_target_and_unit_omission_detected(self):
        self.p['targetQuestionIds'].remove('q6')
        self.assertTrue(any('all-provided' in x for x in validate_preparation(self.course)))
        self.p['targetQuestionIds'].append('q6')
        self.p['units'][1]['questionIds'].remove('q6')
        self.assertTrue(any('q6' in x for x in validate_preparation(self.course)))
    def test_duplicate_primary_unit_is_invalid(self):
        self.p['units'][1]['questionIds'].append('q1')
        self.assertTrue(any('multiple units' in x for x in validate_preparation(self.course)))
    def test_no_fabricated_question_and_lesson_ids(self):
        self.p['units'][0]['sectionIds']=['missing']
        self.p['targetQuestionIds'].append('missing-q')
        self.assertTrue(any('unknown' in x for x in validate_preparation(self.course)))
    def test_prerequisite_cannot_be_later_or_cycle(self):
        self.p['units'][0]['prerequisiteIds']=['u2']
        self.assertTrue(any('precede' in x for x in validate_preparation(self.course)))
    def test_representative_must_be_in_unit(self):
        self.p['units'][0]['representativeQuestionIds']=['q5']
        self.assertTrue(any('representative' in x for x in validate_preparation(self.course)))
    def test_schedule_cannot_drop_or_repeat_unit(self):
        self.p['schedule'][0]['unitIds']=['u1','u1']
        self.assertTrue(validate_preparation(self.course))
    def test_overrun_is_reported_without_deleting_questions(self):
        self.p['schedule'][0]['availableMinutes']=20
        before=copy.deepcopy(self.course)
        r=report_preparation(self.course)
        self.assertEqual(r['status'],'ready')
        self.assertFalse(r['budgetFeasible'])
        self.assertTrue(any('budget-overrun' in x for x in r['warnings']))
        self.assertEqual(before,self.course)
    def test_unbudgeted_is_not_called_feasible(self):
        self.p['schedule']=[]
        self.assertIsNone(report_preparation(self.course)['budgetFeasible'])
    def test_selected_scope_need_not_include_unselected_bank(self):
        self.p['coverageGoal']='selected'
        self.p['targetQuestionIds']=['q1','q2','q3']
        self.p['units']=self.p['units'][:1]
        self.p['schedule'][0]['unitIds']=['u1']
        self.assertEqual(validate_preparation(self.course),[])
    def test_malformed_fields_are_errors_not_exceptions(self):
        for field,value in [('units',None),('schedule','bad'),('targetQuestionIds',{}),('bankSourceIds',[{}])]:
            c=copy.deepcopy(self.course);c['preparation'][field]=value
            with self.subTest(field=field):self.assertTrue(validate_preparation(c))
        self.p['units'][0]['minutes']['scan']=float('nan')
        self.assertTrue(validate_preparation(self.course))
    def test_missing_and_invalid_prerequisites_do_not_pass_or_crash(self):
        self.p['units'][0].pop('prerequisiteIds')
        self.assertTrue(validate_preparation(self.course))
        self.p['units'][0]['prerequisiteIds']=None
        self.assertTrue(validate_preparation(self.course))
    def test_invalid_ids_do_not_crash_schedule_check(self):
        self.p['units'][1]['id']=[]
        self.assertTrue(validate_preparation(self.course))
    def test_only_documented_time_fields_are_allowed(self):
        self.p['units'][0]['minutes']['extra']='bad'
        self.assertTrue(validate_preparation(self.course))
    def test_large_minutes_never_become_infinity(self):
        for value in (10**400, 1e308):
            c=copy.deepcopy(self.course)
            c['preparation']['units'][0]['minutes']={k:value for k in ('learn','scan','practice','review')}
            with self.subTest(value=str(value)[:20]):
                report=report_preparation(c)
                self.assertTrue(report['errors'])
                json.dumps(report,allow_nan=False)
    def test_mixed_numeric_sum_overflow_is_reported(self):
        self.p['units'][0]['minutes']={'learn':10**308,'scan':10**308,'practice':0.5,'review':0}
        report=report_preparation(self.course)
        self.assertTrue(report['errors'])
        json.dumps(report,allow_nan=False)
    def test_questions_need_direct_learning_link(self):
        self.course['questions'][0]['knowledgeIds']=['weighted']
        self.assertTrue(any('knowledge link' in x for x in validate_preparation(self.course)))

if __name__=='__main__':unittest.main()
