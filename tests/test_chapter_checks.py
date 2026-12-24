"""Actual scope, rather than a global success label, determines chapter evidence."""
import copy
import hashlib
from pathlib import Path
import tempfile
from types import SimpleNamespace
import unittest

from portal.chapter_checks import browser_chapter_records, missing_teaching_checks


class ChapterCheckTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / 'book.html'
        self.path.write_text('<!doctype html><title>Self-authored test fixture</title>')
        self.course = {'chapters': [{'id':'ch1','sections':[{'id':'k1'},{'id':'k2'}]},
                                    {'id':'ch2','sections':[{'id':'k3'}]}],
                       'questions':[{'id':'q1','chapterIds':['ch1']}, {'id':'q2','chapterIds':['ch2']}]}
        self.pipeline = SimpleNamespace(chapter_binding=lambda course, inventory, chapter:
            {'version':1,'fingerprint':chapter,'rendererFingerprint':'test-only'})
        self.report = {'status':'pass','opening':'file://','file':str(self.path.resolve()),
            'browser':'test-only-process-double','sha256':hashlib.sha256(self.path.read_bytes()).hexdigest(),
            'checks':[{'name':name,'status':'pass'} for name in
                      ('all-routes-layout', 'study-modes-ch1-1440', 'study-modes-ch1-390')],
            'scope':{'chapters':['ch1'],'questions':['q1'],'exercisedQuestions':['q1']}}

    def tearDown(self):
        self.tmp.cleanup()

    def records(self, report=None):
        return browser_chapter_records(self.pipeline, self.course, {}, report or self.report, self.path)

    def test_opened_chapter_and_questions_only(self):
        rows = self.records()
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['chapterId'], 'ch1')
        self.assertEqual(rows[0]['targetIds'], ['k1','k2','q1'])
        self.assertEqual(rows[0]['kind'], 'offline')
        self.assertEqual(rows[0]['artifactSHA256'], self.report['sha256'])
        self.assertIn('q1', rows[0]['evidence'])

    def test_plain_sections_require_full_focus_and_recap_checks_at_both_widths(self):
        for width in (1440, 390):
            name = f'study-modes-ch1-{width}'
            with self.subTest(width=width):
                self.assertIn(name, self.records()[0]['checks'])
                report = copy.deepcopy(self.report)
                next(c for c in report['checks'] if c['name'] == name)['status'] = 'fail'
                with self.assertRaisesRegex(ValueError, '学习模式'):
                    self.records(report)

    def test_question_only_check_does_not_certify_chapter_sections(self):
        self.report['scope']['chapters'] = []
        self.assertEqual(self.records()[0]['targetIds'], ['q1'])

    def test_global_recall_and_backup_evidence_cannot_certify_individual_chapters(self):
        self.course['chapters'] = self.course['chapters'][:1]
        self.course['questions'] = self.course['questions'][:1]
        names = ('notebook-offline-reopen', 'recall-draft', 'recall-process-reopen',
                 'browser-process-reopen', 'actual-backup-download', 'backup-import-dedupe-conflict',
                 'three-immutable-attempts')
        self.report['checks'].extend({'name': name, 'status': 'pass'} for name in names)
        self.assertFalse(missing_teaching_checks(self.course, self.report, self.path))
        self.assertTrue(set(names).isdisjoint(self.records()[0]['checks']))
        for name in names:
            for status in ('fail', 'not_applicable', 'unverified'):
                with self.subTest(name=name, status=status):
                    conflict = copy.deepcopy(self.report)
                    conflict['checks'].append({'name': name, 'status': status})
                    self.assertIn(name, missing_teaching_checks(self.course, conflict, self.path))

    def test_lessons_without_questions_require_recall_but_no_synthetic_attempts(self):
        self.course['chapters'] = self.course['chapters'][:1]
        self.course['questions'] = []
        self.report['scope'] = {'chapters': ['ch1'], 'questions': [], 'exercisedQuestions': []}
        self.report['checks'].extend({'name': name, 'status': 'pass'} for name in
                                     ('notebook-offline-reopen', 'recall-draft', 'browser-process-reopen',
                                      'actual-backup-download', 'backup-import-dedupe-conflict'))
        self.report['checks'].append({'name': 'three-immutable-attempts', 'status': 'not_applicable'})
        self.assertIn('recall-process-reopen', missing_teaching_checks(self.course, self.report, self.path))
        self.report['checks'].append({'name': 'recall-process-reopen', 'status': 'pass'})
        self.assertFalse(missing_teaching_checks(self.course, self.report, self.path))

    def test_shared_component_tests_are_not_chapter_verification(self):
        self.report['checks'] = [{'name':'three-immutable-attempts','status':'pass'}]
        self.assertEqual(self.records(), [])

    def test_legacy_or_failed_report_never_gains_chapter_success(self):
        original = copy.deepcopy(self.report)
        self.report.pop('scope')
        self.assertEqual(self.records(), [])
        original['status'] = 'fail'
        self.assertEqual(self.records(original), [])

    def test_changed_html_or_online_report_is_rejected(self):
        self.path.write_text('changed content')
        with self.assertRaisesRegex(ValueError, '不匹配'):
            self.records()
        self.report['sha256'] = hashlib.sha256(self.path.read_bytes()).hexdigest()
        self.report['opening'] = 'http://'
        with self.assertRaisesRegex(ValueError, '不匹配'):
            self.records()

    def test_unknown_targets_and_inflated_exercise_scope_are_rejected(self):
        self.report['scope']['chapters'].append('unknown')
        with self.assertRaisesRegex(ValueError, '无效'):
            self.records()
        self.report['scope']['chapters'].pop()
        self.report['scope']['exercisedQuestions'].append('q2')
        with self.assertRaisesRegex(ValueError, '作答'):
            self.records()


if __name__ == '__main__':
    unittest.main()
