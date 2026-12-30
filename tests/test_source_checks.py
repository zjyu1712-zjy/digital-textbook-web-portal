"""Real orchestration with synthetic responses, including fail-closed mutations."""
import copy
import hashlib
import json
import tempfile
import unittest
from pathlib import Path

from portal.config import Config
from portal.runner import Converter, stabilize_ids, load_pipeline
from test_conversion import FixtureModel, browser_double, ROOT


class SourceGuardTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.data = (ROOT/'skill/tests/fixtures/general-source.txt').read_bytes()

    def convert(self, model=FixtureModel):
        (self.root/'input.txt').write_bytes(self.data)
        manifest = dict(id='test', title='测试', mode='auto', scope='', files=[
            dict(id='s1', name='input.txt', path='input.txt', role='textbook', primary=True,
                 sha256=hashlib.sha256(self.data).hexdigest())])
        return Converter(Config(api_key='test',model='explicit-double'),model,browser_double).run(
            self.root, manifest, lambda *a,**kw:None,lambda:False)

    def test_v9_incomplete_or_unrelated_review_is_not_delivered(self):
        for error in ('wrong_quote', 'uncovered', 'generic'):
            with self.subTest(error=error):
                class Weak(FixtureModel):
                    def ask(self, stage, *args):
                        r=super().ask(stage,*args)
                        if stage.startswith('independent-compare:'):
                            row=r['record']
                            if error=='wrong_quote':
                                row['comparisons']=[dict(point=0,targetId='not-this-target',quote='虚构的一句')]
                            elif error=='uncovered':
                                row['comparisons']=[]
                            else:
                                row['evidence']='已核对'
                        return r
                result=self.convert(Weak)
                self.assertEqual(result['status'],'needs_attention',result)
                self.assertFalse((self.root/'output/学习教材.html').exists())

    def test_v11_conflicting_comparison_blocks_public_output(self):
        class Unresolved(FixtureModel):
            def ask(self,stage,*args):
                response=super().ask(stage,*args)
                if stage.startswith('independent-compare:'):
                    response['record']['evidence']+='本次记录仍有冲突。'
                return response
        job=self.convert(Unresolved)
        self.assertEqual(job['status'],'needs_attention',job)
        self.assertIn('待核事项',job['message'])
        self.assertFalse((self.root/'output/学习教材.html').exists())

    def test_v11_repeated_conditions_and_scaled_readings(self):
        from portal.source_checks import scan_sources, review_exclusions, requirements
        pipeline=load_pipeline(ROOT/'skill')
        for condition in ('保持其他条件不变。','必要条件：样本独立。','抽样采用不放回方式。'):
            texts=[condition,condition,'习题1 样本数据如下。','3.14 万人、4.50 万人、5.00 万人','（1）计算均值。（2）解释均值。']
            raw='\f'.join(texts).encode()
            (self.root/'input.txt').write_bytes(raw)
            src=dict(id='s',path='input.txt',title='实验',role='textbook',sha256=hashlib.sha256(raw).hexdigest())
            pages=[dict(id=str(i),sourceId='s',locator=str(i),text=line,image=None) for i,line in enumerate(texts)]
            scan,=scan_sources(pipeline,self.root,dict(learningTask='textbook',files=[src]),[src],pages)
            self.assertEqual(scan['scanVersion'],12)
            q,=scan['candidates']
            self.assertEqual((q['page'],q['lastPage'],len(requirements(q))),(3,5,2))
            p=scan['paragraphs'][0]
            self.assertIn('teaching-claim',p['risks'])
            p.update(classification='header',excludedReason='跨页重复出现')
            with self.assertRaisesRegex(ValueError,'含教学条件'):
                review_exclusions(pipeline,[scan],pages,'全部',FixtureModel(None,self.root,lambda:False),self.root)

    def test_v10_private_comparisons_must_link_source_and_visible_text(self):
        for patch in ({'quote':'样本'}, {'path':['target','title']},
                      {'sourceKey':'不存在的要点'}, {'quoteKey':'虚构字段'}, {'why':'核对无误'}):
            with self.subTest(patch=patch):
                class Detached(FixtureModel):
                    def ask(self,stage,*args):
                        result=super().ask(stage,*args)
                        if stage.startswith('independent-compare:'):
                            result['record']['comparisons'][0].update(patch)
                        return result
                job=self.convert(Detached)
                self.assertEqual(job['status'],'needs_attention',job)
                self.assertIn('comparisons',job['message'])
                self.assertFalse((self.root/'output/学习教材.html').exists())

    def test_v10_origin_does_not_replace_observations(self):
        class SourceOnly(FixtureModel):
            def ask(self,stage,*args):
                result=super().ask(stage,*args)
                if stage.startswith('independent-source:'):
                    result['observation'].update(expectedPoints=['原资料未提供答案'],pointKinds=['origin'])
                return result
        job=self.convert(SourceOnly)
        self.assertEqual(job['status'],'needs_attention',job)
        self.assertIn('来源声明',job['message'])
        self.assertFalse((self.root/'output/学习教材.html').exists())

    def test_v10_lab_conditions_do_not_become_headers(self):
        from portal.source_checks import scan_sources,review_exclusions
        pipeline=load_pipeline(ROOT/'skill')
        for line in ('计时前须将秒表归零。','统计口径一致才可以比较。','样本量不小于30。'):
            with self.subTest(line=line):
                raw=(line+'\f'+line).encode()
                (self.root/'input.txt').write_bytes(raw)
                src=dict(id='s',path='input.txt',title='实验',role='textbook',sha256=hashlib.sha256(raw).hexdigest())
                pages=[dict(id=str(i),sourceId='s',locator=str(i),text=line,image=None) for i in [1,2]]
                scan,=scan_sources(pipeline,self.root,dict(learningTask='textbook',files=[src]),[src],pages)
                self.assertEqual(scan['scanVersion'],12)
                p=scan['paragraphs'][0]
                self.assertIn('teaching-claim',p['risks'])
                p.update(classification='header',excludedReason='跨页重复出现')
                model=FixtureModel(None,self.root,lambda:False)
                with self.assertRaisesRegex(ValueError,'含教学条件'):
                    review_exclusions(pipeline,[scan],pages,'全部',model,self.root)
                self.assertFalse(model.calls)

    def test_v9_review_is_scoped_and_private(self):
        job=self.convert()
        self.assertEqual(job['status'],'ready',job)
        course=json.loads((self.root/'course.json').read_text())
        records=course['independentReview']['records']
        self.assertTrue(all(x['comparisons'] for x in records))
        html=(self.root/job['artifact']).read_text()
        for name in ('independentReview','comparisons','sourceRead','scopeReview'):
            self.assertNotIn('"'+name+'"',html)

    def test_same_question_missing_from_inventory_and_content(self):
        self.data += '\n练习2 （1）核对编号。（2）写出依据。'.encode()
        result = self.convert()
        self.assertEqual(result['status'], 'needs_attention')
        self.assertIn('练习2', result['message'])
        self.assertFalse((self.root/'output/学习教材.html').exists())

    def test_source_has_one_more_part(self):
        self.data = self.data.replace('练习未提供答案。'.encode(), '（3）如何查证？'.encode())
        result = self.convert()
        self.assertEqual(result['status'], 'needs_attention')
        self.assertIn('小问', result['message'])

    def test_failing_part_map_or_partial_review_stops_download(self):
        for mode in ('index','missing','evidence','origin','scope'):
            with self.subTest(mode=mode):
                class Broken(FixtureModel):
                    def ask(self, stage, *args):
                        r = super().ask(stage,*args)
                        if stage.startswith('unit:'):
                            rows = r['partSolutions']['u01_q1']
                            if mode=='index': rows['a']['blocks']=[999]
                            if mode=='missing': del rows['b']
                            if mode=='origin': rows['a']['provenance']='teacher'
                            if mode=='scope': r['questions'][1]['partSolutions']={}
                        if mode=='evidence' and stage.startswith('review:'):
                            del r['partReviews']['u01_q1']['b']
                        return r
                result=self.convert(Broken)
                self.assertEqual(result['status'],'needs_attention',result)
                self.assertFalse((self.root/'output/学习教材.html').exists())

    def test_answer_map_is_outside_old_snapshot_and_bound_to_stable_id(self):
        result=self.convert()
        self.assertEqual(result['status'],'ready',result)
        inv=json.loads((self.root/'source-inventory.json').read_text())
        course=json.loads((self.root/'course.json').read_text())
        self.assertEqual(len(inv['pageEvidence'][0]['candidates']),2)
        pipeline=load_pipeline(ROOT/'skill')
        self.assertEqual(pipeline.report_integrity(course,inv)['verifiedParts'],3)
        self.assertNotIn('"pageEvidence"',(self.root/result['artifact']).read_text())
        for q in course['questions']:
            self.assertNotIn('partSolutions',q)
            self.assertEqual(set(course['partSolutions'][q['id']]),{p['id'] for p in q['parts']})
        for row in inv['pageEvidence'][0]['candidates']:
            self.assertIn(row['questionId'], course['partSolutions'])
        course['partSolutions'][course['questions'][1]['id']].pop('b')
        self.assertNotEqual(pipeline.audit_reviews(course,inv)['status'],'pass')

    def test_every_sentence_bound_and_private(self):
        job = self.convert()
        self.assertEqual(job['status'], 'ready', job)
        inv = json.loads((self.root/'source-inventory.json').read_text())
        book = json.loads((self.root/'course.json').read_text())
        pipeline = load_pipeline(ROOT/'skill')
        audit = pipeline.report_integrity(book, inv)
        self.assertEqual((audit['profile'], audit['sentences'], audit['locatedSentences']), ('3.7', 12, 12))
        self.assertGreater(audit['reviewedParaphrases'], 0)
        html = (self.root/job['artifact']).read_text()
        for private in ('passageRequests','passageReviews','paragraphBindings','gradeProofs','pageEvidence'):
            self.assertNotIn('"' + private + '"', html)
        p = next(x for x in inv['pageEvidence'][0]['paragraphs'] if x['line']==5)
        self.assertEqual(len(p['passages']), 5)
        p['passages'].pop()
        self.assertEqual(pipeline.report_integrity(book, inv)['status'], 'fail')

    def test_unread_or_forged_paraphrases_never_pass(self):
        for mode in ('missing','duplicate','forged','stale-quote','changed-number','author'):
            class Broken(FixtureModel):
                def ask(self,stage,instructions,data,images=()):
                    result=super().ask(stage,instructions,data,images)
                    if stage.startswith('unit:') and mode=='author':
                        result['passageReviews']=[]
                    if stage.startswith('review:') and mode!='author':
                        rows=result['passageReviews']
                        if mode=='missing': rows.pop()
                        if mode=='duplicate': rows.append(rows[0])
                        if mode=='forged': rows[0]['audited']='forged'
                        if mode=='stale-quote': rows[0]['refs'][0]['quote']='未在正文出现的范围'
                        if mode=='changed-number': rows[0].pop('differences',None)
                    return result
            with self.subTest(mode=mode):
                result=self.convert(Broken)
                self.assertEqual(result['status'],'needs_attention',result)
                self.assertNotIn('artifact',result)

    def test_private_evidence_nested_in_answer_is_blocked(self):
        class Embedded(FixtureModel):
            def ask(self,stage,*args):
                result=super().ask(stage,*args)
                if stage.startswith('unit:'):
                    result['questions'][0]['answer']['blocks'][0]['gradeProofs']={'wrong':'private'}
                return result
        result=self.convert(Embedded)
        self.assertEqual(result['status'],'needs_attention',result)
        self.assertNotIn('artifact',result)

    def test_exclusion_review_only_signs_real_approved_decisions(self):
        job=self.convert()
        self.assertEqual(job['status'],'ready',job)
        inv=json.loads((self.root/'source-inventory.json').read_text())
        course=json.loads((self.root/'course.json').read_text())
        pipeline=load_pipeline(ROOT/'skill')
        report=pipeline.report_integrity(course,inv)
        self.assertGreater(report['highRiskExclusions'],0)
        self.assertEqual(report['highRiskExclusions'],report['reviewedExclusions'])
        html=(self.root/job['artifact']).read_text()
        self.assertNotIn('"exclusionReview"',html)
        self.assertNotIn('"exclusionDigest"',html)
        row=next(r for r in inv['pageEvidence'][0]['paragraphs'] if 'exclusionDigest' in r)
        row['classification']='layout'
        self.assertIn('高风险排除',str(pipeline.report_integrity(course,inv)['errors']))

    def test_v9_scope_evidence_for_repeated_teaching_conditions(self):
        from portal.source_checks import review_exclusions
        pipeline=load_pipeline(ROOT/'skill')
        raw='本方法仅当总体方差已知时适用。'
        page=dict(id='p',sourceId='s1',locator='第二章扉页',text=raw,image=None)
        scan=pipeline.source_integrity.scan_pages('s1',(raw+'\f'+raw).encode(),version=9)
        p=scan['paragraphs'][0]
        self.assertIn('teaching-claim',p['risks'])
        p.update(classification='header',excludedReason='行首跨页重复出现。')
        model=FixtureModel(None,self.root,lambda:False)
        with self.assertRaisesRegex(ValueError,'含教学条件'):
            review_exclusions(pipeline,[scan],[page],'仅第一章',model,self.root)
        self.assertFalse(model.calls)
        p.update(classification='out-of-scope',excludedReason='本次仅第一章，后附第二章不在约定内。')
        with self.assertRaisesRegex(ValueError,'scopeReview'):
            review_exclusions(pipeline,[scan],[page],'仅第一章',model,self.root)
        class Scoped(FixtureModel):
            def ask(self,stage,instructions,data,images=()):
                assert data['exclusions'][0]['requiresScopeReview']
                result=super().ask(stage,instructions,data,images)
                result['reviews'][0]['scopeReview']='用户指定第一章，第二章扉页第一行的方差前提属于后续抽样方法。'
                return result
        review_exclusions(pipeline,[scan],[page],'仅第一章',Scoped(None,self.root,lambda:False),self.root)
        stamp=p['exclusionDigest']
        self.assertEqual(stamp,pipeline.source_integrity.exclusion_fingerprint(scan,p))
        p['scopeReview']='改写范围依据后，不能继续沿用原来的校验结果。'
        self.assertNotEqual(stamp,pipeline.source_integrity.exclusion_fingerprint(scan,p))

    def test_nonrepeating_header_must_have_a_separate_page_observation(self):
        for mode in ('missing','same','uncertain','misplaced','observed'):
            class Header(FixtureModel):
                def ask(self,stage,instructions,data,images=()):
                    result=super().ask(stage,instructions,data,images)
                    if stage.startswith('inventory:'):
                        result['excludedParagraphs'][1 if mode=='misplaced' else 0]['classification']='header'
                    if stage.startswith('exclusion-review:') and mode!='misplaced':
                        request=next(e for e in data['exclusions'] if e['line']==1)
                        assert request['requiresEdgeReview'] is True
                        row=next(r for r in result['reviews'] if r['id']==request['id'])
                        if mode=='same':row['edgeReview']=row['review']
                        if mode=='uncertain':row['edgeReview']='目前还不确定此行是否在版心之外。'
                        if mode=='observed':row['edgeReview']='自编样本来源说明独占第一行，第二行才出现教材题名和页码。'
                    return result
            with self.subTest(mode=mode):
                job=self.convert(Header)
                if mode!='observed':
                    self.assertEqual(job['status'],'needs_attention',job)
                    self.assertNotIn('artifact',job)
                else:
                    self.assertEqual(job['status'],'ready',job)
                    row=json.loads((self.root/'source-inventory.json').read_text())['pageEvidence'][0]['paragraphs'][0]
                    self.assertIn('独占第一行',row['edgeReview'])
                    self.assertNotIn('edgeReview',(self.root/job['artifact']).read_text())

    def test_exclusion_review_rejects_missing_duplicate_uncertain_or_borrowed_explanations(self):
        for mode in ('missing','duplicate','copied','uncertain','forged','repeated'):
            class Invalid(FixtureModel):
                def ask(self,stage,instructions,data,images=()):
                    result=super().ask(stage,instructions,data,images)
                    if stage.startswith('exclusion-review:'):
                        rows=result['reviews']
                        if mode=='missing':rows.pop()
                        if mode=='duplicate':rows[1]['id']=rows[0]['id']
                        if mode=='copied':rows[0]['review']=data['exclusions'][0]['reason']
                        if mode=='uncertain':result['issues']=['页码和课本正文混淆，无法判断。']
                        if mode=='forged':rows[0]['exclusionDigest']='false'
                        if mode=='repeated':rows[1]['review']=rows[0]['review']
                    return result
            with self.subTest(mode=mode):
                job=self.convert(Invalid)
                self.assertEqual(job['status'],'needs_attention',job)
                self.assertIn('高风险排除',job['message'])
                self.assertNotIn('artifact',job)

    def test_guidance_review_and_numeric_locations(self):
        def emit(mode):
            class Guide(FixtureModel):
                def ask(self,stage,*args):
                    r=super().ask(stage,*args)
                    if stage.startswith('unit:'):
                        section = r['sections'][0]
                        section['blocks'].append(dict(type='table',columns=['读数'],rows=[[1],[3],[2 if mode!='wrong' else 4]]))
                        r['deepReading']={section['id']:dict(title='为什么需要记录日期？',origin='ai',
                            sourceRefs=section['sourceRefs'],layers=[dict(kind='reason',text='区分采集批次。')])}
                        ref=dict(targetId=section['id'],area='blocks',blockPath=[1])
                        r['disciplineChecks']=[dict(id='u01_mean',kind='statistic',operation='mean',indices=[0,1],column=0,
                                          target=ref,expected=dict(ref,row=2,column=0))]
                        if mode=='self':r['deepReading'][section['id']]['review']={}
                    if stage.startswith('review:'):
                        r['deepReviews']={} if mode=='unreviewed' else {'u01_k1':'核对采集日期和批次条件。'}
                    return r
            return Guide
        for mode in ('unreviewed','self','wrong'):
            self.assertEqual(self.convert(emit(mode))['status'],'needs_attention')
        result=self.convert(emit('valid'))
        self.assertEqual(result['status'],'ready',result)
        book=json.loads((self.root/'course.json').read_text())
        sid=book['chapters'][0]['sections'][0]['id']
        self.assertIn('fingerprint',book['deepReading'][sid]['review'])
        for key in ('target','expected'):
            self.assertEqual(book['disciplineChecks'][0][key]['targetId'],sid)

    def test_links_and_answer_ids_follow_public_identifiers(self):
        demo=json.loads((ROOT/'skill/examples/demo-course.json').read_text())
        orig=copy.deepcopy(demo['deepReading'])
        points=demo.pop('studyPoints')
        for chapter in demo['chapters']:
            for section in chapter['sections']:
                if section['id'] in points:
                    section['knowledgePoints']=points[section['id']]
        keys=stabilize_ids(demo)
        for sid,guide in orig.items():
            current=demo['deepReading'][keys[sid]]
            for old,new in zip(guide.get('whySteps',[]),current.get('whySteps',[])):
                if 'match' in old:
                    self.assertEqual(new['match']['questionId'],keys[old['match']['questionId']])
            case=guide.get('changeCase',{})
            if 'practiceId' in case:
                self.assertEqual(current['changeCase']['practiceId'],keys[case['practiceId']])
            for old,new in zip(guide.get('links',[]),current.get('links',[])):
                self.assertEqual(new['sectionId'],keys[old['sectionId']])

    def test_original_page_and_scan_boundaries(self):
        from portal.source_checks import scan_sources
        pipeline=load_pipeline(ROOT/'skill')
        (self.root/'source.pdf').write_bytes(b'synthetic-page-payload')
        source=dict(id='s1',role='textbook',title='模拟扫描页',path='source.pdf',
                    sha256=hashlib.sha256(b'synthetic-page-payload').hexdigest())
        pages=[dict(sourceId='s1',text=body) for body in ('页内换页\f练习1 （1）解释。','（2）复算。','')]
        scan,=scan_sources(pipeline,self.root,dict(files=[source],learningTask='textbook'),[source],pages)
        self.assertEqual(len(scan['pages']),3)
        self.assertEqual(scan['pages'][-1]['state'],'pending')
        self.assertEqual(scan['candidates'][0]['lastPage'],2)
        self.assertEqual(scan['candidates'][0]['parts'],[1,2])
        self.assertNotIn('页内换页',str(scan))

    def test_continuation_requires_same_processing_unit_and_parent(self):
        from portal.source_checks import attach_pages, bind_candidates
        pages=[dict(id='p'+str(i),sourceId='src',locator='页'+str(i),image=None,text='test') for i in range(2)]
        audits=[dict(pageId=p['id'],visualCount=0,items=[dict(kind='exercise',label='练习1',id=str(i),
                paragraphRefs=[dict(line=1,column=1)],
                expectedParts=['a','b'],continuesFromPrevious=bool(i),continuesOnNext=not i)])
                for i,p in enumerate(pages)]
        plan=dict(taskContract=dict(sourceUses=[dict(sourceId='src',usage='primary')]),
                  chapters=[dict(units=[dict(id='u',itemIds=['0','1'])])])
        scan=load_pipeline(ROOT/'skill').source_integrity.scan_pages('src','练习1 （1）说明。\f（2）复算。'.encode(),version=8)
        valid=copy.deepcopy(scan)
        audits[1]['boundaryReviews']=[dict(id=1,review='续页第一个小问标号为二，承接练习一中的第一问。')]
        audits[0]['items'][0]['checkedReason']='第一页说明与第二页复算均属于同一道练习题。'
        attach_pages([valid],pages,copy.deepcopy(audits),plan)
        self.assertIn('0',valid['pages'][1]['itemIds'])
        course=dict(questions=[dict(id='q1'),dict(id='q2')],
                    coverage=[dict(sourceItemId='0',targets=['q1']),dict(sourceItemId='1',targets=['q2'])])
        with self.assertRaisesRegex(ValueError,'拆成'):
            bind_candidates([valid],course)
        course['coverage'][1]['targets']=['q1']
        bind_candidates([valid],course)
        self.assertEqual(valid['candidates'][0]['questionId'],'q1')
        plan['chapters'][0]['units']=[dict(id='x',itemIds=['0']),dict(id='y',itemIds=['1'])]
        with self.assertRaisesRegex(ValueError,'跨页'):
            attach_pages([scan],pages,audits,plan)

    def test_scan_warnings_are_not_silently_dismissed(self):
        self.data += '\n练习3 核查异常。'.encode()
        class FalsePositive(FixtureModel):
            def ask(self,stage,*args):
                result=super().ask(stage,*args)
                if stage.startswith('inventory:'):
                    result['nonQuestionLines']=[dict(line=args[1]['questionCandidates'][-1]['line'],reason='忽略')]
                return result
        result=self.convert(FalsePositive)
        self.assertEqual(result['status'],'needs_attention')
        self.assertIn('练习3',result['message'])

    def test_29_binds_observations_and_every_conclusion(self):
        self.data += '\n定义：采集日期用来区分批次。\n注：同日不等于同批。'.encode()
        class Bind(FixtureModel):
            def ask(self,stage,instructions,data,images=()):
                result=super().ask(stage,instructions,data,images)
                if stage.startswith('inventory:'):
                    fragments=data['fragmentCandidates']
                    assert [f['kind'] for f in fragments]==['定义','注']
                    result['items'][0]['fragmentLines']=[f['line'] for f in fragments]
                    result['items'][0]['paragraphRefs'].extend(dict(line=f['line'],column=1) for f in fragments)
                if stage.startswith('unit:'):
                    assert 'conclusion' in instructions and 'pointLocations' in instructions
                    for line,text in enumerate(('定义：采集日期用来区分批次。','注：同日不等于同批。'),12):
                        row=next(r for r in result['paragraphBindings'] if r['line']==line)
                        blocks=result['sections'][0]['blocks']
                        row['blocks']=[len(blocks)]
                        blocks.append(dict(type='paragraph',text=text))
                return result
        result=self.convert(Bind)
        self.assertEqual(result['status'],'ready',result)
        book=json.loads((self.root/'course.json').read_text())
        self.assertEqual(book['sourceIntegrity'],dict(required=True,profile='3.7'))
        inv=json.loads((self.root/'source-inventory.json').read_text())
        ev=inv['pageEvidence'][0]
        self.assertEqual(ev['scanVersion'], 12)
        self.assertEqual([r['sourceItemId'] for r in ev['fragments']],[inv['items'][0]['id']]*2)
        self.assertEqual(len([item['conclusion'] for rows in book['partSolutions'].values() for item in rows.values()]),3)
        pipeline=load_pipeline(ROOT/'skill')
        report=pipeline.report_integrity(book,inv)
        self.assertEqual(report['mappedParagraphs'],6)
        self.assertEqual(report['excludedParagraphs'],6)
        self.assertGreater(report['requirements'],3)
        self.assertNotIn('paragraphBindings',book)
        self.assertNotIn('paragraphRefs',(self.root/result['artifact']).read_text())
        for p in ev['paragraphs']:
            if 'sourceItemId' in p:
                self.assertEqual(len(p['binding']),64)
                self.assertNotIn('u01_',p['targetId'])
        for q in book['questions']:
            for part in q['parts']:
                row=book['partSolutions'][q['id']][part['id']]
                self.assertTrue(row['reviewNote'])
                self.assertEqual(row['reviewedDigest'],pipeline.source_integrity.part_fingerprint(q,part,row))
        row['reviewNote']+='改动'
        self.assertEqual(pipeline.report_integrity(book,inv)['status'],'fail')
        row['reviewNote']=row['reviewNote'][:-2]
        book['chapters'][0]['sections'][0]['blocks'][0]['text']+='改动'
        self.assertEqual(pipeline.report_integrity(book,inv)['status'],'fail')

    def test_invalid_paragraph_and_answer_evidence_stops_before_review(self):
        for mode in ('missing','duplicate','moved','index','exclude','reason','forged','digest'):
            class Broken(FixtureModel):
                def ask(self,stage,instructions,data,images=()):
                    assert not stage.startswith('review:')
                    r=super().ask(stage,instructions,data,images)
                    if stage.startswith('inventory:'):
                        assert all('sha256' not in p for p in data['paragraphCandidates'])
                        if mode=='exclude':r['excludedParagraphs'][0]['classification']='lesson'
                    if stage.startswith('unit:'):
                        rows=r['paragraphBindings']
                        if mode=='missing':rows.pop()
                        if mode=='duplicate':rows.append(rows[0])
                        if mode=='moved':rows[0]['column']=99
                        if mode=='index':rows[0]['blocks']=[False]
                        answer=r['partSolutions']['u01_q1']['b']
                        if mode=='reason':del answer['requirements']['reason']
                        if mode=='forged':answer['reviewNote']='作者自审'
                        if mode=='digest':answer['reviewedDigest']='伪造'
                    return r
            with self.subTest(mode=mode):
                result=self.convert(Broken)
                self.assertEqual(result['status'],'needs_attention',result)
                self.assertFalse((self.root/'output/学习教材.html').exists())

    def test_same_line_question_heads_preserve_distinct_columns(self):
        from portal.source_checks import attach_pages
        text='例1：选取标本。练习1：说明理由。'
        scan=load_pipeline(ROOT/'skill').source_integrity.scan_pages('src',text.encode(),version=8)
        self.assertEqual(len(scan['candidates']),2)
        pages=[dict(id='p',sourceId='src',locator='一页',image=None,text=text)]
        items=[dict(id=str(n),kind='exercise',label=c['label'],expectedParts=['a'],
                    candidateLine=1,candidateColumn=c['column'],paragraphRefs=[dict(line=1,column=c['column'])])
               for n,c in enumerate(scan['candidates'])]
        plan=dict(taskContract=dict(sourceUses=[dict(sourceId='src',usage='primary')]),
                  chapters=[dict(units=[dict(id='u',itemIds=['0','1'])])])
        attach_pages([scan],pages,[dict(pageId='p',visualCount=0,items=items)],plan)
        self.assertEqual([p['sourceItemId'] for p in scan['paragraphs']],['0','1'])

    def test_coach_and_mixed_grading_bound_to_reviewed_question(self):
        class Guided(FixtureModel):
            def ask(self,stage,instructions,data,images=()):
                r=super().ask(stage,instructions,data,images)
                if stage.startswith('unit:'):
                    section=r['sections'][0]
                    q=r['questions'][1]
                    q['parts'][0]['fields']=[dict(id='fields',kind='choice',label='三个字段',
                        options=[dict(value='a',label='样本代号、采集日期、观察者'),dict(value='b',label='只有代号')])]
                    row=r['partSolutions'][q['id']]['a']
                    row['conclusion']['quote']='样本代号、采集日期、观察者'
                    row['requirements']['result']=dict(row['conclusion'])
                    r['gradeProofs']={q['id']:{'fields':dict(quote='样本代号、采集日期、观察者',wrong='b')}}
                    q['grading']=dict(kind='mixed',rationale='第一问使用固定选项，第二问须说明理由。',parts=[
                        dict(partId='a',kind='choice',provenance='ai',rules=[dict(fieldId='fields',expected='a')]),
                        dict(partId='b',kind='self',provenance='ai')])
                    r['deepReading']={section['id']:dict(title='采集日期',origin='ai',sourceRefs=section['sourceRefs'],
                        layers=[dict(kind='reason',text='区分采集批次。')],
                        coach=dict(prompt='日期缺失时怎么办？',boundary='相邻样本可能采自不同日期。',practiceId=q['id'],
                                   steps=['标明缺失。','查原始笔记。'],choices=[
                                       dict(label='核对原件',why='有记录可查。',fits=True),
                                       dict(label='套用相邻日期',why='无依据。',fits=False)]))}
                if stage.startswith('review:'):
                    r['deepReviews']={'u01_k1':'核查日期缺失时的处理和关联题。'}
                return r
        result=self.convert(Guided)
        self.assertEqual(result['status'],'ready',result)
        book=json.loads((self.root/'course.json').read_text())
        guide=next(iter(book['deepReading'].values()))
        q=book['questions'][1]
        self.assertEqual(q['grading']['kind'],'mixed')
        self.assertEqual(book['gradeProofs'][q['id']]['fields']['wrong'],'b')
        html=(self.root/result['artifact']).read_text()
        self.assertNotIn('"gradeProofs"',html)
        self.assertIn('"simulatedInputs":2',html)
        self.assertEqual(guide['coach']['practiceId'],q['id'])
        pipeline=load_pipeline(ROOT/'skill')
        self.assertEqual(pipeline.deep_reading.validate(book),[])
        q['answer']['version']='changed'
        self.assertTrue(pipeline.deep_reading.validate(book))

    def test_missing_fragment_rejected_before_authoring(self):
        self.data += '\n证明：样本推理。\n图1：两个标记的关系。'.encode()
        class NoAuthor(FixtureModel):
            def ask(self,stage,*args):
                assert not stage.startswith('unit:')
                return super().ask(stage,*args)
        result=self.convert(NoAuthor)
        self.assertEqual(result['status'],'needs_attention')
        self.assertIn('证明',result['message'])

    def test_two_figures_need_two_actual_blocks(self):
        self.data += '\n图1：方向。\n图2：大小。'.encode()
        class OneFigure(FixtureModel):
            def ask(self,stage,instructions,data,images=()):
                result=super().ask(stage,instructions,data,images)
                if stage.startswith('inventory:'):
                    result.update(visualCount=2,reason='逐行核对图一的方向与图二的大小，共两图。')
                    result['items'][0]['visualSources']=[
                        dict(kind='图',line=12+i,column=1,locator='第%d行图形'%(12+i),
                             source=dict(type='diagram',labels=[label],directions=[direction],
                                         points=[[[20,50],[180,50]] if i else [[20,30],[180,150]]],
                                         labelPositions=[[30,50] if i else [20,30]],labelLines=[0]))
                        for i,(label,direction) in enumerate([('A','down'),('B','horizontal')])]
                    result['items'][0]['fragmentLines']=[f['line'] for f in data['fragmentCandidates']]
                    result['items'][0]['paragraphRefs'].extend(dict(line=f['line'],column=1) for f in data['fragmentCandidates'])
                if stage.startswith('unit:'):
                    for line,text in enumerate(('图1：方向。','图2：大小。'),12):
                        row=next(r for r in result['paragraphBindings'] if r['line']==line)
                        row['blocks']=[line-11]
                    result['sections'][0]['blocks'].append(dict(type='diagram',caption='图1：方向。',alt='方向。',
                        lines=[dict(points=[[20,30],[180,150]])],labels=[dict(x=20,y=30,text='A')]))
                return result
        result=self.convert(OneFigure)
        self.assertEqual(result['status'],'needs_attention')
        self.assertIn('图表数量',result['message'])
        class Repair(OneFigure):
            def ask(self,stage,instructions,data,images=()):
                result=super().ask(stage,instructions,data,images)
                if stage.startswith('unit:') and data['repairErrors']:
                    assert '图表数量' in str(data['repairErrors'])
                    result['sections'][0]['blocks'].append(dict(type='diagram',caption='图2：大小。',alt='大小。',
                        lines=[dict(points=[[20,50],[180,50]])],labels=[dict(x=30,y=50,text='B')]))
                if stage.startswith('review:'):
                    assert len(data['context']['pageFragments'])==2
                    result['visualReviews']={f['visualId']:dict(targetId=data['candidate']['sections'][0]['id'],
                        path=[i+1],evidence='逐图对照了各自的原页标签与线段方向，位置相符。')
                        for i,f in enumerate(data['context']['pageFragments'])}
                    assert len([b for b in data['candidate']['sections'][0]['blocks'] if b['type']=='diagram'])==2
                return result
        result=self.convert(Repair)
        self.assertEqual(result['status'],'ready',result)

    def test_duplicate_or_wrong_page_fragment_bindings_rejected(self):
        from portal.source_checks import attach_pages
        pages=[dict(id='p'+str(i),sourceId='s',locator='页'+str(i),image=None,text='test') for i in range(2)]
        audits=[dict(pageId=p['id'],visualCount=0,pageKind='teaching',items=[dict(kind='lesson',label='字段',id=str(i))])
                for i,p in enumerate(pages)]
        plan=dict(taskContract=dict(sourceUses=[dict(sourceId='s',usage='primary')]),
                  chapters=[dict(units=[dict(id='u',itemIds=['0','1'])])])
        scan=load_pipeline(ROOT/'skill').source_integrity.scan_pages('s','正文\f定义：缺项'.encode(),version=8)
        for misplaced in [True,False]:
            edited=copy.deepcopy(audits)
            edited[0 if misplaced else 1]['items'][0]['fragmentLines']=[1] if misplaced else [1,1]
            with self.assertRaisesRegex(ValueError,'原页|片段'):
                attach_pages([copy.deepcopy(scan)],pages,edited,plan)

    def test_unnumbered_page_chain_cannot_change_label_or_part(self):
        from portal.source_checks import attach_pages
        pages=[dict(id='p'+str(i),sourceId='s',locator='页'+str(i),image=None,text='test') for i in range(3)]
        audits=[dict(pageId=p['id'],visualCount=0,items=[dict(kind='exercise',label='讨论',id=str(i),
                expectedParts=['a','b'],continuesFromPrevious=i>0,continuesOnNext=i<2)])
                for i,p in enumerate(pages)]
        plan=dict(taskContract=dict(sourceUses=[dict(sourceId='s',usage='primary')]),
                  chapters=[dict(units=[dict(id='u',itemIds=['0','1','2'])])])
        scan=load_pipeline(ROOT/'skill').source_integrity.scan_pages('s','讨论：问题一。\f条件。\f问题二。'.encode(),version=8)
        for changes in [dict(label='另一个问题'),dict(expectedParts=['a'])]:
            edited=copy.deepcopy(audits)
            edited[1]['items'][0].update(changes)
            with self.assertRaisesRegex(ValueError,'跨页'):
                attach_pages([copy.deepcopy(scan)],pages,edited,plan)

    def test_missing_wrong_or_reused_conclusion_stops_output(self):
        for mode in ('wrong','reuse','missing'):
            class Broken(FixtureModel):
                def ask(self,stage,*args):
                    result=super().ask(stage,*args)
                    if stage.startswith('unit:'):
                        rows=result['partSolutions']['u01_q1']
                        if mode=='wrong': rows['a']['conclusion'],rows['b']['conclusion']=rows['b']['conclusion'],rows['a']['conclusion']
                        if mode=='reuse': rows['b']['conclusion']=rows['a']['conclusion']
                        if mode=='missing': del rows['b']['conclusion']
                    return result
            with self.subTest(mode=mode):
                result=self.convert(Broken)
                self.assertEqual(result['status'],'needs_attention')
                self.assertIn('结论',result['message'])
                self.assertFalse((self.root/'output/学习教材.html').exists())

    def test_location_remap_review_and_repair_boundary(self):
        def model(mode):
            class Located(FixtureModel):
                def ask(self,stage,instructions,data,images=()):
                    result=super().ask(stage,instructions,data,images)
                    if stage.startswith('unit:'):
                        section=result['sections'][0]
                        section['blocks'][0]['anchorId']='field'
                        key='u01_label'
                        section['knowledgePoints']=[dict(id=key,title='代号冲突',questionIds=['u01_ex1'])]
                        if mode!='drop' or not data['repairErrors']:
                            result['pointLocations']={key:dict(sectionId=section['id'],aliases=['样本编号'],
                                    anchorId='field' if mode in ('ok','unreviewed') else 'missing')}
                        if mode=='nested': section['pointLocations']={}
                    if stage.startswith('review:') and mode=='unreviewed':
                        result.pop('pointReviews',None)
                    return result
            return Located
        for mode in ('invalid','drop','nested','unreviewed'):
            with self.subTest(mode=mode):
                self.assertEqual(self.convert(model(mode))['status'],'needs_attention')
        result=self.convert(model('ok'))
        self.assertEqual(result['status'],'ready',result)
        book=json.loads((self.root/'course.json').read_text())
        section=book['chapters'][0]['sections'][0]
        point=section['knowledgePoints'][0]['id']
        self.assertNotEqual(point,'u01_label')
        self.assertEqual(book['pointLocations'],{point:dict(sectionId=section['id'],aliases=['样本编号'],anchorId='field')})


