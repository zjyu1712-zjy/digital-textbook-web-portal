"""Synthetic contracts: no real learner records or network model requests."""
import copy
import json
from pathlib import Path
import sys
import tempfile
import types
import unittest

from portal.preparation import build_preparation


def sample_course():
    return {
        'id': 'synthetic-preparation',
        'title': '合成方法练习',
        'sources': [{'id': 'bank', 'role': 'question_bank'},
                    {'id': 'textbook', 'role': 'textbook'}],
        'chapters': [
            {'id': 'c1', 'title': '比例', 'sections': [
                {'id': 's1', 'title': '按比例还原数量', 'blocks': [
                    {'type': 'paragraph', 'text': '25%是每100份中的25份。总量乘比例得到部分量。'}]}]},
            {'id': 'c2', 'title': '应用', 'sections': [
                {'id': 's2', 'title': '求原来的总量', 'blocks': [
                    {'type': 'paragraph', 'text': '部分量除以非零比例得到总量；先核对基数和单位。'}]}]},
        ],
        'questions': [
            {'id': 'q1', 'number': '原题1', 'title': '求部分量', 'origin': 'auxiliary_exercise',
             'chapterIds': ['c1'], 'knowledgeIds': ['s1'],
             'sourceRefs': [{'sourceId': 'bank', 'locator': '第1题'}],
             'prompt': [{'type': 'paragraph', 'text': '80件中的25%有多少件？'}],
             'answer': {'blocks': [{'type': 'paragraph', 'text': '80×0.25=20件。'}]}},
            {'id': 'q2', 'number': '原题2', 'title': '求总量', 'origin': 'auxiliary_exercise',
             'chapterIds': ['c2'], 'knowledgeIds': ['s1', 's2'],
             'sourceRefs': [{'sourceId': 'bank', 'locator': '第2题'}],
             'prompt': [{'type': 'paragraph', 'text': '20件占25%，总共多少件？'}],
             'answer': {'blocks': [{'type': 'paragraph', 'text': '20÷0.25=80件。'}]}},
            {'id': 'q3', 'number': '教材例题', 'title': '辅助例题', 'origin': 'textbook_example',
             'chapterIds': ['c1'], 'knowledgeIds': ['s1'],
             'sourceRefs': [{'sourceId': 'textbook', 'locator': '例题1'}],
             'prompt': [{'type': 'paragraph', 'text': '教材题保持在教材中。'}]},
        ],
    }


def sample_units():
    return [
        {'id': 'u1', 'title': '从比例求部分量', 'goal': '说明基数并计算部分量',
         'sectionIds': ['s1'], 'prerequisiteIds': [],
         'representativeQuestionIds': ['q1'], 'questionIds': ['q1'],
         'minutes': {'learn': 10, 'scan': 5, 'practice': 10, 'review': 5}},
        {'id': 'u2', 'title': '从部分量反推总量', 'goal': '检查比例非零并反推总量',
         'sectionIds': ['s1', 's2'], 'prerequisiteIds': ['u1'],
         'representativeQuestionIds': ['q2'], 'questionIds': ['q2'],
         'minutes': {'learn': 10, 'scan': 5, 'practice': 10, 'review': 5}},
    ]


class PlanModel:
    """The only test double is the external model; skill validation remains real."""
    def __init__(self, units=None, response=None, review=None):
        self.response = response if response is not None else {'units': sample_units() if units is None else units}
        self.review = review if review is not None else {
            'pass': True, 'evidence': '合成审查证据：先理解比例，再反推总量；预算为估算。', 'issues': []}
        self.requests = []
        self.images = {}

    def ask(self, stage, instructions, data, images=()):
        self.requests.append((stage, copy.deepcopy(data)))
        self.images[stage] = tuple(images)
        if stage == 'preparation-plan':
            return copy.deepcopy(self.response)
        if stage.startswith('preparation-review:'):
            return copy.deepcopy(self.review)
        raise AssertionError('Unexpected model stage: ' + stage)


class PreparationTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.course = sample_course()
        self.manifest = {'learningTask': 'exam-prep', 'learner': '零基础学习者',
                         'studyDays': 2, 'minutesPerDay': 30}

    def build(self, model=None, **kwargs):
        return build_preparation(self.course, self.manifest, model or PlanModel(),
                                 '合成测试规则', self.root, **kwargs)

    def test_bank_targets_and_requested_budget_are_program_owned(self):
        before = copy.deepcopy(self.course)
        prep = self.build()
        self.assertIsInstance(prep, dict)
        self.assertEqual(prep['targetQuestionIds'], ['q1', 'q2'])
        self.assertEqual(prep['bankSourceIds'], ['bank'])
        self.assertEqual(prep['learner'], '零基础学习者')
        self.assertEqual(prep['mode'], 'exam-prep')
        self.assertEqual(prep['coverageGoal'], 'all-provided')
        self.assertEqual([day['unitIds'] for day in prep['schedule']], [['u1'], ['u2']])
        self.assertEqual([day['availableMinutes'] for day in prep['schedule']], [30, 30])
        self.assertEqual(self.course, before)

    def test_missing_or_extra_bank_questions_cannot_pass(self):
        for member in (None, 'q3', 'unknown-question'):
            with self.subTest(member=member):
                units = sample_units()
                if member is None:
                    units.pop()
                else:
                    units[1]['questionIds'] = [member]
                    units[1]['representativeQuestionIds'] = [member]
                with self.assertRaises(ValueError):
                    self.build(PlanModel(units=units))

    def test_model_cannot_change_target_learner_or_budget(self):
        for field, value in [('targetQuestionIds', ['q1']), ('learner', '不同学习者'),
                             ('schedule', [{'availableMinutes': 5000}])]:
            with self.subTest(field=field):
                with self.assertRaises(ValueError):
                    self.build(PlanModel(response={'units': sample_units(), field: value}))

    def test_over_budget_retains_all_questions_and_reports_warning(self):
        self.manifest.update(studyDays=1, minutesPerDay=10)
        prep = self.build()
        self.assertIsInstance(prep, dict)
        self.assertEqual(prep['targetQuestionIds'], ['q1', 'q2'])
        self.assertEqual(prep['schedule'][0]['availableMinutes'], 10)
        self.assertEqual(prep['schedule'][0]['unitIds'], ['u1', 'u2'])
        report = json.loads((self.root / 'checks/preparation.json').read_text())
        self.assertFalse(report['budgetFeasible'])
        self.assertEqual(report['schedule'][0]['overrunMinutes'], 50)
        self.assertTrue(report['warnings'])

    def test_prerequisites_must_precede_units(self):
        with self.assertRaises(ValueError):
            self.build(PlanModel(units=list(reversed(sample_units()))))

    def test_unused_days_do_not_duplicate_units_or_create_invalid_empty_sessions(self):
        self.manifest = {'learningTask': 'exam-prep'}
        prep = self.build()
        self.assertEqual([day['unitIds'] for day in prep['schedule']], [['u1'], ['u2']])
        self.assertEqual([day['availableMinutes'] for day in prep['schedule']], [150, 150])
        report = json.loads((self.root / 'checks/preparation.json').read_text())
        self.assertEqual(report['requestedStudyDays'], 5)
        self.assertEqual(report['scheduledStudyDays'], 2)
        self.assertTrue(report['warnings'])

    def test_known_sections_need_actual_content_and_direct_question_links(self):
        for change in ('unknown', 'empty', 'heading-only', 'unlinked'):
            with self.subTest(change=change):
                self.course = sample_course()
                units = sample_units()
                if change == 'unknown':
                    units[0]['sectionIds'] = ['unknown-section']
                elif change == 'unlinked':
                    units[0]['sectionIds'] = ['s2']
                else:
                    self.course['chapters'][0]['sections'][0]['blocks'] = (
                        [] if change == 'empty' else [{'type': 'heading', 'text': '只有标题'}])
                with self.assertRaises(ValueError):
                    self.build(PlanModel(units=units))
                report = json.loads((self.root / 'checks/preparation.json').read_text())
                self.assertEqual(report['status'], 'invalid')

    def test_invalid_model_responses_and_time_values_fail_closed(self):
        for response in ([], {'pass': True}, {'units': []}, {'units': 'u1'}, {'units': [None]}):
            with self.subTest(response=response):
                with self.assertRaises(ValueError):
                    self.build(PlanModel(response=response))
        for value in (True, -1, float('inf'), '30'):
            with self.subTest(time=value):
                units = sample_units()
                units[0]['minutes']['learn'] = value
                with self.assertRaises(ValueError):
                    self.build(PlanModel(units=units))

    def test_task_modes_are_separate_and_no_bank_is_an_error(self):
        self.manifest['learningTask'] = 'targeted-review'
        prep = self.build()
        self.assertIsInstance(prep, dict)
        self.assertEqual(prep['mode'], 'targeted-review')
        self.assertEqual(prep['coverageGoal'], 'selected')
        self.assertEqual(prep['targetQuestionIds'], ['q1', 'q2'])
        self.manifest['learningTask'] = 'textbook'
        model = PlanModel()
        self.assertIsNone(self.build(model))
        self.assertEqual(model.requests, [])
        self.manifest['learningTask'] = 'exam-prep'
        self.course['sources'][0]['role'] = 'slides'
        with self.assertRaises(ValueError):
            self.build()

    def test_each_review_gets_complete_current_unit_content(self):
        model = PlanModel()
        self.build(model)
        reviews = [(stage, data) for stage, data in model.requests if stage.startswith('preparation-review:')]
        self.assertEqual([stage for stage, _ in reviews], ['preparation-review:u1', 'preparation-review:u2'])
        self.assertEqual(reviews[0][1]['questions'], [self.course['questions'][0]])
        self.assertEqual(reviews[1][1]['questions'], [self.course['questions'][1]])
        self.assertEqual(reviews[0][1]['sections'], self.course['chapters'][0]['sections'])
        self.assertEqual(len(reviews[1][1]['sections']), 2)

    def test_review_includes_prerequisite_content_even_without_direct_question_link(self):
        self.course['questions'][1]['knowledgeIds'] = ['s2']
        units = sample_units()
        units[1]['sectionIds'] = ['s2']
        model = PlanModel(units=units)
        self.build(model)
        data = next(data for stage, data in model.requests if stage == 'preparation-review:u2')
        self.assertEqual([section['id'] for section in data['sections']], ['s2', 's1'])

    def test_review_attaches_nested_images_only_for_current_content(self):
        assets = self.root / 'assets'
        assets.mkdir()
        for name in ('lesson.png', 'question.webp', 'answer.gif', 'handwriting.jpg', 'unrelated.png'):
            (assets / name).write_bytes(b'fixture read only by the external model double')
        image = lambda name: {'type': 'image', 'path': 'assets/' + name, 'alt': name}
        self.course['chapters'][0]['sections'][0]['blocks'].append(image('lesson.png'))
        self.course['questions'][0]['prompt'].append(image('question.webp'))
        self.course['questions'][0]['answer']['blocks'].append(
            {'type': 'details', 'blocks': [image('answer.gif'), image('question.webp')]})
        self.course['questions'][0]['reviewContext'] = {'userAttachments': [image('handwriting.jpg')]}
        self.course['questions'][2]['prompt'].append(image('unrelated.png'))
        model = PlanModel()
        self.build(model)
        self.assertEqual(model.images['preparation-plan'], ())
        self.assertEqual(model.images['preparation-review:u1'], tuple(
            (assets / name).resolve() for name in ('lesson.png', 'question.webp', 'answer.gif', 'handwriting.jpg')))
        self.assertEqual(model.images['preparation-review:u2'], ((assets / 'lesson.png').resolve(),))

    def test_review_rejects_invalid_image_paths_before_sending_review(self):
        assets = self.root / 'assets'
        assets.mkdir()
        (assets / 'safe.png').write_bytes(b'fixture')
        with tempfile.TemporaryDirectory() as outside:
            external = Path(outside) / 'private.png'
            external.write_bytes(b'private')
            (assets / 'outside.png').symlink_to(external)
            (assets / 'alias.png').symlink_to(assets / 'safe.png')
            (self.root / 'linked').symlink_to(assets, target_is_directory=True)
            paths = [None, '', 1, str(external), str(assets / 'safe.png'),
                     '../private.png', 'assets/../assets/safe.png', 'assets/missing.png',
                     'assets', 'assets/outside.png', 'assets/alias.png', 'linked/safe.png',
                     'https://example.invalid/picture.png', 'data:image/png;base64,AAAA']
            for path in paths:
                with self.subTest(path=path):
                    self.course = sample_course()
                    self.course['questions'][0]['prompt'].append({'type': 'image', 'path': path})
                    model = PlanModel()
                    with self.assertRaisesRegex(ValueError, '图片'):
                        self.build(model)
                    self.assertEqual([stage for stage, _ in model.requests], ['preparation-plan'])

    def test_review_requires_true_pass_evidence_and_no_issues(self):
        for review in ({'pass': 'yes', 'evidence': '说明', 'issues': []},
                       {'pass': True, 'evidence': '', 'issues': []},
                       {'pass': True, 'evidence': '缺少公式前提', 'issues': ['前提缺失']},
                       {'pass': True, 'evidence': '说明'}, []):
            with self.subTest(review=review):
                with self.assertRaises(ValueError):
                    self.build(PlanModel(review=review))
                report = json.loads((self.root / 'checks/preparation-review.json').read_text())
                self.assertEqual(report['status'], 'fail')

    def test_validator_does_not_reuse_or_replace_imported_preparation_module(self):
        poison = types.ModuleType('preparation')
        poison.validate_preparation = lambda course: []
        saved = sys.modules.get('preparation')
        sys.modules['preparation'] = poison
        try:
            units = sample_units()
            units[0]['questionIds'].append('unknown')
            with self.assertRaises(ValueError):
                self.build(PlanModel(units=units))
            self.assertIs(sys.modules['preparation'], poison)
        finally:
            if saved is None:
                del sys.modules['preparation']
            else:
                sys.modules['preparation'] = saved

    def test_cancellation_and_invalid_request_do_not_build_a_plan(self):
        with self.assertRaises(ValueError):
            self.build(cancelled=lambda: True)
        for field, value in [('studyDays', 0), ('studyDays', True), ('studyDays', 61),
                             ('minutesPerDay', 9), ('minutesPerDay', 1441), ('learner', [])]:
            with self.subTest(field=field, value=value):
                manifest = dict(self.manifest, **{field: value})
                with self.assertRaises(ValueError):
                    build_preparation(self.course, manifest, PlanModel(), '', self.root)


if __name__ == '__main__':
    unittest.main()
