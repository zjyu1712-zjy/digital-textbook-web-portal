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
        audits=[dict(pageId=p['id'],items=[dict(kind='exercise',label='练习1',id=str(i),
                expectedParts=['a','b'],continuesFromPrevious=bool(i),continuesOnNext=not i)])
                for i,p in enumerate(pages)]
        plan=dict(taskContract=dict(sourceUses=[dict(sourceId='src',usage='primary')]),
                  chapters=[dict(units=[dict(id='u',itemIds=['0','1'])])])
        scan=load_pipeline(ROOT/'skill').source_integrity.scan_pages('src','练习1 （1）说明。\f（2）复算。'.encode())
        valid=copy.deepcopy(scan)
        attach_pages([valid],pages,audits,plan)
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

    def test_27_binds_observations_and_every_conclusion(self):
        self.data += '\n定义：采集日期用来区分批次。\n注：同日不等于同批。'.encode()
        class Bind(FixtureModel):
            def ask(self,stage,instructions,data,images=()):
                result=super().ask(stage,instructions,data,images)
                if stage.startswith('inventory:'):
                    fragments=data['fragmentCandidates']
                    assert [f['kind'] for f in fragments]==['定义','注']
                    result['items'][0]['fragmentLines']=[f['line'] for f in fragments]
                if stage.startswith('unit:'):
                    assert 'conclusion' in instructions and 'pointLocations' in instructions
                return result
        result=self.convert(Bind)
        self.assertEqual(result['status'],'ready',result)
        book=json.loads((self.root/'course.json').read_text())
        self.assertEqual(book['sourceIntegrity'],dict(required=True,profile='2.7'))
        inv=json.loads((self.root/'source-inventory.json').read_text())
        ev=inv['pageEvidence'][0]
        self.assertEqual(ev['scanVersion'],2)
        self.assertEqual([r['sourceItemId'] for r in ev['fragments']],[inv['items'][0]['id']]*2)
        self.assertEqual(len([item['conclusion'] for rows in book['partSolutions'].values() for item in rows.values()]),3)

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
                    result['items'][0]['fragmentLines']=[f['line'] for f in data['fragmentCandidates']]
                if stage.startswith('unit:'):
                    result['sections'][0]['blocks'].append(dict(type='diagram',caption='方向',alt='方向',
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
                    result['sections'][0]['blocks'].append(dict(type='diagram',caption='大小',alt='大小',
                        lines=[dict(points=[[20,50],[180,50]])],labels=[dict(x=30,y=50,text='B')]))
                if stage.startswith('review:'):
                    assert len(data['context']['pageFragments'])==2
                    assert len([b for b in data['candidate']['sections'][0]['blocks'] if b['type']=='diagram'])==2
                return result
        result=self.convert(Repair)
        self.assertEqual(result['status'],'ready',result)

    def test_duplicate_or_wrong_page_fragment_bindings_rejected(self):
        from portal.source_checks import attach_pages
        pages=[dict(id='p'+str(i),sourceId='s',locator='页'+str(i),image=None,text='test') for i in range(2)]
        audits=[dict(pageId=p['id'],pageKind='teaching',items=[dict(kind='lesson',label='字段',id=str(i))])
                for i,p in enumerate(pages)]
        plan=dict(taskContract=dict(sourceUses=[dict(sourceId='s',usage='primary')]),
                  chapters=[dict(units=[dict(id='u',itemIds=['0','1'])])])
        scan=load_pipeline(ROOT/'skill').source_integrity.scan_pages('s','正文\f定义：缺项'.encode())
        for misplaced in [True,False]:
            edited=copy.deepcopy(audits)
            edited[0 if misplaced else 1]['items'][0]['fragmentLines']=[1] if misplaced else [1,1]
            with self.assertRaisesRegex(ValueError,'原页|片段'):
                attach_pages([copy.deepcopy(scan)],pages,edited,plan)

    def test_unnumbered_page_chain_cannot_change_label_or_part(self):
        from portal.source_checks import attach_pages
        pages=[dict(id='p'+str(i),sourceId='s',locator='页'+str(i),image=None,text='test') for i in range(3)]
        audits=[dict(pageId=p['id'],items=[dict(kind='exercise',label='讨论',id=str(i),
                expectedParts=['a','b'],continuesFromPrevious=i>0,continuesOnNext=i<2)])
                for i,p in enumerate(pages)]
        plan=dict(taskContract=dict(sourceUses=[dict(sourceId='s',usage='primary')]),
                  chapters=[dict(units=[dict(id='u',itemIds=['0','1','2'])])])
        scan=load_pipeline(ROOT/'skill').source_integrity.scan_pages('s','讨论：问题一。\f条件。\f问题二。'.encode())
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
