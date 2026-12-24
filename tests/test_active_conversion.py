"""Synthetic training against the bundled, self-authored, one-page textbook."""
import copy
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from portal.config import Config
from portal.runner import (Converter, QualityProblem, _merge_active, _unit_receipt,
                           _verify_reviewed_units, load_pipeline)
from test_conversion import browser_double
from test_learning_conversion import LearningModel, review_inputs


class ActiveModel(LearningModel):
    """Fixture only. Never used by the actual conversion service."""

    def ask(self, stage, instructions, data, images=()):
        result = super().ask(stage, instructions, data, images)
        if stage.startswith('unit:'):
            assert 'active.sections' in instructions and 'active.questions' in instructions
            section = result['sections'][0]['id']
            example, exercise = [q['id'] for q in result['questions']]
            point = data['unitId'] + '_conflict'
            result['studyPoints'] = {section: [
                {'id': point, 'title': '记录冲突', 'questionIds': [example]}]}
            result['active'] = {
                'sections': {section: {'version': '1',
                    'recall': {'prompt': '标签至少要记录哪些字段？', 'reason': '样本代号、采集日期和观察者。'},
                    'predict': {'prompt': '采集日期缺失，可以照抄相邻记录吗？', 'choices': ['可以', '不可以'],
                                'correct': 1, 'reason': '相邻标签不能证明采集日期相同。'}}},
                'questions': {example: {'version': '1', 'parts': {'a': point},
                    'hints': ['比较两个代号。'],
                    'steps': [{'id': 'compare', 'pointId': point, 'prompt': '列出两个代号。',
                               'reason': '实物标注 S01，登记表写的是 S10。'}],
                    'variants': [{'id': 'related', 'kind': 'condition', 'pointId': point,
                                  'questionId': exercise, 'change': '改为缺失字段。',
                                  'method': '先排除无依据的推测，再查原资料。'}]}}}
        if stage.startswith('review:'):
            assert 'activeReviews' in instructions
            active = data['candidate']['active']
            result['activeReviews'] = {
                next(iter(active['sections'])): '测试替身核对标签三字段，原文不可照抄日期，对应索引 1。',
                next(iter(active['questions'])): '测试替身对照例题 S01 与 S10 的冲突，关联练习缺失字段。'}
        return result


class ActiveTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.config = Config(api_key='test-only', model='synthetic')

    def convert(self, model=ActiveModel, task='textbook'):
        if task == 'targeted-review':
            _, _, manifest = review_inputs(self.root)
        else:
            content = (self.config.skill_dir / 'tests/fixtures/general-source.txt').read_bytes()
            (self.root / 'input.txt').write_bytes(content)
            manifest = {'id': 'synthetic', 'mode': 'auto', 'learningTask': task, 'scope': '',
                        'files': [{'id': 's1', 'name': 'input.txt', 'path': 'input.txt', 'primary': True,
                                   'role': 'textbook' if task == 'textbook' else 'question_bank',
                                   'sha256': hashlib.sha256(content).hexdigest()}]}
        return Converter(self.config, model, browser_double).run(self.root, manifest, lambda *a, **k: None, lambda: False)

    def test_stable_public_targets_and_bound_evidence_across_workflows(self):
        pipeline = load_pipeline(self.config.skill_dir)
        for task in ['textbook', 'exam-prep', 'targeted-review']:
            with self.subTest(task=task):
                result = self.convert(task=task)
                self.assertEqual(result['status'], 'ready', result)
                book = json.loads((self.root / 'course.json').read_text(encoding='utf-8'))
                section = book['chapters'][0]['sections'][0]
                active = book['active']
                self.assertEqual(set(active['sections']), {section['id']})
                self.assertEqual(len(book['questions']), 2)
                q1, q2 = book['questions']
                cfg = active['questions'][q1['id']]
                self.assertEqual(cfg['variants'][0]['questionId'], q2['id'])
                for point in (cfg['variants'][0]['pointId'], cfg['steps'][0]['pointId'], cfg['parts']['a']):
                    self.assertEqual(point, section['knowledgePoints'][0]['id'])
                self.assertEqual(cfg['steps'][0]['id'], 'compare')
                self.assertIn('S01', cfg['review']['evidence'])
                self.assertEqual(cfg['review']['reviewer'], self.config.provider_label + '/synthetic')
                self.assertFalse(pipeline.active_learning.validate(book))
                q2['prompt'][0]['text'] += '修订'
                self.assertIn('active review', str(pipeline.active_learning.validate(book)))

    def test_missing_or_foreign_training_review_cannot_inherit_whole_unit_pass(self):
        class Unreviewed(ActiveModel):
            def ask(self, stage, *args):
                result = super().ask(stage, *args)
                if stage.startswith('review:'):
                    result['activeReviews'] = {'other': '未核对本单元'}
                return result
        result = self.convert(Unreviewed)
        self.assertEqual(result['status'], 'needs_attention')
        self.assertIn('逐项主动学习证据', result['message'])

    def test_model_cannot_issue_its_own_review(self):
        class SelfChecked(ActiveModel):
            def ask(self, stage, *args):
                result = super().ask(stage, *args)
                if stage.startswith('unit:'):
                    result['active']['sections']['u01_k1']['review'] = {'evidence': '通过'}
                return result
        self.assertIn('自行填写', self.convert(SelfChecked)['message'])

    def test_illegal_cross_unit_links_rejected_before_semantic_review(self):
        class Foreign(ActiveModel):
            def ask(self, stage, *args):
                if stage.startswith('review:'):
                    raise AssertionError('bad configuration reached semantic review')
                result = super().ask(stage, *args)
                if stage.startswith('unit:'):
                    result['active']['questions']['u01_ex1']['variants'][0]['questionId'] = 'other'
                return result
        self.assertIn('active link', self.convert(Foreign)['message'])

    def test_repair_cannot_silently_drop_training(self):
        class Drop(ActiveModel):
            def ask(self, stage, *args):
                result = super().ask(stage, *args)
                if stage.startswith('unit:'):
                    if stage.endswith(':0'):
                        result['active']['sections']['u01_k1']['predict']['correct'] = 99
                    else:
                        result.pop('active')
                return result
        self.assertIn('不得删除', self.convert(Drop)['message'])

    def test_merge_and_receipt_protect_all_units(self):
        course = dict(chapters=[], questions=[], coverage=[], learningMap=[], exams=[], taskContract={})
        receipts = []
        for sid in ('u1_x', 'u2_y'):
            unit = dict(sections=[{'id': sid}], questions=[], coverage=[], learningMap=[],
                        active={'sections': {sid: {'version': '1'}}})
            receipts.append(_unit_receipt(unit, course['taskContract']))
            course['chapters'].append({'sections': copy.deepcopy(unit['sections'])})
            _merge_active(course, unit)
        _verify_reviewed_units(course, receipts)
        with self.assertRaisesRegex(QualityProblem, '重复'):
            _merge_active(course, unit)
        course['active']['sections']['u1_x']['version'] = 'changed'
        with self.assertRaisesRegex(QualityProblem, '审校后改变'):
            _verify_reviewed_units(course, receipts)

    def test_second_attempt_cannot_remove_only_the_step(self):
        class Partial(ActiveModel):
            def ask(self, stage, *args):
                result = super().ask(stage, *args)
                if stage.startswith('review:'):
                    result.pop('activeReviews')
                if stage.startswith('unit:') and not stage.endswith(':0'):
                    result['active']['questions']['u01_ex1'].pop('steps')
                return result
        self.assertIn('不得删除', self.convert(Partial)['message'])

    def test_changed_candidate_cannot_acquire_new_review(self):
        class Changed(ActiveModel):
            def ask(self, stage, instructions, data, images=()):
                result = super().ask(stage, instructions, data, images)
                if stage.startswith('review:'):
                    data['candidate']['active']['sections']['u01_k1']['predict']['correct'] = 0
                return result
        self.assertIn('不能绑定核查证据', self.convert(Changed)['message'])