class PageAlignment31Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pipeline=load_pipeline(ROOT/'skill')

    def setUp(self):
        self.texts=['习题 1：某批次生产 100 件，','其中 4 件不合格。求合格率。']
        self.plan=dict(taskContract=dict(sourceUses=[dict(sourceId='src',usage='primary')]),
                       chapters=[dict(units=[dict(id='u',itemIds=['0','1'])])])
        self.pages=[dict(id='p'+str(i),sourceId='src',locator='页'+str(i+1),image=None,text=text)
                    for i,text in enumerate(self.texts)]
        self.audits=[dict(pageId=p['id'],visualCount=0,items=[dict(kind='exercise',label='习题1',id=str(i),
                      paragraphRefs=[dict(line=1,column=1)],checkedReason='次页给出四件不合格，须与前页一百件相连。',
                      expectedParts=['a'],continuesFromPrevious=bool(i),continuesOnNext=not i)])
                     for i,p in enumerate(self.pages)]
        self.audits[1]['boundaryReviews']=[dict(id=1,review='次页补充不合格件数并要求计算合格率。')]

    def scan(self):
        return self.pipeline.source_integrity.scan_pages('src','\f'.join(self.texts).encode(),version=8)

    def test_inferred_seam_binds_to_one_question_after_stabilization(self):
        from portal import source_checks as checks
        scan=self.scan()
        prompts=checks.layout_index([scan],self.pages)
        self.assertFalse(prompts['p0']['boundaryCandidates'])
        self.assertEqual(prompts['p1']['boundaryCandidates'][0]['id'],1)
        checks.attach_pages([scan],self.pages,self.audits,self.plan)
        self.assertNotIn('boundaryReviews',self.audits[1])
        blocks=[dict(type='paragraph',text=t) for t in self.texts]
        answer=dict(type='paragraph',text='合格的有96件，合格率为96%。')
        q=dict(id='q',parts=[dict(id='a',fields=[])],sourceRefs=[dict(sourceId='src')],prompt=blocks,
               answer=dict(provenance='ai',status='ready',blocks=[answer]))
        quote=dict(block=0,quote='合格率为96%')
        solution=dict(provenance='ai',status='ready',blocks=[0],conclusion=quote,requirements=dict(result=quote),
                      reviewNote='从总数一百扣除四件不合格品，合格率百分之九十六。')
        course=dict(chapters=[],sources=[dict(id='src',sha256=scan['sha256'])],questions=[q],
                    coverage=[dict(sourceItemId=i,status='covered',targets=['q']) for i in ['0','1']],
                    partSolutions={'q':{'a':solution}},sourceIntegrity=dict(profile='3.3',required=True))
        rows=[dict(sourceItemId=str(i),line=1,column=1,targetId='unit-q',blocks=[i]) for i in (0,1)]
        unit=dict(sections=[],questions=[dict(q,id='unit-q')],paragraphBindings=rows)
        para=[dict(p,sourceId='src') for p in scan['paragraphs']]
        self.assertFalse(checks.review_passages(self.pipeline,dict(title='合格率'),unit,para,{}))
        checks.bind_candidates([scan],course)
        checks.bind_reviewed(self.pipeline,[scan],course,[dict(content=unit)],{'unit-q':'q'})
        inv=dict(items=[dict(id=i,sourceId='src',expectedParts=['a']) for i in ['0','1']],pageEvidence=[scan])
        result=self.pipeline.report_integrity(course,inv)
        self.assertEqual(result['status'],'pass',result)
        self.assertEqual(result['pageSeams'],1)
        self.assertEqual(scan['paragraphs'][1]['sourceItemId'],'0')

    def test_seam_must_have_local_decision_and_owner(self):
        from portal.source_checks import attach_pages
        for mode in ('missing','moved','duplicate','split','missing-owner'):
            audits=copy.deepcopy(self.audits)
            if mode=='missing': audits[1].pop('boundaryReviews')
            if mode=='moved': audits[0]['boundaryReviews']=audits[1].pop('boundaryReviews')
            if mode=='duplicate': audits[1]['boundaryReviews']*=2
            if mode=='split': audits[1]['boundaryReviews'][0]['separate']=True
            if mode=='missing-owner':
                audits[1]['items'][0]['paragraphRefs']=[]
                audits[1]['excludedParagraphs']=[dict(line=1,column=1,classification='header',reason='错误排除')]
            with self.subTest(mode=mode),self.assertRaisesRegex(ValueError,'跨页'):
                attach_pages([self.scan()],self.pages,audits,self.plan)

    def test_independent_paragraph_needs_explanation_explicit_continuation_cannot_split(self):
        from portal.source_checks import attach_pages
        self.texts=['习题 1：求总量。','其中另一种情形单独讨论。']
        self.audits[0]['items'][0]['continuesOnNext']=False
        self.audits[1]['items'][0].update(kind='lesson',label='独立讨论',expectedParts=[],continuesFromPrevious=False)
        self.audits[1]['boundaryReviews'][0].update(separate=True,review='次页展开另一种情形，与习题数据无关。')
        scan=self.scan()
        attach_pages([scan],self.pages,copy.deepcopy(self.audits),self.plan)
        self.assertNotIn('0',scan['pages'][1]['itemIds'])
        self.texts[1]='（续上页）其中还有一个条件。'
        with self.assertRaisesRegex(ValueError,'续页'):
            attach_pages([self.scan()],self.pages,self.audits,self.plan)

    def test_layout_review_is_private_and_required(self):
        from portal.source_checks import attach_pages
        self.texts[0]='习题 1：某批次生产 1O0 件，'
        with self.assertRaisesRegex(ValueError,'版面'):
            attach_pages([self.scan()],self.pages,copy.deepcopy(self.audits),self.plan)
        self.audits[0]['layoutReview']='对照原页核实字母 O 与数字 0 的差异。'
        scan=self.scan()
        attach_pages([scan],self.pages,self.audits,self.plan)
        self.assertNotIn('layoutReview',self.audits[0])
        self.assertIn('layoutReview',scan['pages'][0])

    def test_repeat_group_and_independent_order_review(self):
        from portal import source_checks as checks
        chapter=dict(title='实验')
        self.texts=['甲组。无沉淀。','乙组。无沉淀。']
        paragraphs=[dict(p,sourceId='src',sourceItemId=str(i)) for i,p in enumerate(self.scan()['paragraphs'])]
        block=dict(type='paragraph',text=''.join(self.texts))
        rows=[dict(sourceItemId=str(i),line=1,column=1,targetId='s',blocks=[0]) for i in (0,1)]
        unit=dict(sections=[dict(id='s',blocks=[block])],questions=[],paragraphBindings=rows)
        self.assertFalse(checks.review_passages(self.pipeline,chapter,unit,paragraphs,{}))
        self.assertNotEqual(rows[0]['passages'][1],rows[1]['passages'][1])
        block['text']='乙组。无沉淀。甲组。无沉淀。'
        requests=checks.passage_requests(self.pipeline,chapter,unit,paragraphs)
        self.assertTrue(requests)
        self.assertTrue(checks.review_passages(self.pipeline,chapter,unit,paragraphs,{}))
        block['text']='甲组。无沉淀。乙组。'
        self.assertTrue(checks.review_passages(self.pipeline,chapter,unit,paragraphs,{}))

    def test_reordered_exact_quotes_require_real_order_reason(self):
        from portal import source_checks as checks
        self.texts=['甲组 12。','乙组 18。']
        paragraphs=[dict(p,sourceId='src',sourceItemId=str(i)) for i,p in enumerate(self.scan()['paragraphs'])]
        block=dict(type='paragraph',text='乙组 18。甲组 12。')
        rows=[dict(sourceItemId=str(i),line=1,column=1,targetId='s',blocks=[0]) for i in (0,1)]
        unit=dict(sections=[dict(id='s',blocks=[block])],questions=[],paragraphBindings=rows)
        chapter=dict(title='组别核查')
        record=dict(id=1,refs=[dict(block=0,quote='乙组 18。')])
        review=dict(passageReviews=[record])
        self.assertTrue(checks.review_passages(self.pipeline,chapter,unit,paragraphs,review))
        record['orderReview']='乙组提前，十八仍对应乙组，十二对应甲组。'
        self.assertFalse(checks.review_passages(self.pipeline,chapter,unit,paragraphs,review))

    def test_data_after_full_stop_stays_with_same_question(self):
        from portal import source_checks as checks
        self.texts=['习题 1：某企业收入为 100 万元。','成本为 80 万元。利润是多少？']
        scan=self.scan()
        self.assertEqual(scan['boundaries'][0]['to'],[2,1,1])
        self.audits[0]['items'][0]['checkedReason']='收入条件和次页的成本、利润要求属于同一企业。'
        self.audits[1]['boundaryReviews'][0]['review']='收入一百万元减续页的成本八十万元后计算利润。'
        checks.attach_pages([scan],self.pages,copy.deepcopy(self.audits),self.plan)
        self.assertEqual(scan['candidates'][0]['continuationItemIds'],['1'])
        del self.audits[1]['boundaryReviews']
        with self.assertRaisesRegex(ValueError,'跨页'):
            checks.attach_pages([self.scan()],self.pages,self.audits,self.plan)

    def test_v11_nested_references_and_fronted_exceptions(self):
        from portal.source_checks import requirements
        stem='综合题1：（1）(a)求均值；(b)求方差。（2）(a)求均值；(b)求方差。'
        for text,expected in [
            ('第（1）问的(a)与(b)都要说明理由，后者另须注明单位。',[['reason'],['reason','unit'],[],[]]),
            ('除第（1）问的(b)外，其余每一问都说明理由。',[['reason'],[],['reason'],['reason']])]:
            ev=self.pipeline.source_integrity.scan_pages('src',(stem+text).encode(),version=11)
            q,=ev['candidates']
            self.assertEqual([r['requirements'] for r in requirements(q)],expected)

    def test_v11_precision_quote_cannot_hide_a_second_final_value(self):
        from portal import source_checks as checks
        ref=dict(sourceItemId='0',line=1,column=1)
        observed=[dict(ref,sourceRequirements=[dict(requirements=['precision'],decimalPlaces=2)],questionStart=True)]
        block=dict(type='paragraph',text='x=1.2,y=2.30')
        q=dict(id='q',parts=[dict(id='a')],prompt=[dict(type='paragraph',text='保留两位小数。')],
               answer=dict(blocks=[block]))
        sol=dict(conclusion=dict(block=0),requirements=dict(precision=dict(block=0,quote='2.30')))
        unit=dict(sections=[],questions=[q],coverage=[dict(sourceItemId='0',status='covered',targets=['q'])],
                  partSolutions=dict(q=dict(a=sol)),paragraphBindings=[dict(ref,targetId='q',blocks=[0])])
        self.assertIn('精度',str(checks.check_paragraphs(self.pipeline,unit,observed)))
        block['text']='x=1.20,y=2.30'
        self.assertFalse(checks.check_paragraphs(self.pipeline,unit,observed))

    def test_v10_decimal_units_and_distributed_instructions(self):
        from portal.source_checks import requirements
        for unit in ('米','米²','微秒','摄氏度'):
            with self.subTest(unit=unit):
                page2='、'.join(n+' '+unit for n in ('3.14','4.50','5.00'))
                raw=('习题1 所得三次记录如下。\f'+page2+'\n（1）(a)求均值；(b)求极差。\f'
                     '（2）(a)解释均值；(b)检查异常。第（1）问的(a)和(b)均保留两位小数。')
                ev=self.pipeline.source_integrity.scan_pages('src',raw.encode(),version=10)
                question,=ev['candidates']
                self.assertEqual(question['lastPage'],3)
                self.assertEqual(len(ev['boundaries']),2)
                rows=requirements(question)
                self.assertEqual([x.get('decimalPlaces') for x in rows],[2,2,None,None])
                self.assertEqual([x['requirements'] for x in rows],[['precision'],['precision'],['interpretation'],['check']])
                probe=ev['paragraphs'][1]['sentences'][0]
                self.assertIn('unit',self.pipeline.source_integrity.coverage29.differences(probe,page2.rsplit(' ',1)[0]))

    def test_v10_quote_cannot_conceal_rounded_center(self):
        from portal import source_checks as checks
        ref=dict(sourceItemId='0',line=1,column=1)
        observed=[dict(ref,sourceRequirements=[dict(requirements=['precision'],decimalPlaces=2)],questionStart=True)]
        q=dict(id='q',parts=[dict(id='a')],prompt=[dict(type='paragraph',text='保留两位小数。')],
               answer=dict(blocks=[dict(type='paragraph',text='1.2 ± 0.01')]))
        sol=dict(conclusion=dict(block=0),requirements=dict(precision=dict(block=0,quote='0.01')))
        unit=dict(sections=[],questions=[q],coverage=[dict(sourceItemId='0',status='covered',targets=['q'])],
                  partSolutions=dict(q=dict(a=sol)),paragraphBindings=[dict(ref,targetId='q',blocks=[0])])
        self.assertIn('精度',str(checks.check_paragraphs(self.pipeline,unit,observed)))
        q['answer']['blocks'][0]['text']='1.20 ± 0.01'
        self.assertFalse(checks.check_paragraphs(self.pipeline,unit,observed))

    def test_v9_boundaries_parent_tasks_and_significant_figures(self):
        from portal.source_checks import requirements
        scan=lambda t:self.pipeline.source_integrity.scan_pages('src',t.encode(),version=9)
        first=scan('习题1 已知 f(x)=x²。\f证明：（1）f 连续。（2）f 可导。')
        self.assertEqual(first['candidates'][0]['lastPage'],2)
        self.assertEqual(len(requirements(first['candidates'][0])),2)
        parts=scan('习题1：（1）先求总数，再分别求：(a)甲的占比；(b)乙的占比。（2）求丙的占比。')
        self.assertEqual([p['path'] for p in requirements(parts['candidates'][0])],[[1],[1,1],[1,2],[2]])
        lone=scan('练习1 计算总数，保留两位有效数字。')
        self.assertEqual(requirements(lone['candidates'][0])[0]['significantFigures'],2)

    def test_v8_same_question_owns_data_and_later_ask(self):
        from portal.source_checks import attach_pages, layout_index
        self.texts=['习题 1：应客户要求，企业已售出200件产品。','单价为10元。\n求销售收入。']
        for i,t in enumerate(self.texts):
            self.pages[i]['text']=t
        for mode in ('correct','dropped','moved'):
            with self.subTest(mode=mode):
                scan=self.scan()
                boundary,=layout_index([scan],self.pages)['p1']['boundaryCandidates']
                self.assertEqual(boundary['followups'],[[2,2,1]])
                audits=copy.deepcopy(self.audits)
                audits[0]['items'][0]['checkedReason']='第二页单价、销售收入问题与第一页的数量合并。'
                audits[1]['boundaryReviews'][0]['review']='单价与求销售收入的设问均属于第一题续页。'
                ref=dict(line=2,column=1)
                plan=copy.deepcopy(self.plan)
                if mode=='correct':
                    audits[1]['items'][0]['paragraphRefs'].append(ref)
                    attach_pages([scan],self.pages,audits,plan)
                    self.assertEqual(scan['candidates'][0]['continuationItemIds'],['1'])
                else:
                    if mode=='dropped':
                        audits[1]['excludedParagraphs']=[dict(ref,classification='metadata',reason='错误排除设问')]
                    else:
                        audits[1]['items'].append(dict(id='2',kind='lesson',label='单价',paragraphRefs=[ref]))
                        plan['chapters'][0]['units'][0]['itemIds'].append('2')
                    with self.assertRaises(ValueError):
                        attach_pages([scan],self.pages,audits,plan)

    def test_v8_distinct_decimal_places_and_nested_parent_tasks(self):
        from portal.source_checks import requirements
        self.texts=['习题 1：（1）求甲。（2）求乙。两问均须写出计算过程。结果分别保留两位、三位小数。']
        first,second=requirements(self.scan()['candidates'][0])
        self.assertEqual([first['decimalPlaces'],second['decimalPlaces']],[2,3])
        self.assertTrue(all(set(row['requirements'])=={'calculation','precision'} for row in (first,second)))
        self.texts=['习题 1：（1）先求总数并说明理由。再算：(a)甲；(b)乙。（2）求丙。']
        rows=requirements(self.scan()['candidates'][0])
        self.assertEqual(len(rows),4)
        self.assertTrue(rows[0]['parentTask'])
        self.assertEqual(rows[0]['requirements'],['reason'])
        self.assertEqual([item['path'] for item in rows],[[1],[1,1],[1,2],[2]])

    def test_columns_are_isolated_by_source_page(self):
        from portal import source_checks as checks
        self.texts=['左列    右列','无疑点。']
        localized=checks.layout_index([self.scan()],self.pages)
        self.assertEqual(localized['p0']['columnBreaks'],[[1,3,7]])
        self.assertEqual(localized['p1']['columnBreaks'],[])

    def test_grouped_and_nested_parts_require_full_stable_ledger(self):
        from portal import source_checks as checks
        for text,ids in [('甲组（1）算均值。（2）算方差。乙组（1）算均值。（2）算方差。',['a1','a2','b1','b2']),
                         ('（1）①算均值。②算方差。（2）说明理由。',['a1','a2','b'])]:
            self.texts=['习题 1：'+text]
            for mode in ('correct','missing','unreviewed','extra'):
                with self.subTest(text=text,mode=mode):
                    audit=copy.deepcopy(self.audits[0])
                    audit['items'][0].update(continuesOnNext=False,checkedReason='原题中分组和嵌套的编号须按原次序分别回答。',
                        expectedParts=ids[:-1] if mode=='missing' else ids+['c'] if mode=='extra' else ids)
                    if mode=='unreviewed':audit['items'][0].pop('checkedReason')
                    scan=self.scan()
                    if mode=='correct':
                        checks.attach_pages([scan],self.pages[:1],[audit],self.plan)
                        self.assertEqual(scan['candidates'][0]['leafIds'],ids)
                    else:
                        with self.assertRaisesRegex(ValueError,'小问'):
                            checks.attach_pages([scan],self.pages[:1],[audit],self.plan)

    def test_omitted_original_instruction_is_repairable_even_if_prompt_lost_it(self):
        from portal import source_checks as checks
        self.texts=['习题 1：已知方程 x+1=2。（1）求解并代回原方程验证。（2）根据（1）的结果说明理由。']
        candidate=self.scan()['candidates'][0]
        claims=checks.requirements(candidate)
        self.assertEqual([r['requirements'] for r in claims],[['check'],['reason']])
        ref=dict(sourceItemId='0',line=1,column=1)
        observed=[dict(ref,sourceRequirements=claims,questionStart=True)]
        q=dict(id='q',parts=[dict(id=t) for t in ['a','b']],prompt=[dict(type='paragraph',text='求解并解释。')],
               answer=dict(blocks=[]))
        proofs=dict(a=dict(requirements=dict(reason={})),b=dict(requirements=dict(check={})))
        unit=dict(sections=[],questions=[q],coverage=[dict(sourceItemId='0',status='covered',targets=['q'])],
                  partSolutions=dict(q=proofs),paragraphBindings=[dict(ref,targetId='q',blocks=[0])])
        errors=checks.check_paragraphs(self.pipeline,unit,observed)
        self.assertIn('check',str(errors))
        self.assertIn('reason',str(errors))
        proofs['a'],proofs['b']=proofs['b'],proofs['a']
        self.assertEqual(checks.check_paragraphs(self.pipeline,unit,observed),[])


