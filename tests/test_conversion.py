"""Contract tests use a clearly isolated model double, never a public demo mode."""
import copy
import hashlib
import io
import json
import re
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from dataclasses import replace
import urllib.request
import zipfile

from portal.config import Config
from portal.extract import InputProblem, extract_sources
from portal.model import ResponsesModel, ModelProblem, NoRedirect
from portal.runner import Converter, stabilize_ids, load_pipeline, _unit_receipt, _verify_reviewed_units, QualityProblem

ROOT = Path(__file__).resolve().parents[1]


def synthetic_parts(questions):
    # The uploaded test chapter contains exactly one complete answer block per question.
    rows = {}
    for q in questions:
        text = q['answer']['blocks'][0]['text']
        if len(q['parts']) == 1:
            quotes = [text]
        else:
            boundary = text.index('（2）')
            quotes = [text[:boundary], text[boundary:]]
        assert len(quotes) == len(q['parts'])
        rows[q['id']] = {}
        for p, quote in zip(q['parts'], quotes):
            conclusion = dict(block=0, quote=quote)
            requirements = dict(result=copy.deepcopy(conclusion))
            if len(q['parts']) == 1:
                requirements['method'] = dict(block=0, quote='回查采集笔记')
            elif p['id'] == 'b':
                requirements['reason'] = dict(block=0, quote='相邻记录不证明采集日期相同')
                requirements['method'] = dict(block=0, quote='核查原始笔记')
            rows[q['id']][p['id']] = dict(status='ready', blocks=[0], provenance=q['answer']['provenance'],
                sourceRefs=copy.deepcopy(q['answer']['sourceRefs']), conclusion=conclusion, requirements=requirements)
    return rows


def synthetic_step(request, result):
    """Test-only reviewer. Use the source and exact relation of the current request."""
    location = request['sources'][0]
    return dict(id=request['id'], evidence=dict(status='verified', expression=request['expression'],
                sourceId=location['sourceId'], locator=location['locator'],
                method='对照标本原标签与各项登记内容，分别计数', result=result, issues=[]))


def synthetic_evidence(unit):
    notes = {('例1-1', 'a'): '代号不符时保留两份记录并回查笔记。',
             ('练习1', 'a'): '逐项核对代号、日期和观察者。',
             ('练习1', 'b'): '相邻记录不能证明日期一致，核查原始笔记。'}
    return {q['id']: {p['id']: '合成测试替身核对。' + notes[q['number'], p['id']] for p in q['parts']}
            for q in unit['questions']}


def synthetic_passages(requests):
    # Headings live in number / provenance while substantive clauses remain in the text.
    quotes = {6:'实物标签为 S01，登记表为 S10，其他信息相同',
              7:'保留两种代号，标记冲突，回查采集笔记',
              8:'（1）写出标签的三个必要字段'}
    return [dict(id=r['id'],refs=[dict(block=r['blocks'][0],quote=quotes[r['line']])],
                 review='合成替身核对题号、原解标注和原句内容分别保留。',
                 differences={'number':'题号另在题目编号中呈现，正文保留原样本代号与条件。',
                              'math':{6:'例号中的横线起分隔作用，两个样本代号仍为 S01 与 S10。',
                                      7:'原资料解答的冒号标注已单列，保留两种代号和回查步骤。',
                                      8:'题号与冒号在题目首行单列，第一问和第二问保持独立。'}[r['line']]})
            for r in requests]


def synthetic_bindings(data, coverage):
    """Use prompt + answer indices for the example, and the saved prompt for each review snapshot."""
    targets = {row['sourceItemId']: row['targets'][-1] for row in coverage}
    review = data['userRequest'].get('learningTask') == 'targeted-review'
    return [dict(sourceItemId=p['sourceItemId'], line=p['line'], column=p['column'],
                 targetId=targets[p['sourceItemId']], blocks=([p['line']-1] if review else [1 if p['line'] == 7 else 0]))
            for p in data['pageParagraphs']]


def synthetic_exclusions(data):
    """Only for the self-authored source fragments in these tests."""
    reviews = []
    for row in data['exclusions']:
        line = row['line']
        text = data['page']['text'].splitlines()[line-1]
        note = f"合成测试替身核对{row['group']}第{line}行第{row['column']}列，测试说明与正文分列。{text}"
        reviews.append(dict(id=row['id'],review=note))
    return dict(issues=[],reviews=reviews)


