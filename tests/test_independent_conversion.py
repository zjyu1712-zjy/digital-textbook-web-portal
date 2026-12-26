"""Source-first orchestration tests use self-authored material and explicit doubles."""
import base64
import copy
from dataclasses import replace
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest

from portal.independent_review import run_independent_review, _sample_pages
from portal.config import Config
from portal.runner import Converter, load_pipeline
from test_conversion import FixtureModel, browser_double
from test_learning_conversion import LearningModel, review_inputs

ROOT = Path(__file__).resolve().parents[1]


class IndependentRequestTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        skill = ROOT / 'skill'
        self.pipeline = load_pipeline(skill)
        self.course = json.loads((skill / 'tests/fixtures/fusion.json').read_text())
        self.inventory = json.loads((skill / 'tests/fixtures/fusion-inventory.json').read_text())
        raw = {sid:(skill / 'tests/fixtures' / name).read_text() for sid,name in [
            ('s1','general-source.txt'),('s2','fusion-supplement.txt'),('s3','fusion-reference.txt')]}
        self.pages = []
        for item in self.inventory['items']:
            item['pageId'] = 'page-' + item['id']
            self.pages.append({'id':item['pageId'],'sourceId':item['sourceId'],
                               'locator':item['locator'],'text':raw[item['sourceId']], 'image':''})
        self.plan = {'chapters':[{'units':[{'itemIds':[i['id'] for i in self.inventory['items']]}]}]}
        self.model = FixtureModel(None, self.root, lambda:False)
        self.events = []

    def tearDown(self):
        self.tmp.cleanup()

    def run_review(self, model=None):
        return run_independent_review(self.pipeline, self.course, self.inventory, model or self.model,
            self.root, self.pages, self.plan, 'test-only-model',
            lambda *a,**k:self.events.append(a), lambda:None)

    def test_source_packets_blind_to_generator_claims_and_reading_precedes_comparison(self):
        sentinel = 'UNTRUSTED_GENERATOR_ALREADY_PASSED_CLAIM'
        self.course['semanticReviews'][0]['evidence'] = sentinel
        self.course['learningMap'][0]['evidence'] = sentinel
        self.course['learningMap'][0]['summaryNote'] = sentinel
        seen = []
        outer = self
        class Inspect(FixtureModel):
            def ask(self, stage, instructions, data, images=()):
                seen.append((stage, copy.deepcopy(data)))
                outer.assertNotIn(sentinel, json.dumps(data))
                outer.assertEqual(len(data['packet']['samples']), 1)
                outer.assertTrue(data['originalPages'])
                if stage.startswith('independent-source:'):
                    outer.assertNotIn('targets', data['packet']['samples'][0])
                    outer.assertNotIn('sourceRead', data['packet'])
                else:
                    saved = outer.root / 'checks/independent-review/source-read.json'
                    outer.assertTrue(saved.exists())
                    outer.assertEqual(len(json.loads(saved.read_text())['observations']),
                                      len(outer.course['independentReview']['plan']['samples']))
                return super().ask(stage, instructions, data, images)
        report = self.run_review(Inspect(None, self.root, lambda:False))
        self.assertEqual(report['status'], 'sampled-pass')
        total = report['selectedCount']
        self.assertTrue(all(stage.startswith('independent-source:') for stage,_ in seen[:total]))
        self.assertTrue(all(stage.startswith('independent-compare:') for stage,_ in seen[total:]))
        self.assertTrue(self.course['independentReview']['required'])
        self.assertTrue(self.course['independentReview']['execution']['sameModel'])
        self.assertNotEqual(self.course['independentReview']['plan']['producerId'],
                            self.course['independentReview']['sourceRead']['reviewerId'])

    def test_reference_sample_preserves_reference_purpose(self):
        report = self.run_review()
        self.assertEqual(report['status'], 'sampled-pass')
        reference = next(r for r in self.course['independentReview']['records'] if r['sampleId'] == 'i5')
        self.assertEqual(reference['checks']['summary'], 'not-applicable')
        self.assertEqual(reference['checks']['emphasis'], 'not-applicable')

    def test_failed_fusion_is_retained_not_rewritten_as_success(self):
        class Fail(FixtureModel):
            def ask(self, stage, *args, **kwargs):
                result = super().ask(stage, *args, **kwargs)
                if stage.startswith('independent-compare:'):
                    result['record'].update(result='fail', issues=[{'aspect':'explanation','description':'测试替身：本样本仅附原页，未融入讲解'}])
                    result['record']['checks']['explanation'] = 'fail'
                return result
        report = self.run_review(Fail(None, self.root, lambda:False))
        self.assertEqual(report['status'], 'failed')
        self.assertTrue(all(r['result'] == 'fail' for r in self.course['independentReview']['records']))

    def test_incomplete_checks_do_not_gain_default_pass(self):
        class EmptyChecks(FixtureModel):
            def ask(self, stage, *args, **kwargs):
                result = super().ask(stage, *args, **kwargs)
                if stage.startswith('independent-compare:'):
                    result['record'].pop('checks')
                return result
        self.assertEqual(self.run_review(EmptyChecks(None, self.root, lambda:False))['status'], 'invalid')

    def test_missing_source_observation_stops_before_comparing(self):
        class Missing(FixtureModel):
            def ask(self, stage, *args, **kwargs):
                super().ask(stage, *args, **kwargs)
                return {'problem':'缺少可辨认的原页'}
        model = Missing(None, self.root, lambda:False)
        with self.assertRaisesRegex(ValueError, '无法独立读明'):
            self.run_review(model)
        self.assertTrue(all(s.startswith('independent-source:') for s in model.calls))

    def test_wrong_sample_response_is_rejected(self):
        class Wrong(FixtureModel):
            def ask(self, stage, *args, **kwargs):
                result = super().ask(stage, *args, **kwargs)
                result['observation']['sampleId'] = 'unrequested'
                return result
        with self.assertRaisesRegex(ValueError, '对应本次请求'):
            self.run_review(Wrong(None, self.root, lambda:False))

    def test_missing_actual_page_is_rejected(self):
        self.pages.clear()
        with self.assertRaisesRegex(ValueError, '缺少其实际原页'):
            self.run_review()
        self.assertEqual(self.model.calls, [])

    def test_original_image_changed_during_review_is_rejected(self):
        image = self.root / 'page.png'
        image.write_bytes(b'not-real-image-unit-test-only')
        self.pages[0]['image'] = image.name
        class Changed(FixtureModel):
            def ask(self, stage, *args, **kwargs):
                result = super().ask(stage, *args, **kwargs)
                if stage.startswith('independent-compare:'):
                    image.write_bytes(b'changed-unit-test-image')
                return result
        with self.assertRaisesRegex(ValueError, '原页图片'):
            self.run_review(Changed(None, self.root, lambda:False))

    def test_each_restored_review_image_is_guarded_against_mid_review_changes(self):
        question_image = self.root / 'question.png'
        handwriting = self.root / 'handwriting.png'
        original_course = copy.deepcopy(self.course)
        self.pages[0]['image'] = None
        self.pages[0]['images'] = [question_image.name, handwriting.name]
        for changed_image in (question_image, handwriting):
            with self.subTest(image=changed_image.name):
                self.course = copy.deepcopy(original_course)
                question_image.write_bytes(b'synthetic-question-image')
                handwriting.write_bytes(b'synthetic-handwritten-answer')

                class Changed(FixtureModel):
                    def ask(self, stage, *args, **kwargs):
                        result = super().ask(stage, *args, **kwargs)
                        if stage.startswith('independent-compare:'):
                            changed_image.write_bytes(b'changed-after-source-reading')
                        return result

                with self.assertRaisesRegex(ValueError, '原页图片.*改变'):
                    self.run_review(Changed(None, self.root, lambda:False))

    def test_distant_exam_conditions_are_read_without_generated_instructions(self):
        pages = [{'id':'p'+str(n),'sourceId':'s1','locator':'PDF 物理页 '+str(n),
                  'text':'真实共用条件' if n == 1 else '原题正文','image':''} for n in range(1,11)]
        sample = {'sourceItemId':'exam-q','sourceId':'s1','locator':'PDF 物理页 10','targetIds':['q1']}
        inventory = {'items':[{'id':'exam-q','sourceId':'s1','pageId':'p10'}]}
        course = {'questions':[{'id':'q1','sourceRefs':[{'sourceId':'s1','locator':'PDF 物理页 10'}]}],
                  'exams':[{'id':'paper','questionIds':['q1'],'instructions':[{'type':'paragraph','text':'GENERATED_COMMON_CONDITION'}],
                            'sourceRefs':[{'sourceId':'s1','locator':'PDF 物理页 1'}]}]}
        original = _sample_pages(sample, inventory, pages, {'chapters':[]}, course)
        self.assertIn('p1', [p['id'] for p in original])
        self.assertIn('p10', [p['id'] for p in original])
        self.assertNotIn('GENERATED_COMMON_CONDITION', json.dumps(original))

    def test_unlocatable_common_condition_is_never_replaced_by_candidate_text(self):
        sample = {'sourceItemId':'i1','sourceId':'s1','locator':'第1页/1.1','targetIds':['q1']}
        self.course['exams'] = [{'id':'paper','questionIds':['q1'],
            'instructions':[{'type':'paragraph','text':'生成的公共题设，不能作为原文'}]}]
        with self.assertRaisesRegex(ValueError, '共同条件缺少可定位'):
            _sample_pages(sample, self.inventory, self.pages, self.plan, self.course)
        self.inventory['items'][1]['kind'] = 'exam_conditions'
        original = _sample_pages(sample, self.inventory, self.pages, self.plan, self.course)
        self.assertIn(self.inventory['items'][1]['pageId'], [p['id'] for p in original])


