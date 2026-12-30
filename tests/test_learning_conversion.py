"""New learning tasks through the real orchestrator and builder, with explicit test doubles."""
import copy
from dataclasses import replace
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from portal.config import Config
from portal.runner import Converter
from test_conversion import FixtureModel, browser_double, synthetic_bindings, synthetic_parts
from portal.learning_inputs import BACKUP_TABLES

ROOT = Path(__file__).resolve().parents[1]


class LearningModel(FixtureModel):
    def ask(self, stage, instructions, data, images=()):
        if stage == 'preparation-plan':
            self.calls.append(stage)
            questions = data['questions']
            section_ids = list(dict.fromkeys(s for q in questions for s in q['knowledgeIds']))
            return {'units': [{'id': 'labels', 'title': '标签信息与缺项核查', 'goal': '区分原记录与推测',
                'sectionIds': section_ids, 'prerequisiteIds': [],
                'representativeQuestionIds': [questions[0]['id']],
                'questionIds': [q['id'] for q in questions],
                'minutes': {'learn': 12, 'scan': 8, 'practice': 8, 'review': 5}}]}
        if stage.startswith('preparation-review:'):
            self.calls.append(stage)
            return {'pass': True, 'evidence': '合成模型替身：检查标签与缺失题和对应讲解，仅验证编排。', 'issues': []}
        if stage.startswith('unit:') and data['userRequest'].get('learningTask') == 'targeted-review':
            self.calls.append(stage)
            sid = data['unitId'] + '_knowledge'
            refs = [{'sourceId': p['sourceId'], 'locator': p['locator']} for p in data['pages']]
            section = {'id': sid, 'title': '标签信息与缺项', 'sourceRefs': refs,
                'blocks': [{'type': 'paragraph', 'text': '合成测试讲解：标签需有代号、日期、观察者；缺失项应核查原记录，不能由相邻记录推断。'}]}
            questions, coverage, maps = [], [], []
            for index, (page, item) in enumerate(zip(data['pages'], data['inventory'])):
                q = copy.deepcopy(json.loads(page['text'])['questionSnapshot'])
                q.update(id=data['unitId'] + '_q' + str(index), chapterIds=[data['chapter']['id']],
                    knowledgeIds=[sid], sourceRefs=[refs[index]])
                # The trusted snapshot must restore even an incorrect model paraphrase.
                q['prompt'] = [{'type': 'paragraph', 'text': '这是应被原快照替换的测试文字'}]
                q['answer'] = {'version': 'new', 'provenance': 'ai', 'status': 'ready', 'sourceRefs': [],
                    'blocks': [{'type': 'paragraph', 'text': ('本次补充解析（测试替身）：S01 与 S10 不符，保留两种代号，标记冲突，回查采集笔记。'
                                if len(q['parts']) == 1 else '（1）样本代号、采集日期、观察者。（2）不能。相邻记录不证明采集日期相同，应明确标注缺失并核查原始笔记。')}]}
                questions.append(q)
                coverage.append({'sourceItemId': item['id'], 'targets': [sid, q['id']], 'status': 'covered'})
                maps.append({'sourceItemId': item['id'], 'disposition': 'integrated',
                    'explanationTargets': [sid, q['id']], 'summaryTargets': [], 'emphasisTargets': [],
                    'summaryNote': '对应题目已有完整解释', 'emphasisNote': '合成资料不推测比赛考点', 'evidence': '原题与补充解析已进入学习内容'})
            return {'paragraphBindings':synthetic_bindings(data, coverage),
                    'partSolutions':synthetic_parts(questions),'sections': [section], 'questions': questions, 'coverage': coverage,
                'learningMap': maps, 'exams': [], 'issues': []}
        result = super().ask(stage, instructions, data, images)
        if stage.startswith('unit:'):
            def rebind(value):
                if isinstance(value, dict):
                    if value.get('sourceId') == 's1':
                        value['sourceId'] = data['pages'][0]['sourceId']
                    for child in value.values():
                        rebind(child)
                elif isinstance(value, list):
                    for child in value:
                        rebind(child)
            rebind(result)
        return result


def review_inputs(directory, course=None):
    course = copy.deepcopy(course or json.loads((ROOT / 'skill/tests/fixtures/general.json').read_text()))
    tables = {key: [] for key in BACKUP_TABLES}
    for index, q in enumerate(course['questions']):
        tables['events'].append({'id': 'event-' + str(index), 'courseId': course['id'], 'questionId': q['id'],
            'questionVersion': q['version'], 'answerVersion': q['answer']['version'],
            'type': 'prep-reading', 'value': 'unclear', 'at': '2026-01-01T10:00:00Z'})
    q = course['questions'][0]
    tables['attempts'].append({'id': 'attempt', 'courseId': course['id'], 'questionId': q['id'],
        'questionVersion': q['version'], 'referenceAnswerVersion': q['answer']['version'],
        'questionSnapshot': copy.deepcopy(q), 'referenceAnswer': copy.deepcopy(q['answer']),
        'userAnswer': {'a': {'response': '合成旧作答，不能被当作新提交'}}, 'attachments': [],
        'submittedAt': '2026-01-01T09:00:00Z'})
    backup = {'format': 'digital-textbook-backup', 'formatVersion': 1,
        'course': {'id': course['id'], 'version': course['version']}, 'tables': tables}
    files = []
    for name, role, data in [('backup.json', 'learning_record', backup), ('original-course.json', 'course_snapshot', course)]:
        path = directory / name
        path.write_text(json.dumps(data, ensure_ascii=False), encoding='utf-8')
        digest = hashlib.sha256(path.read_bytes()).hexdigest()
        files.append({'id': 'src-' + digest[:20], 'name': name, 'path': name, 'sha256': digest,
            'role': role, 'primary': False, 'usage': 'reference'})
    return course, backup, {'id': 'synthetic-review', 'title': '记录复盘测试', 'mode': 'auto', 'scope': '',
        'learningTask': 'targeted-review', 'learner': '零基础', 'studyDays': 1, 'minutesPerDay': 10, 'files': files}


class LearningConversionTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        self.config = replace(Config(), api_key='synthetic-not-a-key', model='explicit-test-double')

    def run_conversion(self, manifest, model=LearningModel):
        return Converter(self.config, model, browser_double).run(self.root, manifest, lambda *a, **k: None, lambda: False)

    def exam_manifest(self):
        raw = (ROOT / 'skill/tests/fixtures/general-source.txt').read_bytes()
        (self.root / 'source.txt').write_bytes(raw)
        return {'id': 'synthetic-exam', 'title': '合成题库', 'mode': 'auto', 'scope': '', 'learningTask': 'exam-prep',
            'learner': '零基础，电脑和平板', 'studyDays': 1, 'minutesPerDay': 10,
            'files': [{'id': 's1', 'name': 'source.txt', 'path': 'source.txt', 'role': 'question_bank',
                       'primary': True, 'sha256': hashlib.sha256(raw).hexdigest()}]}

    def test_exam_without_textbook_retains_every_question_and_budget_warning(self):
        result = self.run_conversion(self.exam_manifest())
        self.assertEqual(result['status'], 'ready', result)
        course = json.loads((self.root / 'course.json').read_text())
        prep = course['preparation']
        self.assertEqual(prep['mode'], 'exam-prep')
        self.assertEqual(set(prep['targetQuestionIds']), {q['id'] for q in course['questions']})
        self.assertEqual(prep['schedule'][0]['availableMinutes'], 10)
        self.assertTrue(any(c['status'] == 'warning' for c in result['checks']))
        self.assertFalse(json.loads((self.root / 'checks/preparation.json').read_text())['budgetFeasible'])
        self.assertIn('prep-home', (self.root / result['artifact']).read_text())

    def test_review_keeps_submitted_and_unsubmitted_originals_in_independent_course(self):
        original, backup, manifest = review_inputs(self.root)
        before = [(self.root / f['path']).read_bytes() for f in manifest['files']]
        result = self.run_conversion(manifest)
        self.assertEqual(result['status'], 'ready', result)
        course = json.loads((self.root / 'course.json').read_text())
        self.assertNotEqual(course['id'], original['id'])
        self.assertEqual(course['preparation']['mode'], 'targeted-review')
        self.assertEqual(len(course['questions']), 2)
        self.assertEqual(course['reviewSelection']['selectionSummary']['unsubmittedCount'], 1)
        scan, = json.loads((self.root / 'source-inventory.json').read_text())['pageEvidence']
        self.assertEqual(scan['scanVersion'], 12)
        self.assertEqual([p['occurrence'] for p in scan['paragraphs']], [1, 2])
        # Scan saved prompts, never JSON timestamps. The full selection is hashed and old answers are verified below.
        self.assertEqual([(p['page'], p['line'], p['column']) for p in scan['paragraphs']], [(1, 1, 1), (2, 1, 1)])
        self.assertEqual({p['targetId'] for p in scan['paragraphs']}, {q['id'] for q in course['questions']})
        self.assertTrue(all(p['binding'] for p in scan['paragraphs']))
        self.assertEqual({q['reviewOrigin']['questionId'] for q in course['questions']}, {q['id'] for q in original['questions']})
        for q in course['questions']:
            old = next(x for x in original['questions'] if x['id'] == q['reviewOrigin']['questionId'])
            self.assertEqual(q['prompt'][:len(old['prompt'])], old['prompt'])
            self.assertEqual(q['parts'], old['parts'])
            self.assertEqual(q['answer']['provenance'], 'ai')
            self.assertEqual(q['answer']['blocks'][-1]['blocks'][1:], old['answer']['blocks'])
        self.assertEqual(before, [(self.root / f['path']).read_bytes() for f in manifest['files']])

        # A model cannot point at the reference appendix the portal adds after generation.
        class CitesOldAnswer(LearningModel):
            def ask(self, stage, *args):
                response = super().ask(stage, *args)
                if stage.startswith('unit:'):
                    q = response['questions'][0]
                    row = response['partSolutions'][q['id']][q['parts'][0]['id']]
                    row['conclusion'] = {'block': len(q['answer']['blocks'])}
                return response
        result = self.run_conversion(manifest, CitesOldAnswer)
        self.assertEqual(result['status'], 'needs_attention', result)
        self.assertIn('本次补充解析', result['message'])

    def test_selected_prompt_scan_preserves_question_heads_and_definitions_without_raw_records(self):
        course=json.loads((ROOT/'skill/tests/fixtures/general.json').read_text())
        for q,prefix in zip(course['questions'],('例题2：','定义：')):
            q['prompt'][0]['text']=prefix+q['prompt'][0]['text']
        _,_,manifest=review_inputs(self.root,course)
        job=self.run_conversion(manifest)
        self.assertEqual(job['status'],'ready',job)
        inv=json.loads((self.root/'source-inventory.json').read_text())
        scan,=inv['pageEvidence']
        self.assertEqual(len(scan['candidates']),1)
        self.assertEqual(len(scan['fragments']),1)
        self.assertTrue(scan['candidates'][0]['questionId'])
        self.assertEqual(scan['fragments'][0]['sourceItemId'],inv['items'][1]['id'])
        for item in inv['items']:
            self.assertNotIn('sourceEvent',item['summary'])
            self.assertNotIn('questionSnapshot',item['summary'])

    def test_orphan_review_section_is_repaired_before_review_or_blocks_download(self):
        attempts = []
        class MissingMapping(LearningModel):
            def ask(self, stage, instructions, data, images=()):
                result = super().ask(stage, instructions, data, images)
                if stage.startswith('unit:'):
                    attempts.append(data['repairErrors'])
                    sid = result['sections'][0]['id']
                    for rows, field in [('coverage', 'targets'), ('learningMap', 'explanationTargets')]:
                        for row in result[rows]:
                            row[field] = [t for t in row[field] if t != sid]
                return result
        _, _, manifest = review_inputs(self.root)
        result = self.run_conversion(manifest, MissingMapping)
        self.assertEqual(result['status'], 'needs_attention')
        self.assertNotIn('artifact', result)
        self.assertEqual(len(attempts), 3)
        self.assertIn('来源映射', str(attempts[1]))
        self.assertIn('_knowledge', result['message'])

    def test_required_missing_material_blocks_an_otherwise_valid_excerpt(self):
        class Pending(LearningModel):
            def ask(self, stage, instructions, data, images=()):
                result = super().ask(stage, instructions, data, images)
                if stage == 'plan':
                    result['taskContract']['pendingMaterials'] = [
                        {'chapterId': 'ch1', 'description': '待补原题图表', 'required': True}]
                return result
        result = self.run_conversion(self.exam_manifest(), Pending)
        self.assertEqual(result['status'], 'needs_attention')
        self.assertIn('待补原题图表', result['message'])
        self.assertNotIn('artifact', result)

    def test_optional_supplement_and_repaired_mapping_can_be_delivered(self):
        repairs = []
        class Repaired(LearningModel):
            def ask(self, stage, instructions, data, images=()):
                result = super().ask(stage, instructions, data, images)
                if stage == 'plan':
                    result['taskContract']['pendingMaterials'] = [
                        {'chapterId': 'ch1', 'description': '选读讲义', 'required': False,
                         'optionalReason': '额外阅读，不属于本次复盘范围'}]
                if stage.startswith('unit:'):
                    repairs.append(data['repairErrors'])
                    if len(repairs) == 1:
                        for row in result['learningMap']:
                            row['explanationTargets'].remove(result['sections'][0]['id'])
                return result
        _, _, manifest = review_inputs(self.root)
        result = self.run_conversion(manifest, Repaired)
        self.assertEqual(len(repairs), 2)
        self.assertIn('来源映射', str(repairs[1]))
        self.assertEqual(result['status'], 'ready', result)
        self.assertTrue((self.root / result['artifact']).is_file())

    def test_scope_text_cannot_authorize_silently_dropping_bank_items(self):
        class Drop(LearningModel):
            def ask(self, stage, *args, **kwargs):
                result = super().ask(stage, *args, **kwargs)
                if stage == 'plan':
                    result['excluded'] = [{'itemId': result['chapters'][0]['units'][0]['itemIds'].pop(), 'reason': '时间不足'}]
                return result
        manifest = self.exam_manifest()
        manifest['scope'] = '零基础，注重公式理解'
        result = self.run_conversion(manifest, Drop)
        self.assertEqual(result['status'], 'needs_attention')
        self.assertIn('全覆盖', result['message'])
        self.assertNotIn('artifact', result)

    def test_learning_path_review_failure_blocks_download(self):
        class Fail(LearningModel):
            def ask(self, stage, *args, **kwargs):
                if stage.startswith('preparation-review:'):
                    return {'pass': False, 'issues': ['合成测试：缺少基础讲解'], 'evidence': 'explicit double'}
                return super().ask(stage, *args, **kwargs)
        result = self.run_conversion(self.exam_manifest(), Fail)
        self.assertEqual(result['status'], 'needs_attention')
        self.assertNotIn('artifact', result)


if __name__ == '__main__':
    unittest.main()
