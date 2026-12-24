"""Exercise guided reading and subject experiments through synthetic web uploads."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from portal.config import Config
from portal.runner import Converter
from test_conversion import browser_double
from test_learning_conversion import LearningModel, review_inputs


class TeachingModel(LearningModel):
    """Explicit test double, also used with the real HTTP + offline browser checks."""
    def ask(self, stage, instructions, data, images=()):
        result = super().ask(stage, instructions, data, images)
        if stage.startswith('unit:'):
            section = result['sections'][0]
            section['blocks'][0]['tone'] = 'method'
            section['teaching'] = {
                'origin': 'ai',
                'question': '同一批采集的两个标本，怎样找回各自的记录？',
                'lead': '试想两张标签日期相同，先找一条能追溯到具体实物的线索。',
                'terms': [{'label': '批次', 'meaning': '同一次采集的一组标本。'}],
                'story': {'kind': 'chain', 'title': '从实物找到登记条目',
                          'nodes': [{'title': '读标签', 'text': '找出标本的代号。'},
                                    {'title': '看登记表', 'text': '在该批次内定位相应条目，核对其余字段。'}],
                          'links': ['按代号查找']},
                'check': {'prompt': '如果两个批次共用代号呢？', 'reason': '应先核实批次，不能仅凭同名认定为同一件实物。'}}
        return result


class ExperimentModel(TeachingModel):
    """Use the teaching example corresponding to the requested discipline."""
    subject = 'math'

    def ask(self, stage, instructions, data, images=()):
        result = super().ask(stage, instructions, data, images)
        if stage == 'plan':
            result['disciplines'] = [self.subject]
        if stage.startswith('unit:'):
            demo = Path(__file__).resolve().parents[1] / 'skill/examples/subjects-course.json'
            chapters = json.loads(demo.read_text(encoding='utf-8'))['chapters']
            lesson = next(ch for ch in chapters if ch['id'] == self.subject)['sections'][0]
            result['sections'][0]['teaching'] = lesson['teaching']
        return result


def checked_double(html, report, timeout):
    """Simulated evidence only. The end-to-end HTTP suite uses real Chromium."""
    result = browser_double(html, report, timeout)
    course = json.loads((html.parents[1] / 'course.json').read_text(encoding='utf-8'))
    ids = [c['id'] for c in course['chapters']]
    names = [f'interactive-{cid}-{width}' for cid in ids for width in (1440, 390)]
    names.extend(f"experiment-{s['id']}-{width}" for chapter in course['chapters']
                 for s in chapter['sections'] if 'experiment' in s.get('teaching', {})
                 for width in (1440, 390))
    result['checks'].extend({'name': name, 'status': 'pass'} for name in names)
    return result


class TeachingTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.config = Config(api_key='test-only', model='synthetic')

    def convert(self, model=TeachingModel, browser=checked_double, task='textbook'):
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

    def test_points_keep_the_reviewed_question_links_and_anchors_after_stabilization(self):
        observed = {}

        class Points(TeachingModel):
            def ask(self, stage, instructions, data, images=()):
                result = super().ask(stage, instructions, data, images)
                if stage.startswith('unit:'):
                    observed['unit'] = instructions
                    section = result['sections'][0]
                    section['blocks'][0]['anchorId'] = 'record-label'
                    point = {'id': data['unitId'] + '_fields', 'title': '标签字段',
                             'questionIds': [q['id'] for q in result['questions']]}
                    if data['userRequest']['learningTask'] == 'exam-prep':
                        result['studyPoints'] = {section['id']: [point]}
                    else:
                        section['knowledgePoints'] = [point]
                if stage.startswith('review:'):
                    observed['review'] = instructions
                    observed['points'] = copy.deepcopy(data['candidate']['sections'][0].get('knowledgePoints'))
                return result

        for mode in ('textbook', 'exam-prep', 'targeted-review'):
            with self.subTest(task=mode):
                observed.clear()
                result = self.convert(Points, task=mode)
                self.assertEqual(result['status'], 'ready', result)
                for stage in ('unit', 'review'):
                    self.assertIn('anchorId', observed[stage])
                    self.assertIn('knowledgePoints', observed[stage])
                self.assertEqual(observed['points'][0]['title'], '标签字段')
                course = json.loads((self.root / 'course.json').read_text(encoding='utf-8'))
                section = course['chapters'][0]['sections'][0]
                self.assertEqual(section['blocks'][0]['anchorId'], 'record-label')
                point, = section['knowledgePoints']
                self.assertEqual(point['questionIds'], [q['id'] for q in course['questions']])
                self.assertNotEqual(point['id'], observed['points'][0]['id'])
                self.assertTrue(all(section['id'] in q['knowledgeIds'] for q in course['questions']))
                self.assertNotIn(point['id'], course['chapterChecks'][0]['targetIds'])

    def test_unmapped_or_conflicting_points_cannot_disappear_before_review(self):
        class BadPoints(TeachingModel):
            def ask(self, stage, instructions, data, images=()):
                result = super().ask(stage, instructions, data, images)
                if stage.startswith('unit:'):
                    section = result['sections'][0]
                    section['knowledgePoints'] = []
                    result['studyPoints'] = {section['id'] if self.conflict else 'missing': []}
                return result

        for conflict in (False, True):
            with self.subTest(conflict=conflict):
                BadPoints.conflict = conflict
                result = self.convert(BadPoints)
                self.assertEqual(result['status'], 'needs_attention', result)
                self.assertIn('studyPoints', result['message'])
                self.assertNotIn('artifact', result)

    def test_missing_or_contradictory_notebook_reopen_proof_blocks_both_builds(self):
        for phase in ('browser-preliminary', 'browser-final'):
            for conflict in (False, True):
                with self.subTest(phase=phase, conflict=conflict):
                    def partial(html, report, timeout):
                        result = checked_double(html, report, timeout)
                        if report.name == phase:
                            name = 'notebook-offline-reopen'
                            if conflict:
                                result['checks'].append({'name': name, 'status': 'fail'})
                            else:
                                result['checks'] = [c for c in result['checks'] if c['name'] != name]
                        return result

                    result = self.convert(browser=partial)
                    self.assertEqual(result['status'], 'needs_attention')
                    self.assertIn('notebook-offline-reopen', result['message'])
                    self.assertNotIn('artifact', result)

    def test_guidance_and_real_supplement_reach_review_and_final_build_for_all_tasks(self):
        seen = {}

        class Observe(TeachingModel):
            def ask(self, stage, instructions, data, images=()):
                seen.setdefault(stage.split(':')[0], []).append((instructions, copy.deepcopy(data)))
                return super().ask(stage, instructions, data, images)

        for mode in ('textbook', 'exam-prep', 'targeted-review'):
            with self.subTest(task=mode):
                seen.clear()
                result = self.convert(Observe, task=mode)
                self.assertEqual(result['status'], 'ready', result)
                prompt = seen['unit'][0][0]
                for token in ('section.teaching', 'tone', 'steps', 'chain', 'ratio', 'weighted', 'market'):
                    self.assertIn(token, prompt)
                self.assertNotIn('demandSlope', seen['plan'][0][0])
                self.assertIn('teaching', seen['review'][0][0])
                for stage in ('unit', 'review'):
                    self.assertIn('快速复习', seen[stage][0][0])
                    self.assertIn('teaching.check.prompt', seen[stage][0][0])
                    self.assertIn('reference-only', seen[stage][0][0])
                self.assertIn('图解', seen['visual-review'][0][0])
                section = seen['review'][0][1]['candidate']['sections'][0]
                self.assertIn('blocks', section)
                self.assertEqual(section['blocks'][0]['tone'], 'method')
                if mode != 'textbook':
                    self.assertEqual(seen['preparation-review'][0][1]['sections'][0]['teaching'], section['teaching'])
                self.assertTrue(all('targets' not in data['packet']['samples'][0]
                                    for _, data in seen['independent-source']))
                self.assertTrue(any(target.get('teaching') == section['teaching']
                                    for _, data in seen['independent-compare']
                                    for target in data['packet']['samples'][0]['targets']))
                course = json.loads((self.root / 'course.json').read_text(encoding='utf-8'))
                cid = course['chapters'][0]['id']
                self.assertEqual(course['chapters'][0]['sections'][0]['teaching'], section['teaching'])
                self.assertIn(f'interactive-{cid}-390', course['chapterChecks'][0]['checks'])
                self.assertIn(f'interactive-{cid}-1440', course['chapterChecks'][0]['checks'])
                report = json.loads((self.root / 'checks/reading.json').read_text(encoding='utf-8'))
                self.assertEqual(report['sections'][0]['story'], 'chain')
                self.assertIn(section['teaching']['question'], (self.root / result['artifact']).read_text(encoding='utf-8'))

    def test_experiment_guidance_and_evidence_follow_each_learning_task(self):
        stages = {}

        class Observe(ExperimentModel):
            def ask(self, stage, instructions, data, images=()):
                stages[stage.split(':')[0]] = instructions
                return super().ask(stage, instructions, data, images)

        for task, subject, kind, token in (
                ('textbook', 'math', 'basis', '"matrix":'),
                ('textbook', 'accounting', 'ledger', '"accounts":'),
                ('exam-prep', 'statistics', 'sample', '"values":'),
                ('exam-prep', 'models', 'multiplier', '"mpc":'),
                ('targeted-review', 'theory', 'evidence', '"fragments":')):
            with self.subTest(task=task, subject=subject):
                stages.clear()
                Observe.subject = subject
                result = self.convert(Observe, task=task)
                self.assertEqual(result['status'], 'ready', result)
                for stage in ('unit', 'review'):
                    self.assertIn('teaching.experiment', stages[stage])
                    self.assertIn(token, stages[stage])
                    if subject in ('math', 'statistics'):
                        self.assertNotIn('"accounts":', stages[stage])
                    if subject in ('accounting', 'theory'):
                        self.assertNotIn('"matrix":', stages[stage])
                for stage in ('plan', 'independent-source'):
                    self.assertNotIn('"accounts":', stages[stage])
                    self.assertNotIn('"mpc":', stages[stage])
                self.assertIn('experiment', stages['independent-compare'])
                if task != 'textbook':
                    self.assertIn('experiment', stages['preparation-review'])
                report = json.loads((self.root / 'checks/reading.json').read_text(encoding='utf-8'))
                self.assertEqual(report['sections'][0]['experiment'], kind)
                sid = report['sections'][0]['sectionId']
                course = json.loads((self.root / 'course.json').read_text(encoding='utf-8'))
                for width in (1440, 390):
                    self.assertIn(f'experiment-{sid}-{width}', course['chapterChecks'][0]['checks'])

    def test_experiment_constraints_are_repaired_before_review(self):
        attempts = []
        reviewed = []

        class Repair(ExperimentModel):
            def ask(self, stage, instructions, data, images=()):
                result = super().ask(stage, instructions, data, images)
                if stage.startswith('unit:'):
                    attempts.append(data['repairErrors'])
                    t = result['sections'][0]['teaching']
                    if len(attempts) == 1:
                        t['experiment']['matrix'][0][0] = 6
                    if len(attempts) == 2:
                        t['lab'] = {'kind': 'ratio', 'base': 5, 'current': 20}
                if stage.startswith('review:'):
                    reviewed.append(data['candidate']['sections'][0]['teaching']['experiment'])
                return result

        result = self.convert(Repair)
        self.assertEqual(result['status'], 'ready', result)
        self.assertIn('basis', str(attempts[1]))
        self.assertIn('experiment', str(attempts[2]))
        self.assertEqual(reviewed, [{'kind': 'basis', 'matrix': [[3, 1], [0, 2]]}])

    def test_experiment_needs_section_checks_even_with_chapter_pass(self):
        for phase in ('browser-preliminary', 'browser-final'):
            for width in (1440, 390):
                with self.subTest(phase=phase, width=width):
                    removed = []

                    def partial(html, report, timeout):
                        result = checked_double(html, report, timeout)
                        if report.name == phase:
                            row = next(c for c in result['checks'] if c['name'].startswith('experiment-')
                                       and c['name'].endswith(f'-{width}'))
                            result['checks'].remove(row)
                            removed.append(row['name'])
                        return result

                    result = self.convert(ExperimentModel, browser=partial)
                    self.assertEqual(len(removed), 1)
                    self.assertEqual(result['status'], 'needs_attention')
                    self.assertIn(removed[0], result['message'])
                    self.assertNotIn('artifact', result)

    def test_experiment_checks_must_cover_the_current_file_and_chapter(self):
        for phase in ('browser-preliminary', 'browser-final'):
            for mismatch in ({'scope': {'chapters': []}}, {'sha256': 'stale'}):
                with self.subTest(phase=phase, mismatch=mismatch):
                    def stale(html, report, timeout):
                        result = checked_double(html, report, timeout)
                        if report.name == phase:
                            result.update(mismatch)
                        return result

                    result = self.convert(ExperimentModel, browser=stale)
                    self.assertEqual(result['status'], 'needs_attention')
                    self.assertNotIn('artifact', result)

    def test_layout_hints_are_reviewed_without_cutting_long_text(self):
        observed = []
        body = '材料描述原始采集情况。' * 50

        class LongText(TeachingModel):
            def ask(self, stage, instructions, data, images=()):
                result = super().ask(stage, instructions, data, images)
                if stage.startswith('unit:'):
                    result['sections'][0]['blocks'].append({'type': 'paragraph', 'text': body})
                if stage.startswith('review:'):
                    observed.append(data.get('readingHints'))
                return result

        result = self.convert(LongText)
        self.assertEqual(result['status'], 'ready', result)
        self.assertTrue(observed[0])
        self.assertIn(body, (self.root / result['artifact']).read_text(encoding='utf-8'))

    def test_hidden_step_formula_and_invalid_lab_are_repaired_before_review(self):
        repairs = []
        reviews = []

        class Repair(TeachingModel):
            def ask(self, stage, instructions, data, images=()):
                result = super().ask(stage, instructions, data, images)
                if stage.startswith('unit:'):
                    repairs.append(data['repairErrors'])
                    t = result['sections'][0]['teaching']
                    if len(repairs) == 1:
                        t.pop('story')
                        t['lab'] = {'kind': 'ratio', 'base': 101, 'current': 20}
                    if len(repairs) == 2:
                        t['story'] = {'kind': 'steps', 'title': '故障测试', 'steps': [
                            {'title': '一', 'text': '测试', 'why': '测试'},
                            {'title': '二', 'text': '测试', 'why': '测试', 'tex': r'\frac{1'}]}
                if stage.startswith('review:'):
                    reviews.append(data['candidate']['sections'][0]['teaching'])
                return result

        result = self.convert(Repair)
        self.assertEqual(result['status'], 'ready', result)
        self.assertIn('lab.base', str(repairs[1]))
        self.assertIn('公式渲染失败', str(repairs[2]))
        self.assertEqual([t['story']['kind'] for t in reviews], ['chain'])

    def test_teaching_alone_does_not_replace_the_source_lesson(self):
        class MissingBody(TeachingModel):
            def ask(self, stage, *args, **kwargs):
                result = super().ask(stage, *args, **kwargs)
                if stage.startswith('unit:'):
                    result['sections'][0]['blocks'] = [{'type': 'heading', 'text': '仅标题'}]
                return result

        result = self.convert(MissingBody)
        self.assertEqual(result['status'], 'needs_attention')
        self.assertIn('title without body', result['message'])

    def test_missing_interaction_evidence_blocks_each_build(self):
        for missing in ('browser-preliminary', 'browser-final'):
            with self.subTest(missing=missing):
                def partial(html, report, timeout):
                    result = checked_double(html, report, timeout)
                    if report.name == missing:
                        result['checks'] = [c for c in result['checks'] if not c['name'].endswith('-390')]
                    return result

                result = self.convert(browser=partial)
                self.assertEqual(result['status'], 'needs_attention')
                self.assertIn('390', result['message'])
                self.assertNotIn('artifact', result)


if __name__ == '__main__':
    unittest.main()