class FixtureModel:
    """Only for orchestration tests; assertions exercise real builder/validators."""
    def __init__(self, config, root, cancelled):
        self.calls = []

    def ask(self, stage, instructions, data, images=()):
        self.calls.append(stage)
        if stage.startswith('exclusion-review:'):
            return synthetic_exclusions(data)
        if stage.startswith('inventory:'):
            items = [
                {'kind':'lesson','label':'标签','chapterHint':'第一章','summary':'三个字段与缺失标记','expectedParts':[]},
                {'kind':'example','label':'例1-1','chapterHint':'第一章','summary':'S01 与 S10 冲突','expectedParts':['a']},
                {'kind':'exercise','label':'练习1','chapterHint':'第一章','summary':'字段与日期缺失','expectedParts':['a','b']}]
            teaching = {5: 0, 6: 1, 7: 1, 8: 2}
            metadata = {1: '来源说明', 2: '题名和页码', 3: '章标题', 4: '节标题',
                        9: '练习无原解的说明，补解按 AI 来源标注', 10: '节选范围说明'}
            excluded = []
            for p in data['paragraphCandidates']:
                line = p['line']
                ref = dict(line=line, column=p['column'])
                if line in teaching:
                    items[teaching[line]].setdefault('paragraphRefs', []).append(ref)
                elif line in metadata:
                    excluded.append(dict(ref, classification='heading' if line in (3, 4) else 'metadata',
                                         reason=metadata[line]))
            return dict(visualCount=0, readability='clear', pageKind='teaching', reason='自编文字节选仅有标签字段和练习，逐行核对未见图表', issues=[],
                        items=items, excludedParagraphs=excluded)
        if stage == 'plan':
            return {'title':'测试用标本记录','edition':'自编测试版','mode':'textbook','reason':'仅一本节选','disciplines':['general'],
                    'scopeDescription':'仅所上传的自编测试节选','completeness':'excerpt','issues':[], 'excluded':[],
                    'chapters':[{'id':'ch1','title':'第一章 标本标签','units':[{'id':'u01','itemIds':[i['id'] for i in data['inventory']]}]}],
                    'taskContract': {'version':1,'goal':'理解标签字段与冲突核查','basis':'用户选择的主资料、用途和学习要求',
                        'sourceUses':[{'sourceId':s['id'],'usage':'primary' if s['id'] in data['primarySourceIds'] else s.get('usage') or 'explanation','chapterIds':['ch1'],'purpose':s.get('purpose') or '按上传资料用途编排本章'} for s in data['sources']],
                        'chapterPlans':[{'chapterId':'ch1','mode':'textbook','primarySourceIds':data['primarySourceIds'],'emphasis':'字段、缺失与冲突处理'}], 'pendingMaterials':[]}}
        if stage.startswith('unit:'):
            fixture = json.loads((ROOT/'skill/tests/fixtures/general.json').read_text())
            mapping = {'k1':'u01_k1','q1':'u01_q1','ex1':'u01_ex1'}
            fixture['chapters'][0]['sections'][0]['id'] = mapping['k1']
            for q in fixture['questions']:
                q['id'] = mapping[q['id']]
                q['knowledgeIds'] = ['u01_k1']
            for row, item in zip(fixture['coverage'], data['inventory']):
                row['sourceItemId'] = item['id']
                row['targets'] = [mapping[x] for x in row['targets']]
            return {'paragraphBindings':synthetic_bindings(data, fixture['coverage']),
                    'partSolutions':synthetic_parts(fixture['questions']),'sections':fixture['chapters'][0]['sections'],'questions':fixture['questions'],'coverage':fixture['coverage'],
                    'learningMap':[{'sourceItemId':row['sourceItemId'],'disposition':'integrated','explanationTargets':row['targets'],
                                    'summaryTargets':[],'emphasisTargets':[], 'summaryNote':'本节讲解或原题已完整呈现，不重复抄写独立总结',
                                    'emphasisNote':'按用户学习目标解释字段和冲突，不推测考纲','evidence':'合成来源条目进入对应讲解或完整原题'} for row in fixture['coverage']],
                    'exams':[],'issues':[]}
        if stage.startswith('review:'):
            return {'pass':True,'passageReviews':synthetic_passages(data['passageRequests']),
                    'partReviews':synthetic_evidence(data['candidate']),
                    'pointReviews':{k:'合成替身对照小节位置及别名' for k in data['candidate'].get('pointLocations',{})},
                    'reviewedItemIds':[i['id'] for i in data['context']['inventory']], 'evidence':'测试替身：核查三项来源，仅用于测试流程', 'issues':[]}
        if stage == 'global-review':
            return {'pass':True,'evidence':'测试替身：索引完整', 'issues':[]}
        if stage.startswith('independent-source:'):
            sample = data['packet']['samples'][0]
            return {'observation':{'sampleId':sample['sampleId'],'sourceId':sample['sourceId'],'locator':sample['locator'],
                'expectedPoints':['测试替身：按原节选核对字段、缺失与冲突；仅用于编排测试'],
                'evidence':'测试替身：本次原页 '+sample['locator']+' 的样本 '+sample['sampleId']+'，不代表实际模型审读'}}
        if stage.startswith('independent-compare:'):
            sample = data['packet']['samples'][0]
            checks = dict.fromkeys(['sourceFidelity','explanation','summary','emphasis'], 'pass')
            if sample['reviewMode'] == 'reference':
                checks.update(summary='not-applicable', emphasis='not-applicable')
            # Synthetic responses use an actual visible sentence from the test book.
            comparisons = []
            for target in sample['targets']:
                field = 'blocks' if 'blocks' in target else 'prompt'
                for n, block in enumerate(target.get(field, [])):
                    quote = block.get('text', '')[:120]
                    if len(re.sub(r'[\W_]', '', quote)) < 4:
                        continue
                    comparisons.append(dict(point=0,targetId=target['id'],path=['target',field,n,'text'],
                        sourceKey='测试替身',quote=quote,quoteKey=quote,why='测试替身仅对照实际摘录与样本位置，摘录为'+quote))
                    break
                if comparisons:
                    break
            return {'record':{'sampleId':sample['sampleId'],'result':'pass','checks':checks,'comparisons':comparisons,
                'evidence':'测试替身：核对 '+sample['sampleId']+' 目标的引文及定位，仅用于流程验证','issues':[]}}
        if stage == 'visual-review':
            return {'pass':True,'scope':'测试替身，不代表实际视觉核查','evidence':'单元测试依赖注入','issues':[]}
        raise AssertionError(stage)


def browser_double(html, report, timeout):
    report.mkdir(parents=True, exist_ok=True)
    shot = report/'test.png'
    shot.write_bytes(b'test-only-not-a-real-screenshot')
    course = json.loads((html.parents[1] / 'course.json').read_text(encoding='utf-8'))
    ids = [c['id'] for c in course['chapters'] if c['sections']]
    names = ['all-routes-layout'] + [f'study-modes-{cid}-{width}' for cid in ids for width in (1440, 390)]
    if ids:
        names.extend(('notebook-offline-reopen', 'recall-draft', 'recall-process-reopen',
                      'browser-process-reopen', 'actual-backup-download', 'backup-import-dedupe-conflict'))
        if course['questions']:
            names.append('three-immutable-attempts')
    from portal.chapter_checks import training_targets
    probes = []
    for (kind,cid), options in training_targets(course).items():
        target, item = next(iter(options))
        probes.append(dict(status='pass', sample=dict(kind=kind,ch=cid,id=target,item=item)))
    training = dict(status='pass',offline=True,file=str(html.resolve()),browser='test-double',
                    sha256=hashlib.sha256(html.read_bytes()).hexdigest(),opening='file://',checks=probes)
    return {'status':'pass', 'training':training, 'browser':'test-double', 'opening':'file://', 'file':str(html.resolve()),
            'sha256':hashlib.sha256(html.read_bytes()).hexdigest(), 'scope':{'chapters':ids},
            'checks':[{'name':name,'status':'pass'} for name in names],
            'screenshots':[str(shot)], 'detail':'TEST DOUBLE'}


class ConversionTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.config = replace(Config(), api_key='test-only', model='test-model')
        content = (ROOT/'skill/tests/fixtures/general-source.txt').read_bytes()
        (self.root/'input.txt').write_bytes(content)
        self.manifest = {'id':'test','title':'测试','mode':'auto','scope':'','files':[{'id':'s1','name':'input.txt','path':'input.txt','role':'textbook','primary':True,'sha256':hashlib.sha256(content).hexdigest()}]}
    def tearDown(self):
        self.temp.cleanup()
    def run_conversion(self, model=FixtureModel, browser=browser_double):
        return Converter(self.config,model,browser).run(self.root,self.manifest,lambda *a,**kw:None,lambda:False)
    def test_full_flow_real_builder_with_explicit_model_and_browser_doubles(self):
        self.assertNotIn('modelProvider', self.manifest)
        r=self.run_conversion()
        self.assertEqual(r['status'],'ready',r)
        self.assertNotIn('modelProvider', self.manifest)
        self.assertTrue((self.root/r['artifact']).is_file())
        course=json.loads((self.root/'course.json').read_text())
        self.assertEqual(course['schemaVersion'],2)
        self.assertEqual(len(course['questions']),2)
        self.assertEqual(load_pipeline(self.config.skill_dir).audit_reviews(course,json.loads((self.root/'source-inventory.json').read_text()))['status'],'pass')
        self.assertTrue(all(r.get('binding') for r in course['semanticReviews']))
        self.assertEqual(load_pipeline(self.config.skill_dir).audit_independent(course,json.loads((self.root/'source-inventory.json').read_text()),required=True)['status'],'sampled-pass')
        self.assertEqual(len(course['chapterChecks']), len(course['chapters']))
        for row in course['chapterChecks']:
            self.assertIn('test-double', row['reviewer'])
            for width in (1440, 390):
                self.assertIn(f"study-modes-{row['chapterId']}-{width}", row['checks'])
        self.assertEqual(course['scope']['completeness'],'excerpt')
        self.assertTrue(course['version'].startswith('v-'))
        self.assertTrue((self.root/'full-source-inventory.json').exists())
        self.assertTrue((self.root/'checks/browser-final.json').exists())
    def test_step_review_is_required_per_unresolved_relation_and_remains_private(self):
        seen = {}
        class Steps(FixtureModel):
            def ask(self,stage,instructions,data,images=()):
                result = super().ask(stage,instructions,data,images)
                if stage.startswith('inventory:'):
                    seen['layout'] = data['layoutWarnings'], data['boundaryCandidates']
                if stage.startswith('unit:'):
                    seen['instructions'] = instructions
                    seen['order'] = [p['occurrence'] for p in data['pageParagraphs']]
                    result['questions'][1]['answer']['blocks'][0]['text'] += '每件记录字段数 n=3。1+1+1=3。'
                if stage.startswith('review:'):
                    seen['requests'] = data['stepRequests']
                    if stage.endswith(':1'):
                        result['stepReviews'] = [synthetic_step(data['stepRequests'][0], '代号、日期与观察者三项分别计数，单件必要字段数 n=3。')]
                return result
        result = self.run_conversion(Steps)
        self.assertEqual(result['status'],'ready',result)
        self.assertEqual(seen['layout'],([],[]))
        self.assertEqual(seen['order'],[5,6,7,8])
        for token in ['whySteps','example 举例','precision 精度']:
            self.assertIn(token,seen['instructions'])
        step, = seen['requests']
        self.assertEqual((step['id'],step['questionId'],step['path'],step['ordinal']),(1,'u01_q1',[0],1))
        first=json.loads((self.root/'checks/u01-attempt-1.json').read_text())
        self.assertIn('逐项说明',str(first['errors']))
        self.assertEqual(first['stepRequests'],seen['requests'])
        check=next(c for c in result['checks'] if c['name']=='中间等式核查')
        self.assertIn('自动复算 1 处',check['detail'])
        self.assertIn('另由模型独立核对 1 处',check['detail'])
        html=(self.root/result['artifact']).read_text()
        for private in ('stepRequests','stepReviews','单件必要字段数'):
            self.assertNotIn(private,html)

    def test_wrong_intermediate_value_on_a_self_assessed_question_blocks_delivery(self):
        class Wrong(FixtureModel):
            def ask(self,stage,instructions,data,images=()):
                result=super().ask(stage,instructions,data,images)
                if stage.startswith('unit:'):
                    result['questions'][1]['answer']['blocks'][0]['text'] += '1+1+1=4=3。'
                return result
        result=self.run_conversion(Wrong)
        self.assertEqual(result['status'],'needs_attention',result)
        self.assertIn('两侧数值不一致',result['message'])
        self.assertNotIn('artifact',result)

    def test_step_evidence_rejects_short_duplicate_unknown_and_boolean_ids(self):
        from portal.runner import _review_steps, _training_scope
        checks=load_pipeline(ROOT/'skill').steps33
        expected=[dict(id=i,expression=expression,sources=[dict(sourceId='s1',locator='第1页')])
                  for i,expression in enumerate(('n=3','m=2'),1)]
        valid=[synthetic_step(req,note) for req,note in zip(expected,(
               '样本标签实际要求的代号、采集日期、观察者共三项。','实物标签与登记表各有一个编号，故共两处。'))]
        self.assertFalse(_review_steps(expected,dict(stepReviews=valid),checks))
        for row in (valid[1],dict(valid[0],id=3),dict(valid[0],id=True),dict(valid[0],evidence='通过')):
            self.assertTrue(_review_steps(expected,dict(stepReviews=[row,valid[1]]),checks))
        self.assertEqual(_training_scope(dict(deepReading={'s':{'whySteps':[{},{}]}}))['whySteps'],2)

    def test_step_reviews_reject_mismatches_disputes_and_reused_comments(self):
        from portal.runner import _review_steps
        checks=load_pipeline(ROOT/'skill').steps33
        expected=[dict(id=i,expression=expression,sources=[dict(sourceId='s1',locator='第1页/标签')])
                  for i,expression in enumerate(('n=3','m=2'),1)]
        one=synthetic_step(expected[0],'标签要求代号、日期和观察者，故需登记三项。')
        two=synthetic_step(expected[1],'实物与登记表各有一处编号，两个位置均已逐一比对。')
        self.assertFalse(_review_steps(expected,dict(stepReviews=[two,one]),checks))
        for wrong in (dict(expression='n=4'),dict(sourceId='s2'),dict(locator='第2页'),
                      dict(result='此步骤推导有误，需要检查。'),dict(result=two['evidence']['result']),
                      dict(result='每个字段数一次，故 1+1+1=4。'),dict(issues=['待核查']),
                      dict(method='略'),dict(status='failed')):
            with self.subTest(wrong=wrong):
                invalid=dict(one,evidence=dict(one['evidence'],**wrong))
                self.assertTrue(_review_steps(expected,dict(stepReviews=[invalid,two]),checks))
        bare=dict(one,evidence=one['evidence']['result'])
        self.assertTrue(_review_steps(expected,dict(stepReviews=[bare,two]),checks))

    def test_v12_bad_unit_conversion_is_repaired_before_download(self):
        attempts=[]
        class Repair(FixtureModel):
            def ask(self,stage,instructions,data,images=()):
                reply=super().ask(stage,instructions,data,images)
                if stage.startswith('unit:'):
                    attempts.append(copy.deepcopy(data['repairErrors']))
                    result='2元/人' if stage.endswith(':0') else '20000元/人'
                    reply['sections'][0]['blocks'].append(dict(type='paragraph',text='2万元/人='+result+'。'))
                return reply
        result=self.run_conversion(Repair)
        self.assertEqual(result['status'],'ready',result)
        self.assertEqual(len(attempts),2)
        self.assertFalse(attempts[0])
        self.assertIn('单位换算',str(attempts[1]))
        self.assertEqual(json.loads((self.root/'checks/u01-precheck-1.json').read_text()),{'errors':attempts[1]})
        self.assertFalse((self.root/'checks/u01-attempt-1.json').exists())
        body=(self.root/result['artifact']).read_text()
        self.assertIn('2万元/人=20000元/人',body)
        self.assertNotIn('2万元/人=2元/人',body)

    def test_v12_bad_review_summary_blocks_download_even_with_valid_comparisons(self):
        class Incorrect(FixtureModel):
            def ask(self,stage,instructions,data,images=()):
                reply=super().ask(stage,instructions,data,images)
                if stage.startswith('independent-compare:'):
                    reply['record']['evidence']+='逐项核算，3÷3=50%，与原件一致。'
                return reply
        result=self.run_conversion(Incorrect)
        self.assertEqual(result['status'],'needs_attention',result)
        self.assertIn('comparisons',result['message'])
        self.assertFalse((self.root/'output/学习教材.html').exists())

    def test_v11_wrong_weight_denominator_is_repaired_before_binding(self):
        class Repair(FixtureModel):
            def ask(self,stage,instructions,data,images=()):
                reply=super().ask(stage,instructions,data,images)
                if stage.startswith('unit:'):
                    assert 'weightedMean' in instructions and 'feedback.selfCheck' in instructions
                    divisor=2 if stage.endswith(':0') else 10
                    reply['sections'][0]['blocks'].append(dict(type='math',tex=r'\bar{x}=(2*10+8*20)/'+str(divisor)))
                if stage.startswith('review:'):
                    req,=data['stepRequests']
                    value=90 if stage.endswith(':0') else 18
                    reply['stepReviews']=[synthetic_step(req,'加权等式中人数为二和八，平均值为'+str(value)+'。')]
                return reply
        result=self.run_conversion(Repair)
        self.assertEqual(result['status'],'ready',result)
        first=json.loads((self.root/'checks/u01-attempt-1.json').read_text())
        self.assertIn('分母',str(first['errors']))
        record,=json.loads((self.root/'course.json').read_text())['calculationReviews'].values()
        self.assertIn('18',record['result'])
        self.assertTrue(record['expression'].endswith('/10'))

    def test_v10_changed_readings_with_identical_mean_need_new_evidence(self):
        class Repair(FixtureModel):
            def ask(self, stage, instructions, data, images=()):
                r=super().ask(stage,instructions,data,images)
                if stage.startswith('unit:'):
                    r['sections'][0]['blocks'].append(dict(type='math',tex=r'\bar{x}=\frac{800+1000+1200}{3}'))
                if stage.startswith('review:'):
                    values='700,1000,1300' if stage.endswith(':0') else '800、1000、1200'
                    note='原始读数为 '+values+' 毫米。逐笔复算，均值为 1000 毫米。'
                    req,=data['stepRequests']
                    r['stepReviews']=[synthetic_step(req,note)]
                return r
        result=self.run_conversion(Repair)
        self.assertEqual(result['status'],'ready',result)
        first=json.loads((self.root/'checks/u01-attempt-1.json').read_text())
        self.assertIn('逐笔',str(first['errors']))
        record,=json.loads((self.root/'course.json').read_text())['calculationReviews'].values()
        self.assertIn('800、1000、1200',record['result'])
        self.assertTrue(record['targetId'].startswith('section_'))

    def test_v9_incorrect_step_result_is_returned_for_repair(self):
        class Repair(FixtureModel):
            def ask(self, stage, instructions, data, images=()):
                r=super().ask(stage,instructions,data,images)
                if stage.startswith('unit:'):
                    r['sections'][0]['blocks'].append(dict(type='paragraph',text='最少字段数 n=3。'))
                if stage.startswith('review:'):
                    note='核对代号、日期和观察者三项必要字段，每一项各计一次，故 n='
                    r['stepReviews']=[synthetic_step(data['stepRequests'][0],note+('4。' if stage.endswith(':0') else '3。'))]
                return r
        result=self.run_conversion(Repair)
        self.assertEqual(result['status'],'ready',result)
        first=json.loads((self.root/'checks/u01-attempt-1.json').read_text())
        self.assertIn('逐式复核',str(first['errors']))
        record,=json.loads((self.root/'course.json').read_text())['calculationReviews'].values()
        self.assertIn('n=3',record['result'])
        self.assertTrue(record['targetId'].startswith('section_'))

    def test_steps_from_body_and_recall_are_rebound_after_id_changes_and_kept_private(self):
        notes = {'body':'正文核对字段总数，样本代号、日期和观察者每项计一次，故 n=3。',
                 'recall':'回忆核对实物与登记表的两个不同编号，故 m=2，不能据此认定同一件实物。'}

        class MixedSteps(FixtureModel):
            def ask(self, stage, instructions, data, images=()):
                result = super().ask(stage, instructions, data, images)
                if stage.startswith('unit:'):
                    section = result['sections'][0]
                    section['blocks'].append(dict(type='paragraph',text='最少字段数 n=3。'))
                    result['recallItems'] = [dict(id='u01_pair',version='1',sectionId=section['id'],
                        sourceRefs=section['sourceRefs'],prompt='实物与登记表共要核对多少处编号？',
                        reason='编号记录个数 m=2。')]
                if stage.startswith('review:'):
                    result['activeReviews'] = {'@u01_pair':'实物和登记表各有一条样本标记，回查二者。'}
                    result['stepReviews'] = [synthetic_step(req,notes[req['scope']])
                                             for req in reversed(data['stepRequests'])]
                if stage.startswith('independent-'):
                    assert 'calculationReviews' not in json.dumps(data)
                return result

        result = self.run_conversion(MixedSteps)
        self.assertEqual(result['status'],'ready',result)
        course = json.loads((self.root/'course.json').read_text())
        pipeline = load_pipeline(ROOT/'skill')
        report = pipeline.grade_report(course)
        self.assertEqual((report['reviewedSteps'],report['pendingSteps'],report['failedSteps']),(2,0,0))
        self.assertEqual({row['scope']:course['calculationReviews'][row['key']]['result']
                          for row in report['stepReview']},notes)
        for row in report['stepReview']:
            evidence = course['calculationReviews'][row['key']]
            self.assertEqual(evidence['targetId'],row['targetId'])
            self.assertEqual(evidence['expression'],row['expression'])
            self.assertIn({k:evidence[k] for k in ('locator','sourceId')}, row['sources'])
        recall = next(row for row in report['stepReview'] if row['scope']=='recall')
        self.assertEqual(recall['path'][0],course['recallItems'][0]['id'])
        self.assertNotEqual(recall['path'][0],'u01_pair')
        html = (self.root/result['artifact']).read_text()
        for secret in ['calculationReviews',*notes.values(),*course['calculationReviews']]:
            self.assertNotIn(secret,html)
        course['recallItems'][0]['reason'] = '编号记录个数 m=3。'
        self.assertEqual(pipeline.grade_report(course)['pendingSteps'],1)

    def test_wrong_body_calculation_cannot_be_ignored_even_if_final_answer_is_right(self):
        class WrongBody(FixtureModel):
            def ask(self,stage,*args):
                assert not stage.startswith('review:')
                result = super().ask(stage,*args)
                if stage.startswith('unit:'):
                    result['sections'][0]['blocks'].append(dict(type='paragraph',text='1+1+1=4=3。'))
                return result
        result = self.run_conversion(WrongBody)
        self.assertEqual(result['status'],'needs_attention',result)
        self.assertIn('两侧数值不一致',result['message'])

    def test_author_cannot_supply_preapproved_calculations(self):
        class Author(FixtureModel):
            def ask(self,stage,*args):
                assert not stage.startswith('review:')
                result = super().ask(stage,*args)
                if stage.startswith('unit:'):
                    result['calculationReviews'] = {'fake':'我已复核所有公式、单位与推导。'}
                return result
        result = self.run_conversion(Author)
        self.assertEqual(result['status'],'needs_attention',result)
        self.assertIn('私有核查字段',result['message'])

    def test_condition_change_and_practice_link_survive_renaming_and_sampling(self):
        seen = []
        case = json.loads((ROOT/'skill/examples/demo-course.json').read_text())['deepReading']['k1']['changeCase']
        class Guide(FixtureModel):
            remove = False
            def ask(self,stage,instructions,data,images=()):
                result = super().ask(stage,instructions,data,images)
                if stage.startswith('unit:'):
                    assert 'changeCase' in instructions
                    lesson = result['sections'][0]
                    guide = dict(origin='ai',title='同一批样本如何对应？',sourceRefs=lesson['sourceRefs'],
                                 layers=[dict(kind='reason',text='批次内核对样本标签，再检查原记录和缺失项。')])
                    guide['changeCase'] = dict(case,practiceId='u01_q1')
                    if self.remove:
                        if stage.endswith(':0'):
                            guide['changeCase']['fixed'] = '略'
                        else:
                            guide.pop('changeCase')
                    result['deepReading'] = {lesson['id']:guide}
                if stage.startswith('review:'):
                    assert 'changeCase' in instructions
                    result['deepReviews'] = {'u01_k1':'两件不同实物可能重码，不能直接删掉看似重复的编号。'}
                if stage.startswith('independent-source:'):
                    assert 'teachingGuides' not in data['packet']['samples'][0]
                if stage.startswith('independent-compare:'):
                    assert 'changeCase' in instructions
                    seen.extend(data['packet']['samples'][0].get('teachingGuides',{}).values())
                return result

        result = self.run_conversion(Guide)
        self.assertEqual(result['status'],'ready',result)
        course = json.loads((self.root/'course.json').read_text())
        revised = dict(case,practiceId=course['questions'][1]['id'])
        self.assertTrue(seen)
        for guide in seen:
            self.assertEqual(guide['changeCase'],revised)
            self.assertNotIn('review',guide)
        Guide.remove = True
        result = self.run_conversion(Guide)
        self.assertEqual(result['status'],'needs_attention',result)
        self.assertIn('不得删除',result['message'])

    def test_support_is_reviewed_and_cannot_be_dropped_as_repair(self):
        expected=json.loads((ROOT/'skill/examples/demo-course.json').read_text())['deepReading']['k1']
        reviewed=[]
        class Help(FixtureModel):
            invalidate=False
            def ask(self,stage,instructions,data,images=()):
                result=super().ask(stage,instructions,data,images)
                if stage.startswith('unit:'):
                    assert 'support' in instructions
                    section=result['sections'][0]
                    guide=dict(origin='ai',title='如何核对一张样本标签？',sourceRefs=section['sourceRefs'],
                               layers=[dict(kind='condition',text='同一个编号可能出现在两个批次。')],
                               whySteps=copy.deepcopy(expected['whySteps']),support=copy.deepcopy(expected['support']))
                    if self.invalidate:
                        if stage.endswith(':0'):
                            guide['support']['step']=len(guide['whySteps'])
                        else:
                            del guide['support']
                    result['deepReading']={section['id']:guide}
                if stage.startswith('review:'):
                    assert 'support' in instructions
                    result['deepReviews']={'u01_k1':'先对照编号的批次和标签，再按原始采集单核对两件样本。'}
                if stage.startswith('independent-compare:'):
                    assert 'support' in instructions
                    reviewed.extend(data['packet']['samples'][0].get('teachingGuides',{}).values())
                return result
        result=self.run_conversion(Help)
        self.assertEqual(result['status'],'ready',result)
        self.assertTrue(reviewed)
        self.assertTrue(all(g['support']==expected['support'] for g in reviewed))
        Help.invalidate=True
        result=self.run_conversion(Help)
        self.assertEqual(result['status'],'needs_attention',result)
        self.assertNotIn('artifact',result)
        self.assertIn('不得删除',result['message'])

    def test_stable_question_ids_do_not_depend_on_processing_unit_name(self):
        a=json.loads((ROOT/'skill/tests/fixtures/general.json').read_text())
        b=copy.deepcopy(a)
        b['questions'][0]['id']='another_processing_unit_example'
        b['coverage'][1]['targets']=['another_processing_unit_example']
        b['semanticReviews'][0]['targetIds'][1]='another_processing_unit_example'
        stabilize_ids(a);stabilize_ids(b)
        self.assertEqual(a['questions'][0]['id'],b['questions'][0]['id'])
        self.assertEqual(a['coverage'],b['coverage'])
    def test_stable_point_identity_survives_unit_rename_and_keeps_existing_ids(self):
        original = json.loads((ROOT/'skill/tests/fixtures/general.json').read_text())
        a, b = copy.deepcopy(original), copy.deepcopy(original)
        for book, label in [(a, 'first'), (b, 'second')]:
            section = book['chapters'][0]['sections'][0]
            section['knowledgePoints'] = [{'id': label, 'title': '核对编号', 'questionIds': ['ex1']}]
        stabilize_ids(original)
        stabilize_ids(a)
        stabilize_ids(b)
        self.assertEqual(a, b)
        point, = a['chapters'][0]['sections'][0].pop('knowledgePoints')
        self.assertEqual(point['questionIds'], [original['questions'][0]['id']])
        self.assertEqual(a, original)
    def test_bailian_provenance_in_finished_course(self):
        self.config=replace(self.config,provider='bailian',bailian_workspace_id='test-space')
        self.manifest['modelProvider']='bailian'
        result=self.run_conversion()
        self.assertEqual(result['status'],'ready',result)
        course=json.loads((self.root/'course.json').read_text())
        self.assertTrue(all(r['reviewer']=='阿里云百炼/test-model' for r in course['semanticReviews']))
        self.assertIn('阿里云百炼',course['acceptance'][0]['text'])
        self.assertNotIn('OpenAI',course['acceptance'][0]['text'])
    def test_direct_converter_rejects_provider_change_before_model_construction(self):
        constructed=[]
        def model_factory(*args):
            constructed.append(args[0].provider)
            return FixtureModel(*args)
        self.config=replace(self.config,provider='bailian',bailian_workspace_id='test-space')
        for recorded in ('missing', 'openai', None, 'unknown'):
            with self.subTest(recorded=recorded):
                if recorded == 'missing':
                    self.manifest.pop('modelProvider', None)
                else:
                    self.manifest['modelProvider']=recorded
                before=copy.deepcopy(self.manifest)
                result=self.run_conversion(model_factory)
                self.assertEqual(result['status'],'needs_attention')
                self.assertIn('重新上传',result['message'])
                self.assertNotIn('artifact',result)
                self.assertEqual(self.manifest,before)
        self.assertEqual(constructed,[])
    def test_unclear_page_blocks_generation(self):
        class Unclear(FixtureModel):
            def ask(self,stage,*a,**kw):
                result=super().ask(stage,*a,**kw)
                if stage.startswith('inventory:'):result['readability']='uncertain'
                return result
        r=self.run_conversion(Unclear)
        self.assertEqual(r['status'],'needs_attention')
        self.assertNotIn('artifact',r)
    def test_inventory_omission_in_plan_blocks(self):
        class Omit(FixtureModel):
            def ask(self,stage,*a,**kw):
                result=super().ask(stage,*a,**kw)
                if stage=='plan':result['chapters'][0]['units'][0]['itemIds'].pop()
                return result
        self.assertEqual(self.run_conversion(Omit)['status'],'needs_attention')
    def test_unauthorized_scope_exclusion_blocks(self):
        class Exclude(FixtureModel):
            def ask(self,stage,*a,**kw):
                result=super().ask(stage,*a,**kw)
                if stage=='plan':result['excluded']=[{'itemId':result['chapters'][0]['units'][0]['itemIds'].pop(),'reason':'过长'}]
                return result
        self.assertEqual(self.run_conversion(Exclude)['status'],'needs_attention')
    def test_missing_subquestion_repaired_then_retested(self):
        class Repair(FixtureModel):
            attempts=0
            def ask(self,stage,*a,**kw):
                result=super().ask(stage,*a,**kw)
                if stage.startswith('unit:'):
                    type(self).attempts+=1
                    if type(self).attempts==1:result['questions'][1]['parts'].pop()
                return result
        self.assertEqual(self.run_conversion(Repair)['status'],'ready')
        self.assertEqual(Repair.attempts,2)
    def test_repeated_bad_source_stops_after_three_and_never_downloads(self):
        class Broken(FixtureModel):
            attempts=0
            def ask(self,stage,*a,**kw):
                result=super().ask(stage,*a,**kw)
                if stage.startswith('unit:'):
                    type(self).attempts+=1
                    result['questions'][1]['parts'].pop()
                return result
        self.assertEqual(self.run_conversion(Broken)['status'],'needs_attention')
        self.assertEqual(Broken.attempts,3)
    def test_unreviewed_item_cannot_pass(self):
        class Review(FixtureModel):
            def ask(self,stage,*a,**kw):
                result=super().ask(stage,*a,**kw)
                if stage.startswith('review:'):result['reviewedItemIds'].pop()
                return result
        self.assertEqual(self.run_conversion(Review)['status'],'needs_attention')
    def test_unscoped_browser_double_cannot_certify_plain_lesson(self):
        def unscoped(*args):
            result = browser_double(*args)
            result.pop('scope')
            return result
        result = self.run_conversion(browser=unscoped)
        self.assertEqual(result['status'], 'needs_attention')
        self.assertNotIn('artifact', result)
        self.assertFalse(json.loads((self.root / 'course.json').read_text()).get('chapterChecks'))

    def test_plain_section_mode_checks_required_before_and_after_acceptance(self):
        for phase in ('browser-preliminary', 'browser-final'):
            for width in (1440, 390):
                with self.subTest(phase=phase, width=width):
                    removed = []
                    def partial(html, report, timeout):
                        result = browser_double(html, report, timeout)
                        if report.name == phase:
                            row = next(c for c in result['checks'] if c['name'].startswith('study-modes-')
                                       and c['name'].endswith(f'-{width}'))
                            result['checks'].remove(row)
                            removed.append(row['name'])
                        return result
                    result = self.run_conversion(browser=partial)
                    self.assertEqual(len(removed), 1)
                    self.assertEqual(result['status'], 'needs_attention')
                    self.assertIn(removed[0], result['message'])
                    self.assertNotIn('artifact', result)

    def test_recall_evidence_required_on_initial_and_final_html(self):
        for phase in ('browser-preliminary', 'browser-final'):
            for name, conflicting in [('recall-draft', False), ('recall-process-reopen', True)]:
                with self.subTest(phase=phase, name=name):
                    def partial(html, report, timeout):
                        result = browser_double(html, report, timeout)
                        if report.name == phase:
                            if conflicting:
                                result['checks'].append({'name': name, 'status': 'not_applicable'})
                            else:
                                result['checks'] = [c for c in result['checks'] if c['name'] != name]
                        return result

                    result = self.run_conversion(browser=partial)
                    self.assertEqual(result['status'], 'needs_attention')
                    self.assertIn(name, result['message'])
                    self.assertNotIn('artifact', result)

    def test_unavailable_browser_cannot_download(self):
        result=self.run_conversion(browser=lambda *a:{'status':'unverified','detail':'missing browser'})
        self.assertEqual(result['status'],'needs_attention')
        self.assertNotIn('artifact',result)
    def test_final_retest_failure_cannot_download(self):
        count=[]
        def check(*args):
            count.append(1)
            return browser_double(*args) if len(count)==1 else {'status':'fail','detail':'regression'}
        self.assertEqual(self.run_conversion(browser=check)['status'],'needs_attention')
    def test_independent_sampling_failure_does_not_open_download(self):
        class FailedSample(FixtureModel):
            def ask(self, stage, *args, **kwargs):
                result = super().ask(stage, *args, **kwargs)
                if stage.startswith('independent-compare:'):
                    result['record']['checks']['explanation'] = 'fail'
                    result['record'].update(result='fail', issues=[{'aspect':'explanation','description':'测试替身：知识点未融入正文'}])
                return result
        result = self.run_conversion(FailedSample)
        self.assertEqual(result['status'], 'needs_attention')
        self.assertNotIn('artifact', result)
        self.assertFalse((self.root/'output/学习教材.html').exists())
        course = json.loads((self.root/'course.json').read_text())
        self.assertTrue(course['independentReview']['required'])
        self.assertTrue(all(r['result'] == 'fail' for r in course['independentReview']['records']))
    def test_source_change_during_sampling_is_rejected(self):
        root = self.root
        class ChangedDuringSampling(FixtureModel):
            def ask(self, stage, *args, **kwargs):
                result = super().ask(stage, *args, **kwargs)
                if stage.startswith('independent-compare:'):
                    (root/'input.txt').write_text('source changed during independent review')
                return result
        result = self.run_conversion(ChangedDuringSampling)
        self.assertEqual(result['status'], 'needs_attention')
        self.assertIn('原件在抽检期间', result['message'])
        self.assertFalse((self.root/'output/学习教材.html').exists())
    def test_tampered_input_is_blocked(self):
        (self.root/'input.txt').write_text('changed')
        self.assertEqual(self.run_conversion()['status'],'needs_attention')
    def test_cancelled_task_stops(self):
        r=Converter(self.config,FixtureModel,browser_double).run(self.root,self.manifest,lambda *a,**kw:None,lambda:True)
        self.assertEqual(r['status'],'needs_attention')
    def test_text_pages_are_not_silently_truncated(self):
        text=('一段正文\n'*1000+'\n')*3
        (self.root/'input.txt').write_text(text)
        self.manifest['files'][0]['sha256']=hashlib.sha256(text.encode()).hexdigest()
        with self.assertRaises(InputProblem):extract_sources(self.root,self.manifest,max_pages=1)
    def test_office_notes_require_pdf_instead_of_silent_omission(self):
        p=self.root/'input.docx'
        with zipfile.ZipFile(p,'w') as z:
            z.writestr('word/document.xml','<document><p><t>正文</t></p></document>')
            z.writestr('word/footnotes.xml','<notes>重要条件</notes>')
        self.manifest['files'][0].update(name=p.name,path=p.name,sha256=hashlib.sha256(p.read_bytes()).hexdigest())
        with self.assertRaisesRegex(InputProblem,'脚注'):extract_sources(self.root,self.manifest)
    def test_pdf_original_pages_render_with_locators(self):
        try:
            from pypdf import PdfWriter
            import pypdfium2
        except ImportError:self.skipTest('PDF runtime not installed')
        pdf=self.root/'input.pdf'
        writer=PdfWriter();writer.add_blank_page(width=612,height=792);writer.write(pdf)
        self.manifest['files'][0].update(name=pdf.name,path=pdf.name,sha256=hashlib.sha256(pdf.read_bytes()).hexdigest())
        data=extract_sources(self.root,self.manifest)
        self.assertEqual(data['pages'][0]['locator'],'PDF 物理页 1')
        self.assertTrue((self.root/data['pages'][0]['image']).is_file())
    def test_pptx_uses_presentation_order_not_creation_filenames(self):
        p=self.root/'reordered.pptx'
        with zipfile.ZipFile(p,'w') as z:
            z.writestr('ppt/presentation.xml','<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="2" r:id="r2"/><p:sldId id="1" r:id="r1"/></p:sldIdLst></p:presentation>')
            z.writestr('ppt/_rels/presentation.xml.rels','<Relationships><Relationship Id="r1" Target="slides/slide1.xml"/><Relationship Id="r2" Target="slides/slide2.xml"/></Relationships>')
            z.writestr('ppt/slides/slide1.xml','<slide><p><t>应当在第二页</t></p></slide>')
            z.writestr('ppt/slides/slide2.xml','<slide><p><t>应当在第一页</t></p></slide>')
        self.manifest['files'][0].update(name=p.name,path=p.name,sha256=hashlib.sha256(p.read_bytes()).hexdigest())
        data=extract_sources(self.root,self.manifest)
        self.assertIn('第一页',data['pages'][0]['text'])
        self.assertIn('第二页',data['pages'][1]['text'])


class ModelTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name)
        self.config=replace(Config(),api_key='only-test',model='test-model')
    def tearDown(self):self.tmp.cleanup()
    def opener(self, response):
        class Opener:
            def open(self,request,timeout):
                self.request=request
                return io.BytesIO(json.dumps(response).encode())
        return Opener()
    def test_completed_result_cached_and_store_disabled(self):
        opener=self.opener({'status':'completed','output':[{'type':'message','content':[{'type':'output_text','text':'{"ok":true}'}]}]})
        with patch('urllib.request.build_opener',return_value=opener) as mocked:
            client=ResponsesModel(self.config,self.root)
            self.assertTrue(client.ask('test','rules',{})['ok'])
            self.assertTrue(client.ask('test','rules',{})['ok'])
            self.assertEqual(mocked.call_count,1)
            self.assertFalse(json.loads(opener.request.data)['store'])
            self.assertEqual(opener.request.full_url,'https://api.openai.com/v1/responses')
    def test_truncated_response_is_not_used(self):
        with patch('urllib.request.build_opener',return_value=self.opener({'status':'incomplete'})):
            with self.assertRaisesRegex(ModelProblem,'完整'):ResponsesModel(self.config,self.root).ask('a','rules',{})
    def test_refusal_is_not_empty_success(self):
        response={'status':'completed','output':[{'type':'message','content':[{'type':'refusal','refusal':'no'}]}]}
        with patch('urllib.request.build_opener',return_value=self.opener(response)):
            with self.assertRaises(ModelProblem):ResponsesModel(self.config,self.root).ask('a','rules',{})
    def test_budget_persists_across_resume(self):
        (self.root/'model-usage.json').write_text('{"calls":1200,"usage":[]}')
        with self.assertRaisesRegex(ModelProblem,'限额'):ResponsesModel(self.config,self.root).ask('a','rules',{})
    def test_redirect_never_carries_secret_to_second_host(self):
        with self.assertRaises(ModelProblem):
            NoRedirect().redirect_request(urllib.request.Request('https://api.openai.com/v1/responses'),None,302,'',{},'https://elsewhere.invalid')


if __name__=='__main__':unittest.main()
