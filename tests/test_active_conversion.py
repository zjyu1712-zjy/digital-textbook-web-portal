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


class PointsModel(ActiveModel):
    def ask(self, stage, instructions, data, images=()):
        result = super().ask(stage, instructions, data, images)
        if stage.startswith('unit:'):
            section = result['sections'][0]
            first, second = (data['unitId'] + suffix for suffix in ('_identify', '_solve'))
            common = dict(sectionId=section['id'], version='1', sourceRefs=section['sourceRefs'],
                          pointId=data['unitId'] + '_conflict')
            result['recallItems'] = [
                dict(common, id=first, prompt='哪处标记需要比较？', reason='同时看实物标签和登记表。'),
                dict(common, id=second, prompt='两处不一致时如何处理？', reason='记下两个代号并回查原始笔记。',
                     prerequisites=[first])]
        elif stage.startswith('review:'):
            for item in data['candidate']['recallItems']:
                assert 'review' not in item
                result['activeReviews']['@' + item['id']] = '测试替身核对实物与登记表的记录要求。' + item['reason']
        return result


class ActiveTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.config = Config(api_key='test-only', model='synthetic')

    def convert(self, model=ActiveModel, task='textbook', browser=browser_double):
        if task == 'targeted-review':
            _, _, manifest = review_inputs(self.root)
        else:
            content = (self.config.skill_dir / 'tests/fixtures/general-source.txt').read_bytes()
            (self.root / 'input.txt').write_bytes(content)
            manifest = {'id': 'synthetic', 'mode': 'auto', 'learningTask': task, 'scope': '',
                        'files': [{'id': 's1', 'name': 'input.txt', 'path': 'input.txt', 'primary': True,
                                   'role': 'textbook' if task == 'textbook' else 'question_bank',
                                   'sha256': hashlib.sha256(content).hexdigest()}]}
        return Converter(self.config, model, browser).run(self.root, manifest, lambda *a, **k: None, lambda: False)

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

    def test_point_recall_preserves_source_links_preconditions_and_independent_bindings(self):
        pipeline = load_pipeline(self.config.skill_dir)
        for task in ['textbook', 'exam-prep', 'targeted-review']:
            with self.subTest(task=task):
                result = self.convert(PointsModel, task)
                self.assertEqual(result['status'], 'ready', result)
                book = json.loads((self.root/'course.json').read_text())
                first, second = book['recallItems']
                sec = book['chapters'][0]['sections'][0]
                self.assertEqual(second['prerequisites'], [first['id']])
                for row in (first, second):
                    self.assertTrue(row['id'].startswith('recall_'))
                    self.assertEqual(row['sectionId'], sec['id'])
                    self.assertEqual(row['pointId'], sec['knowledgePoints'][0]['id'])
                    self.assertEqual(row['sourceRefs'], sec['sourceRefs'])
                    self.assertEqual(row['review']['fingerprint'], pipeline.active_learning.bindings(book)['@'+row['id']])
                self.assertEqual(len(book['questions']), 2)
                second['reason'] += '变更'
                self.assertIn('recallItems review missing or stale',str(pipeline.active_learning.validate(book)))

    def test_unreviewed_point_cannot_borrow_other_evidence_or_vanish_on_repair(self):
        class Drop(PointsModel):
            def ask(self, stage, *args):
                result = super().ask(stage, *args)
                if stage.startswith('review:'):
                    result['activeReviews'].pop('@u01_solve')
                if stage.startswith('unit:') and not stage.endswith(':0'):
                    result['recallItems'].pop()
                return result
        self.assertIn('不得删除', self.convert(Drop)['message'])

    def test_bad_point_rejected_before_reviewer(self):
        for invalid in (dict(sectionId='ghost'),dict(pointId='wrong'),dict(prerequisites=['u01_solve']),
                        dict(sourceRefs=[]),dict(review={}),dict(prompt=r'$\badmacro$')):
            with self.subTest(invalid=invalid):
                class Invalid(PointsModel):
                    def ask(self, stage, *args):
                        if stage.startswith('review:'):
                            raise AssertionError('Invalid recall reached semantic review')
                        result = super().ask(stage, *args)
                        if stage.startswith('unit:'):
                            result['recallItems'][0].update(invalid)
                        return result
                self.assertEqual(self.convert(Invalid)['status'], 'needs_attention')

    def test_receipt_covers_recall_items_even_without_active(self):
        unit = dict(sections=[{'id':'s1'}], questions=[], coverage=[], learningMap=[],
                    recallItems=[{'id':'r1','sectionId':'s1','reason':'test'}])
        course = dict(chapters=[{'sections':unit['sections']}], questions=[], coverage=[],
                      learningMap=[], exams=[], taskContract={})
        _merge_active(course,unit)
        receipt = _unit_receipt(unit,{})
        _verify_reviewed_units(course,[receipt])
        with self.assertRaisesRegex(QualityProblem,'重复'):
            _merge_active(course,unit)
        course['recallItems'][0]['reason']='changed'
        with self.assertRaisesRegex(QualityProblem, '审校后改变'):
            _verify_reviewed_units(course,[receipt])

    def test_training_cannot_use_another_file_or_drop_the_point_sample(self):
        for phase in ('browser-preliminary','browser-final'):
            for defect in ('wrong-file','missing-point'):
                with self.subTest(phase=phase,defect=defect):
                    def faulty(html, report, timeout):
                        result = browser_double(html,report,timeout)
                        if report.name == phase:
                            training = result['training']
                            if defect == 'wrong-file':
                                training['sha256'] = '0'*64
                            else:
                                training['checks'] = [c for c in training['checks'] if c['sample']['kind']!='point']
                        return result
                    result = self.convert(PointsModel,browser=faulty)
                    self.assertEqual(result['status'], 'needs_attention')
                    self.assertIn('训练抽检', result['message'])
                    self.assertNotIn('artifact', result)