class SourceGuard37Tests(unittest.TestCase):
    """Drive the web scanner and author checks with actual section text, never pre-approved rows."""
    @classmethod
    def setUpClass(cls):
        cls.pipeline=load_pipeline(ROOT/'skill')

    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root=Path(tmp.name)

    def scan(self, *texts):
        from portal.source_checks import scan_sources
        raw='\f'.join(texts).encode()
        (self.root/'input.txt').write_bytes(raw)
        src=dict(id='s',path='input.txt',title='测量样例',role='textbook',sha256=hashlib.sha256(raw).hexdigest())
        self.pages=[dict(id=str(i),sourceId='s',locator=str(i),text=line,image=None) for i,line in enumerate(texts)]
        scan,=scan_sources(self.pipeline,self.root,dict(learningTask='textbook',files=[src]),[src],self.pages)
        self.assertEqual(scan['scanVersion'],12)
        return scan

    def test_v12_repeated_units_and_precision_are_teaching_conditions(self):
        from portal.source_checks import review_exclusions
        for line in ('总体方差已知。','金额均以万元计。','以下计算保留两位小数。'):
            with self.subTest(line=line):
                scan=self.scan(line,line)
                for p in scan['paragraphs']:
                    self.assertIn('teaching-claim',p['risks'])
                    p.update(classification='header',excludedReason='跨页重复出现')
                model=FixtureModel(None,self.root,lambda:False)
                with self.assertRaisesRegex(ValueError,'含教学条件'):
                    review_exclusions(self.pipeline,[scan],self.pages,'全部',model,self.root)
                self.assertFalse(model.calls)

    def test_v12_cross_page_units_and_grouped_tail_remain_scoped(self):
        from portal.source_checks import requirements
        scan=self.scan('习题1 已记录以下数值。','3.14 千人和4.52 万人。',
            '（1）(a)求均值；(b)求方差。（2）(a)求均值；(b)求方差。第（1）问的(a)和(b)均须注明单位，结果保留两位小数。')
        q,=scan['candidates']
        self.assertEqual((q['page'],q['lastPage']), (1,3))
        self.assertEqual([b['to'][0] for b in scan['boundaries']], [2,3])
        rows=requirements(q)
        self.assertEqual([r['path'] for r in rows],[[1,1],[1,2],[2,1],[2,2]])
        self.assertEqual([r['requirements'] for r in rows],[['precision','unit']]*2+[[],[]])
        self.assertEqual([r.get('decimalPlaces') for r in rows],[2,2,None,None])
        obs=scan['paragraphs'][1]['sentences'][0]
        self.assertIn('unit',self.pipeline.source_integrity.coverage29.differences(obs,'3.14 万人和4.52 万人。'))

    def check_question(self, rows, prompt, answers):
        from portal.source_checks import check_paragraphs
        ref=dict(sourceItemId='0',line=1,column=1)
        observed=[dict(ref,sourceRequirements=rows,questionStart=True)]
        parts=[dict(id=str(i),fields=[]) for i in range(len(answers))]
        q=dict(id='q',parts=parts,prompt=[dict(type='paragraph',text=prompt)],
               answer=dict(blocks=[dict(type='paragraph',text=t) for t in answers]))
        proofs={}
        for i,text in enumerate(answers):
            quote=dict(block=i,quote=text)
            proofs[str(i)]=dict(blocks=[i],conclusion=quote,requirements={'result':quote,**{n:quote for n in rows[i]['requirements']}})
        unit=dict(sections=[],questions=[q],coverage=[dict(sourceItemId='0',status='covered',targets=['q'])],
                  partSolutions=dict(q=proofs),paragraphBindings=[dict(ref,targetId='q',blocks=[0])])
        return check_paragraphs(self.pipeline,unit,observed)

    def test_v12_parallel_results_must_each_have_a_conclusion(self):
        from portal.source_checks import requirements
        prompt='练习1 求 x 与 y，保留两位小数。'
        candidate,=self.scan(prompt)['candidates']
        rows=requirements(candidate)
        self.assertEqual(len(rows[0]['outputKeys']),2)
        for answer in ('x=1.20','y=2.30','x=1.2及y=2.30','x=1.20及y=2.3'):
            with self.subTest(answer=answer):
                self.assertTrue(self.check_question(rows,prompt,[answer]))
        self.assertFalse(self.check_question(rows,prompt,['x=1.20及y=2.30']))

    def test_v12_selection_must_be_visible_and_keep_all_options(self):
        from portal.source_checks import attach_pages, requirements
        prompt='练习1 （1）求甲。（2）求乙。两问中任选一问作答。'
        note='两问中选答一问，题干和两个小问及解答都已逐一核对保留。'
        plan=dict(taskContract=dict(sourceUses=[dict(sourceId='s',usage='primary')]),
                  chapters=[dict(units=[dict(id='u',itemIds=['0'])])])
        def attach(parts):
            scan=self.scan(prompt)
            item=dict(id='0',kind='exercise',label='练习1',paragraphRefs=[dict(line=1,column=1)],
                      expectedParts=parts,checkedReason=note)
            inventory=dict(pageId='0',visualCount=0,items=[item])
            attach_pages([scan],self.pages,[inventory],plan)
            return requirements(scan['candidates'][0])
        with self.assertRaises(ValueError):
            attach(['a'])
        rows=attach(['a','b'])
        self.assertEqual(rows[0]['chooseCount'],1)
        self.assertEqual(rows[0]['checkedReason'],note)
        self.assertFalse(self.check_question(rows,prompt,['甲为三。','乙为四。']))
        for changed in (prompt.split('两问')[0],prompt.replace('任选一问','任选两问')):
            self.assertTrue(self.check_question(rows,changed,['甲为三。','乙为四。']))
