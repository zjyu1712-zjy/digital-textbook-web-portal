"""Synthetic regressions for the read-only learning selection CLI."""
import copy
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[1] / 'scripts' / 'select_learning_records.py'
TABLES = ('drafts', 'attempts', 'attachments', 'progress', 'notes', 'events', 'versions', 'settings')


def question(qid='q1', version='q-v1', answer_version='a-v1'):
    return {'id': qid, 'version': version, 'prompt': [{'type': 'paragraph', 'text': 'Synthetic question'}],
            'parts': [{'id': 'p1', 'fields': [{'id': 'f1', 'kind': 'text'}]}],
            'answer': {'version': answer_version, 'blocks': [{'type': 'paragraph', 'text': 'Synthetic reference'}]}}


def event(eid='e1', value='unclear', at='2026-01-01T10:00:00.000Z', qid='q1', **extra):
    return dict({'id': eid, 'courseId': 'synthetic-course', 'questionId': qid,
                 'questionVersion': 'q-v1', 'answerVersion': 'a-v1',
                 'type': 'prep-reading', 'value': value, 'at': at}, **extra)


def attempt(aid='a1', at='2026-01-01T09:00:00.000Z', **extra):
    q = question()
    return dict({'id': aid, 'courseId': 'synthetic-course', 'questionId': 'q1',
                 'questionVersion': 'q-v1', 'referenceAnswerVersion': 'a-v1',
                 'questionSnapshot': q, 'referenceAnswer': copy.deepcopy(q['answer']),
                 'userAnswer': {'f1': 'Original submitted response'}, 'attachments': [],
                 'judgment': {'status': 'self'}, 'submittedAt': at,
                 'customPreservedField': {'anything': [1, 2]}}, **extra)


class LearningSelectionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.backup = {'format': 'digital-textbook-backup', 'formatVersion': 1,
                       'course': {'id': 'synthetic-course', 'version': 'book-v1'},
                       'tables': {name: [] for name in TABLES}}
        self.backup['tables']['events'] = [event()]
        self.course = {'id': 'synthetic-course', 'version': 'book-v1', 'questions': [question()]}

    def run_selector(self, expected=0):
        backup_path = self.root / 'backup.json'
        course_path = self.root / 'course.json'
        output_path = self.root / 'selection.json'
        backup_path.write_text(json.dumps(self.backup), encoding='utf-8')
        course_path.write_text(json.dumps(self.course), encoding='utf-8')
        before = backup_path.read_bytes()
        result = subprocess.run([sys.executable, str(SCRIPT), str(backup_path), '--course',
                                 str(course_path), '--status', 'unclear', '--out', str(output_path)],
                                capture_output=True, text=True)
        self.assertEqual(result.returncode, expected, result.stderr)
        self.assertEqual(backup_path.read_bytes(), before, 'selector changed its source')
        self.assertNotIn('Traceback', result.stderr)
        if expected in (0, 2):
            self.assertTrue(output_path.exists(), 'selector did not produce its selection report: ' + result.stderr)
        data = json.loads(output_path.read_text()) if output_path.exists() else None
        if data is not None:
            self.assertEqual(data['sourceBackupSha256'], hashlib.sha256(before).hexdigest())
        return data, result

    def test_understood_after_unclear_is_no_longer_selected(self):
        self.backup['tables']['events'].append(event('e2', 'understood', '2026-01-01T11:00:00Z'))
        data, _ = self.run_selector()
        self.assertEqual(data['entries'], [])
        self.assertEqual(data['selectedQuestionIds'], [])

    def test_unsubmitted_question_is_selected_from_same_version_course(self):
        data, _ = self.run_selector()
        entry = data['entries'][0]
        self.assertEqual(data['format'], 'digital-textbook-learning-selection')
        self.assertEqual(data['version'], 1)
        self.assertEqual(entry['id'], 'q1')
        self.assertEqual(entry['questionId'], 'q1')
        self.assertEqual(entry['currentStatus'], 'unclear')
        self.assertFalse(entry['submitted'])
        self.assertIsNone(entry['latestAttempt'])
        self.assertEqual(entry['questionSnapshot'], self.course['questions'][0])
        self.assertEqual(entry['referenceAnswer'], self.course['questions'][0]['answer'])
        self.assertIsNone(entry['userAnswer'])
        self.assertTrue(entry['provenance'])
        self.assertTrue(data['selectionSummary']['complete'])

    def test_latest_matching_attempt_preserves_original_snapshot_and_user_answer(self):
        old = attempt('a-old', '2026-01-01T08:00:00Z')
        latest = attempt('a-new', '2026-01-01T09:00:00Z', answers={'f1': 'Wrong field'})
        self.backup['tables']['attempts'] = [latest, old]
        self.course['version'] = 'book-v2'
        self.course['questions'] = [question(version='q-v2', answer_version='a-v2')]
        data, _ = self.run_selector()
        entry = data['entries'][0]
        self.assertTrue(entry['submitted'])
        self.assertEqual(entry['latestAttempt'], latest)
        self.assertEqual(entry['questionSnapshot'], latest['questionSnapshot'])
        self.assertEqual(entry['referenceAnswer'], latest['referenceAnswer'])
        self.assertEqual(entry['userAnswer'], {'f1': 'Original submitted response'})

    def test_attempt_answers_field_cannot_replace_missing_user_answer(self):
        broken = attempt(answers={'f1': 'Wrong field'})
        del broken['userAnswer']
        self.backup['tables']['attempts'] = [broken]
        data, _ = self.run_selector(expected=2)
        self.assertEqual(data['entries'], [])
        self.assertEqual(data['selectedQuestionIds'], ['q1'])
        self.assertEqual(data['unresolved'][0]['questionId'], 'q1')

    def test_attempt_with_missing_version_cannot_be_relabelled_unsubmitted(self):
        broken = attempt()
        del broken['referenceAnswerVersion']
        self.backup['tables']['attempts'] = [broken]
        data, _ = self.run_selector(expected=2)
        self.assertEqual(data['entries'], [])
        self.assertEqual(data['unresolved'][0]['reason'], 'missing-attempt-version')

    def test_submitted_draft_without_attempt_cannot_be_relabelled_unsubmitted(self):
        self.backup['tables']['drafts'] = [{'id': 'missing-attempt', 'questionId': 'q1',
                                          'questionVersion': 'q-v1', 'answerVersion': 'a-v1',
                                          'answers': {'f1': 'Recorded submission'}, 'attachments': [],
                                          'updatedAt': '2026-01-01T09:00:00Z',
                                          'submittedAt': '2026-01-01T09:30:00Z'}]
        data, _ = self.run_selector(expected=2)
        self.assertEqual(data['entries'], [])
        self.assertEqual(data['unresolved'][0]['reason'], 'submitted-draft-without-matching-attempt')

    def test_actual_instants_win_over_array_order_and_lexical_timestamp_order(self):
        self.backup['tables']['events'] = [event('new', 'unclear', '2026-01-01T02:30:00Z'),
                                          event('old', 'understood', '2026-01-01T10:00:00+08:00')]
        data, _ = self.run_selector()
        self.assertEqual(data['entries'][0]['sourceEvent']['id'], 'new')

    def test_foreign_record_cannot_override_local_status(self):
        self.backup['tables']['events'].append(event('foreign', 'understood',
                                                  '2026-01-02T10:00:00Z', courseId='another-course'))
        self.backup['tables']['attempts'] = [attempt(courseId='another-course')]
        data, _ = self.run_selector()
        self.assertEqual(data['selectedQuestionIds'], ['q1'])
        self.assertFalse(data['entries'][0]['submitted'])
        self.assertEqual(data['selectionSummary']['ignoredForeignRecords'], 2)

    def test_absent_record_course_id_uses_backup_course_identity(self):
        del self.backup['tables']['events'][0]['courseId']
        data, _ = self.run_selector()
        self.assertEqual(data['selectedQuestionIds'], ['q1'])

    def test_course_identity_mismatch_fails_without_output(self):
        self.course['id'] = 'another-course'
        data, _ = self.run_selector(expected=1)
        self.assertIsNone(data)

    def test_wrong_question_answer_or_course_version_is_unresolved(self):
        for field in ('question', 'answer', 'course'):
            with self.subTest(field=field):
                self.course = {'id': 'synthetic-course', 'version': 'book-v1', 'questions': [question()]}
                if field == 'question':
                    self.course['questions'][0]['version'] = 'q-v2'
                elif field == 'answer':
                    self.course['questions'][0]['answer']['version'] = 'a-v2'
                else:
                    self.course['version'] = 'book-v2'
                data, _ = self.run_selector(expected=2)
                self.assertEqual(data['entries'], [])
                self.assertEqual(data['selectedQuestionIds'], ['q1'])
                self.assertFalse(data['selectionSummary']['complete'])

    def test_missing_question_is_reported_instead_of_dropped(self):
        self.course['questions'] = []
        data, _ = self.run_selector(expected=2)
        self.assertEqual(data['selectedQuestionIds'], ['q1'])
        self.assertEqual(data['unresolved'][0]['questionId'], 'q1')

    def test_new_version_understood_replaces_old_version_unclear(self):
        self.backup['tables']['events'].append(event('e2', 'understood', '2026-01-02T10:00:00Z',
                                                  questionVersion='q-v2', answerVersion='a-v2'))
        data, _ = self.run_selector()
        self.assertEqual(data['selectedQuestionIds'], [])

    def test_latest_wrong_version_attempt_does_not_replace_matching_snapshot(self):
        good = attempt('matching')
        bad = attempt('newer', '2026-01-02T10:00:00Z', questionVersion='q-v2')
        bad['questionSnapshot']['version'] = 'q-v2'
        self.backup['tables']['attempts'] = [good, bad]
        data, _ = self.run_selector()
        self.assertEqual(data['entries'][0]['latestAttempt']['id'], 'matching')

    def test_same_instant_different_statuses_are_unresolved_deterministically(self):
        other = event('e2', 'understood', '2026-01-01T18:00:00+08:00')
        self.backup['tables']['events'].append(other)
        first, _ = self.run_selector(expected=2)
        self.backup['tables']['events'].reverse()
        second, _ = self.run_selector(expected=2)
        self.assertEqual(first['entries'], [])
        self.assertEqual(first['unresolved'], second['unresolved'])
        self.assertEqual(first['unresolved'][0]['reason'], 'ambiguous-latest-event')
        self.assertTrue(first['tieHandling'])

    def test_identical_status_tie_is_selected_and_reported(self):
        self.backup['tables']['events'].append(event('e2'))
        data, _ = self.run_selector()
        self.assertEqual(data['selectedQuestionIds'], ['q1'])
        self.assertTrue(data['tieHandling'])

    def test_same_id_different_contents_is_never_overwritten(self):
        self.backup['tables']['events'].append(event('e1', 'understood'))
        data, _ = self.run_selector(expected=2)
        self.assertEqual(data['entries'], [])
        self.assertEqual(len(data['conflicts'][0]['records']), 2)
        self.assertEqual(data['unresolved'][0]['reason'], 'duplicate-record-id')

    def test_unknown_event_type_never_becomes_a_reading_status(self):
        self.backup['tables']['events'].append(event('other', 'understood',
                                                  '2026-01-02T10:00:00Z', type='invented-event'))
        data, _ = self.run_selector()
        self.assertEqual(data['selectedQuestionIds'], ['q1'])
        self.assertEqual(data['selectionSummary']['ignoredEventTypes'], {'invented-event': 1})

    def test_legacy_reading_and_unseen_reset_are_supported(self):
        self.backup['tables']['events'][0]['type'] = 'sprint-reading'
        data, _ = self.run_selector()
        self.assertEqual(data['selectedQuestionIds'], ['q1'])
        self.backup['tables']['events'].append(event('reset', 'unseen', '2026-01-02T10:00:00Z'))
        data, _ = self.run_selector()
        self.assertEqual(data['selectedQuestionIds'], [])

    def test_unknown_latest_value_and_missing_version_are_unresolved(self):
        for change in ({'value': 'maybe'}, {'questionVersion': None}):
            with self.subTest(change=change):
                self.backup['tables']['events'] = [event(**change)]
                data, _ = self.run_selector(expected=2)
                self.assertEqual(data['entries'], [])
                self.assertEqual(data['unresolved'][0]['questionId'], 'q1')

    def test_latest_matching_unsubmitted_draft_answers_are_preserved(self):
        self.backup['tables']['drafts'] = [{'id': 'draft1', 'courseId': 'synthetic-course',
                                           'questionId': 'q1', 'questionVersion': 'q-v1',
                                           'answerVersion': 'a-v1', 'answers': {'f1': 'Still thinking'},
                                           'attachments': [], 'updatedAt': '2026-01-01T09:00:00Z'}]
        data, _ = self.run_selector()
        self.assertFalse(data['entries'][0]['submitted'])
        self.assertEqual(data['entries'][0]['userAnswer'], {'f1': 'Still thinking'})

    def test_draft_with_missing_version_is_reported_instead_of_losing_answers(self):
        draft = {'id': 'draft1', 'questionId': 'q1', 'questionVersion': 'q-v1',
                 'answers': {'f1': 'Unbound response'}, 'attachments': [],
                 'updatedAt': '2026-01-01T09:00:00Z'}
        self.backup['tables']['drafts'] = [draft]
        data, _ = self.run_selector(expected=2)
        self.assertEqual(data['entries'], [])
        self.assertEqual(data['unresolved'][0]['reason'], 'missing-draft-version')
        self.assertEqual(data['unresolved'][0]['candidateDrafts'], [draft])

    def test_same_attempt_draft_content_conflict_is_preserved_and_reported(self):
        submitted = attempt()
        draft = {'id': 'a1', 'questionId': 'q1', 'questionVersion': 'q-v1', 'answerVersion': 'a-v1',
                 'answers': {'f1': 'Conflicting saved response'}, 'attachments': [],
                 'updatedAt': '2026-01-01T09:00:00Z', 'submittedAt': submitted['submittedAt']}
        self.backup['tables']['attempts'] = [submitted]
        self.backup['tables']['drafts'] = [draft]
        data, _ = self.run_selector(expected=2)
        self.assertEqual(data['entries'], [])
        self.assertEqual(data['unresolved'][0]['reason'], 'draft-attempt-conflict')
        self.assertEqual(data['conflicts'][0]['records'], [draft, submitted])

    def test_ambiguous_latest_attempt_does_not_pick_a_user_answer(self):
        self.backup['tables']['attempts'] = [attempt('a1'), attempt('a2', userAnswer={'f1': 'Different'})]
        data, _ = self.run_selector(expected=2)
        self.assertEqual(data['entries'], [])
        self.assertEqual(data['unresolved'][0]['reason'], 'ambiguous-latest-attempt')

    def test_invalid_structure_or_timestamp_has_readable_error_and_no_output(self):
        self.backup['tables']['events'][0]['at'] = 'tomorrow'
        data, result = self.run_selector(expected=1)
        self.assertIsNone(data)
        self.assertIn('at', result.stderr)

    def test_unencodable_record_has_readable_error_and_no_partial_output(self):
        self.backup['tables']['events'][0]['note'] = '\ud800'
        data, _ = self.run_selector(expected=1)
        self.assertIsNone(data)

    def test_output_may_not_overwrite_backup_course_symlink_or_hardlink(self):
        for target in ('backup', 'course', 'symlink', 'hardlink'):
            with self.subTest(target=target):
                backup_path = self.root / 'backup.json'
                course_path = self.root / 'course.json'
                backup_path.write_text(json.dumps(self.backup))
                course_path.write_text(json.dumps(self.course))
                before_backup, before_course = backup_path.read_bytes(), course_path.read_bytes()
                output_path = backup_path if target == 'backup' else course_path
                if target in ('symlink', 'hardlink'):
                    output_path = self.root / target
                    if target == 'symlink':
                        output_path.symlink_to(backup_path)
                    else:
                        os.link(backup_path, output_path)
                result = subprocess.run([sys.executable, str(SCRIPT), str(backup_path), '--course',
                                         str(course_path), '--status', 'unclear', '--out', str(output_path)],
                                        capture_output=True, text=True)
                self.assertEqual(result.returncode, 1, result.stderr)
                self.assertEqual(backup_path.read_bytes(), before_backup)
                self.assertEqual(course_path.read_bytes(), before_course)

    def test_invalid_input_does_not_replace_existing_result(self):
        output = self.root / 'selection.json'
        output.write_text('KEEP PREVIOUS RESULT')
        self.backup['tables']['events'] = 'invalid'
        backup_path, course_path = self.root / 'backup.json', self.root / 'course.json'
        backup_path.write_text(json.dumps(self.backup))
        course_path.write_text(json.dumps(self.course))
        result = subprocess.run([sys.executable, str(SCRIPT), str(backup_path), '--course', str(course_path),
                                 '--status', 'unclear', '--out', str(output)], capture_output=True, text=True)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(output.read_text(), 'KEEP PREVIOUS RESULT')


if __name__ == '__main__':
    unittest.main()