class ReviewImageFlowTests(unittest.TestCase):
    def test_original_figures_and_handwriting_reach_every_review_without_internal_records(self):
        """Run real extraction, generation restoration, sampling and HTML building."""
        from PIL import Image

        def raster(color):
            buffer = io.BytesIO()
            Image.new('RGB', (3, 3), color).save(buffer, format='PNG')
            return buffer.getvalue()

        question_bytes, answer_bytes, handwriting_bytes = map(raster, ('red', 'green', 'blue'))
        expected_images = {question_bytes, answer_bytes, handwriting_bytes}

        def block(raw, label):
            return {'type': 'image', 'path': label + '.png', 'alt': label,
                    'sha256': hashlib.sha256(raw).hexdigest(),
                    'data': 'data:image/png;base64,' + base64.b64encode(raw).decode()}

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            course = json.loads((ROOT / 'skill/tests/fixtures/general.json').read_text())
            course['questions'][0]['prompt'].append(block(question_bytes, 'synthetic-question-figure'))
            course['questions'][0]['answer']['blocks'].append(block(answer_bytes, 'synthetic-answer-figure'))
            _, backup, manifest = review_inputs(root, course)
            sentinel = 'PRIVATE_INTERNAL_ATTEMPT_METADATA_NOT_FOR_MODEL'
            backup['tables']['attempts'][0].update(attachments=['handwriting'], localOnlyComment=sentinel)
            backup['tables']['notes'].append({'id': 'private-note', 'text': sentinel})
            backup['tables']['attachments'] = [
                {'id': 'handwriting', 'name': 'synthetic-handwriting.png',
                 'contentHash': hashlib.sha256(handwriting_bytes).hexdigest(),
                 'blob': {'__studyBlob': True, 'type': 'image/png',
                          'data': base64.b64encode(handwriting_bytes).decode()}},
                {'id': 'unselected-attachment', 'name': sentinel, 'blob': sentinel}]
            uploaded = next(item for item in manifest['files'] if item['role'] == 'learning_record')
            path = root / uploaded['path']
            path.write_text(json.dumps(backup, ensure_ascii=False), encoding='utf-8')
            uploaded['sha256'] = hashlib.sha256(path.read_bytes()).hexdigest()
            uploaded['id'] = 'src-' + uploaded['sha256'][:20]

            seen = []
            outer = self

            class Inspect(LearningModel):
                def ask(self, stage, instructions, data, images=()):
                    outer.assertNotIn(sentinel, json.dumps(data))
                    seen.append((stage, copy.deepcopy(data), [Path(image).read_bytes() for image in images]))
                    result = super().ask(stage, instructions, data, images)
                    if stage.startswith('review:'):
                        q = data['candidate']['questions'][0]
                        source_visuals = [e for e in data['context']['pageFragments'] if 'visualId' in e]
                        outer.assertEqual(len(source_visuals), 2)
                        prior = q['answer']['blocks'][-1]
                        paths = [[len(q['prompt'])-2],
                                 [len(q['prompt'])+len(q['answer']['blocks'])-1, len(prior['blocks'])-1]]
                        result['visualReviews'] = {e['visualId']: dict(targetId=q['id'],path=path,
                            evidence='核对原题红色与原解绿色两张插图的文件内容及所在位置。')
                            for e,path in zip(source_visuals,paths)}
                    return result

            config = replace(Config(), api_key='synthetic-only', model='explicit-test-double')
            result = Converter(config, Inspect, browser_double).run(
                root, manifest, lambda *args, **kwargs: None, lambda: False)
            self.assertEqual(result['status'], 'ready', result)
            selected = json.loads((root / 'extraction.json').read_text())
            self.assertIn(sentinel, json.dumps(selected['pages'][0]['reviewEntry']))
            self.assertIsNone(selected['pages'][0]['image'])
            self.assertEqual(len(selected['pages'][0]['images']), 3)
            prefixes = ('unit:', 'review:', 'preparation-review:', 'independent-source:', 'independent-compare:')
            allowed_page_fields = {'id', 'sourceId', 'locator', 'text', 'image', 'images'}
            for prefix in prefixes:
                requests = [(stage, data, images) for stage, data, images in seen if stage.startswith(prefix)]
                self.assertTrue(requests, prefix)
                for stage, data, images in requests:
                    with self.subTest(stage=stage):
                        self.assertEqual(set(images), expected_images)
                        self.assertEqual(len(images), 3, 'shared question/answer images should not be sent twice')
                        pages = data.get('originalPages', data.get('context', data).get('pages', []))
                        for page in pages:
                            self.assertLessEqual(set(page), allowed_page_fields)
                            self.assertNotIn('reviewEntry', page)
            for request_file in (root / 'checks/independent-review').glob('*-request.json'):
                request = json.loads(request_file.read_text())
                self.assertNotIn(sentinel, json.dumps(request))
                self.assertTrue(request['originalPages'])
                for page in request['originalPages']:
                    self.assertLessEqual(set(page), allowed_page_fields)


if __name__ == '__main__':
    unittest.main()
