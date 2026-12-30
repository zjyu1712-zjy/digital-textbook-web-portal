"""Independent scan, review, and final binding of synthetic teaching graphics."""
import copy
import hashlib
from pathlib import Path
import tempfile
import unittest

from portal import source_checks as audit
from portal.runner import load_pipeline


class PageVisualTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pipeline = load_pipeline(Path(__file__).resolve().parents[1]/'skill')

    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        (self.root/'assets').mkdir()
        self.raw = '表1 读数为 3、5 和 7。'
        self.source = dict(id='a',title='读数',role='textbook',path='input.txt')
        self.page = dict(id='p',sourceId='a',locator='第一页',text=self.raw,image=None)
        self.table = dict(type='table',columns=['读数（米）'],rows=[['3'],['5'],['7']])
        self.decision = dict(kind='表',line=1,column=1,locator='下方原表',source=copy.deepcopy(self.table))
        self.item = dict(id='i',kind='figure',label='读数表',paragraphRefs=[dict(line=1,column=1)],
                         fragmentLines=[1],visualSources=[self.decision])
        self.inventory = dict(pageId='p',items=[self.item],visualCount=1)
        self.plan = dict(chapters=[dict(units=[dict(id='u',itemIds=['i'])])],
                         taskContract=dict(sourceUses=[dict(sourceId='a',usage='primary')]))
        self.unit = dict(sections=[dict(id='s',blocks=[dict(type='details',blocks=[self.table])])],questions=[],
                         coverage=[dict(sourceItemId='i',status='covered',targets=['s'])])
        self.review = dict(visualReviews={'i.v1':dict(targetId='s',path=[0,0],
                                                   evidence='原表用米计量，三行读数分别为三、五和七。')})

    def scan(self):
        raw = self.page['text'].encode()
        (self.root/'input.txt').write_bytes(raw)
        self.source.update(sha256=hashlib.sha256(raw).hexdigest())
        return audit.scan_sources(self.pipeline,self.root,dict(learningTask='textbook',files=[self.source]),
                                  [self.source],[self.page])[0]

    def attach(self):
        self.observation = self.scan()
        audit.attach_pages([self.observation],[self.page],[self.inventory],self.plan)
        self.fragments = list(audit.all_fragments(self.observation))
        # The runner removes paragraph decisions before embedding the public copy.
        public = copy.deepcopy(self.inventory)
        public['items'][0].pop('paragraphRefs',None)
        self.assertFalse(audit.has_private_evidence(public))

    def review_unit(self):
        return audit.review_extras(self.unit,self.review,'独立对照',self.fragments,self.pipeline)

    def finalize(self):
        course = dict(chapters=[dict(sections=[dict(self.unit['sections'][0],id='fixed')])],questions=[])
        audit.bind_reviewed(self.pipeline,[self.observation],course,[dict(content=self.unit)],{'s':'fixed'})

    def test_preexisting_table_needs_independent_receipt_and_correct_id(self):
        self.attach()
        self.assertEqual(self.observation['scanVersion'], 12)
        self.assertFalse(self.review_unit())
        self.assertTrue(audit.has_private_evidence(self.unit))
        self.unit['paragraphBindings'] = [dict(sourceItemId='i',line=1,column=1,
                                                targetId='s',blocks=[0],passages=[])]
        self.finalize()
        row = self.fragments[0]
        self.assertEqual(row['visual']['targetId'],'fixed')
        self.assertEqual(row['visual']['binding'],self.pipeline.visual30.stamp(self.observation,row,self.table))
        self.assertEqual(self.pipeline.visual30._verify(self.observation,row,{1:{'i'}},{'i':['fixed']},
                             {'fixed':self.unit['sections'][0]['blocks']},set()),False)

    def test_reject_wrong_unit_order_or_changed_count(self):
        self.attach()
        self.table['columns']=['读数（厘米）']
        self.assertIn('单位',str(self.review_unit()))
        self.table['columns']=['读数（米）']
        self.table['rows'].reverse()
        self.assertIn('行列',str(self.review_unit()))
        self.table['rows'].reverse()
        self.review['visualReviews'].clear()
        self.assertIn('缺项',str(self.review_unit()))

    def test_v9_separate_readings_and_scaled_units(self):
        self.page['text']='表1 甲的读数为5米，乙的读数为600厘米，丙的读数为7米。'
        self.table.update(columns=['测点','读数（米）'],rows=[['甲','5'],['乙','6'],['丙','7']])
        self.decision['source']=copy.deepcopy(self.table)
        self.attach()
        self.assertEqual(len(self.fragments[0]['hint']['readings34']),3)
        self.assertFalse(self.review_unit())
        self.table['caption']='甲的读数为5米，乙的读数为7米，丙的读数为6米。'
        self.assertIn('读数',str(self.review_unit()))

    def test_v11_combined_header_and_caption_synonym(self):
        self.page['text']='表1 2024年第一次测量，甲的测量结果为5米。'
        self.table.update(columns=['测点','2024年第一次测量值（米）','2025年第一次测量值（米）'],
                          rows=[['甲','5','9'],['乙','6','4'],['丙','7','1']])
        self.decision['source']=copy.deepcopy(self.table)
        self.attach()
        rec=self.review['visualReviews']['i.v1']
        item=dict(origin='source',kind='reading',index=0,axis='column',position=1,header=self.table['columns'][1])
        rec['tableBindings']=[dict(item,position=2,header=self.table['columns'][2])]
        self.assertIn('行列',str(self.review_unit()))
        rec['tableBindings']=[item]
        self.table['caption']='2024年第一次测量，甲的实测值为9米。'
        self.assertIn('读数',str(self.review_unit()))
        self.table['caption']='2024年第一次测量，甲的实测值为500厘米。'
        self.assertFalse(self.review_unit())

    def test_v10_explicit_measurement_reaches_stable_table(self):
        self.page['text']='表1 甲的读数为5米。'
        self.table.update(columns=['测点','第一次测量值（米）','第二次测量值（米）'],
                          rows=[['甲','5','9'],['乙','6','4'],['丙','7','1']])
        self.decision['source']=copy.deepcopy(self.table)
        self.attach()
        rec=self.review['visualReviews']['i.v1']
        rec['relationReview']='原页另有两列，第一列读数对应最初测量。'
        self.assertIn('行列',str(self.review_unit()))
        item=dict(origin='source',kind='reading',index=0,axis='column',position=1,header=self.table['columns'][1])
        rec['tableBindings']=[dict(item,position=2,header=self.table['columns'][2])]
        self.assertIn('读数',str(self.review_unit()))
        rec['tableBindings']=[item]
        self.assertFalse(self.review_unit())
        self.unit['paragraphBindings']=[dict(sourceItemId='i',line=1,column=1,targetId='s',blocks=[0],passages=[])]
        self.finalize()
        f=self.fragments[0]
        self.assertEqual(f['visual']['tableBindings'],[item])
        self.assertEqual(f['visual']['binding'],self.pipeline.visual30.stamp(self.observation,f,self.table))
        self.assertTrue(audit.has_private_evidence(dict(tableBindings=[item])))

    def test_v10_caption_must_match_requested_round(self):
        self.page['text']='表1 第一次测量，甲的读数为5米。'
        self.table.update(columns=['测点','第一次测量值（米）','第二次测量值（米）'],
                          rows=[['甲','5','9'],['乙','6','4'],['丙','7','1']])
        self.decision['source']=copy.deepcopy(self.table)
        self.attach()
        self.table['caption']='第一次测量，甲的读数为9米。'
        self.assertIn('读数',str(self.review_unit()))
        self.table['caption']='第二次测量，甲的读数为9米。'
        self.assertFalse(self.review_unit())

    def test_receipt_cannot_replace_source_or_skip_position(self):
        self.attach()
        row = self.review['visualReviews']['i.v1']
        row['source']=self.table
        self.assertTrue(self.review_unit())
        row.pop('source')
        row['path']=[-1]
        self.assertTrue(self.review_unit())
        row['path']=[0,0]
        self.assertFalse(self.review_unit())
        self.fragments[0]['visual']['source']['rows'][0][0]='4'
        with self.assertRaisesRegex(ValueError,'原图记录'):
            self.finalize()

    def test_declared_count_required_including_zero(self):
        self.page['text']='仅有文字内容。'
        self.item.update(kind='lesson',fragmentLines=[],visualSources=[])
        for count in (None,True,1):
            self.inventory['visualCount']=count
            with self.assertRaisesRegex(ValueError,'数量'):
                self.attach()
        self.inventory['visualCount']=0
        self.attach()
        self.assertEqual(self.observation['pages'][0]['visualCount'],0)

    def test_unlabelled_is_not_a_free_pass_for_numbered_caption(self):
        self.decision.pop('line')
        self.decision.pop('column')
        with self.assertRaisesRegex(ValueError,'数量'):
            self.attach()

    def test_unlabelled_raster_requires_real_same_page_bytes(self):
        self.page.update(text='',image='assets/p.jpg')
        self.item.update(fragmentLines=[],paragraphRefs=[])
        original=b'synthetic image hash fixture only'
        (self.root/self.page['image']).write_bytes(original)
        self.item['visualSources']=[dict(kind='图',locator='页下方',source=dict(type='image',path='assets/p.jpg'))]
        with self.assertRaisesRegex(ValueError,'依据'):
            self.attach()
        self.inventory['reason']='扫描页下半幅为教材中的示意图。'
        self.attach()
        self.assertIn('unlabelled',self.observation['pages'][0])
        self.table.update(type='image',path='assets/p.jpg',sha256='0'*64,alt='图')
        self.assertIn('不同',str(self.review_unit()))
        self.table.update(sha256=hashlib.sha256(original).hexdigest())
        self.assertFalse(self.review_unit())
        self.finalize()

    def test_snapshot_source_excludes_student_attachments(self):
        source = dict(prompt=[self.table],userAttachments=[dict(type='image',path='handwriting.png')])
        result = audit.review_visuals(source,[],self.pipeline,dict(blocks=[dict(type='image',path='solution.png')]))
        self.assertEqual(result['visualCount'],2)
        self.assertNotIn('handwriting',str(result))
        self.assertIn('solution.png',str(result))

    def test_an_image_from_another_page_cannot_be_declared(self):
        self.decision['source']=dict(type='image',path='assets/another.jpg')
        (self.root/'assets/another.jpg').write_bytes(b'other')
        with self.assertRaisesRegex(ValueError,'本页'):
            self.attach()

    def test_turning_points_label_positions_and_shifts_require_same_lines(self):
        self.page['text']='图1 从 D0 右移至 D1。'
        points=[[[70,30],[270,230]],[[200,30],[400,230]]]
        self.decision.update(kind='图',source=dict(type='diagram',labels=['D0','D1'],directions=['down','down'],
                 points=copy.deepcopy(points),labelPositions=[[270,230],[400,230]],labelLines=[0,1]))
        self.table.clear()
        self.table.update(type='diagram',caption='需求曲线',alt='向右下方倾斜',
                          lines=[dict(points=p) for p in points],
                          labels=[dict(text='D0',x=270,y=230),dict(text='D1',x=400,y=230)])
        self.attach()
        self.assertFalse(self.review_unit())
        self.table['labels'][0]['x']=400
        self.assertIn('标签',str(self.review_unit()))
        self.table['labels'][0]['x']=270
        spec=self.fragments[0]['visual']['source']
        spec['labelLines']=[1,0]
        self.assertIn('标签',str(self.review_unit()))
        spec['labelLines']=[0,1]
        spec['moves']=[['D0','左','D1']]
        self.assertIn('位移',str(self.review_unit()))
        spec.pop('moves')
        spec.pop('points')
        self.assertIn('坐标',str(self.review_unit()))

    def test_snapshot_labels_require_independent_curve_decision(self):
        diagram=dict(type='diagram',labels=[dict(text='D0',x=270,y=230)],
                     lines=[dict(points=[[70,30],[270,230]])])
        snapshot=audit.review_visuals(dict(prompt=[diagram]),[],self.pipeline)
        spec=snapshot['snapshotVisuals'][0]['source']
        self.assertEqual(spec['labelPositions'],[[270,230]])
        self.unit['sections'][0]['blocks'][0]['blocks']=[diagram]
        self.fragments=[dict(visualId='i.v1',sourceItemId='i',visual=dict(source=spec),snapshotDiagram=True)]
        self.assertTrue(self.review_unit())
        self.review['visualReviews']['i.v1']['labelLines']=[1]
        self.assertTrue(self.review_unit())
        self.review['visualReviews']['i.v1']['labelLines']=[0]
        self.assertFalse(self.review_unit())

    def test_ordered_readings_must_match_the_page_even_if_copy_is_consistent(self):
        self.page['text']='表1 读数依次为 3、5 和 7。'
        self.attach()
        self.assertFalse(self.review_unit())
        self.table['rows'].reverse()
        self.fragments[0]['visual']['source']['rows'].reverse()
        self.assertIn('原表对象、顺序、读数或单位换算不一致',str(self.review_unit()))

    def test_ambiguous_shift_requires_separate_observation_and_never_masks_reversal(self):
        self.page['text']='图1 需求曲线向右平移。'
        points=[[[70,30],[270,230]],[[200,30],[400,230]]]
        self.decision.update(kind='图',source=dict(type='diagram',labels=['D0','D1'],directions=['down','down'],
            points=copy.deepcopy(points),labelPositions=[[270,230],[400,230]],labelLines=[0,1]))
        self.table.clear()
        self.table.update(type='diagram',caption='D0 往右平移为 D1',alt='两线向右下方倾斜',
                          lines=[dict(points=p) for p in points],
                          labels=[dict(text='D0',x=270,y=230),dict(text='D1',x=400,y=230)])
        self.attach()
        self.assertIn('位移',str(self.review_unit()))
        row=self.review['visualReviews']['i.v1']
        row.update(evidence='原图两线在共同纵坐标下的横轴读数不同。',
                   relationReview='核对原图，在纵坐标三十处，D1 的横坐标比 D0 大一百三十。')
        self.assertEqual(self.review_unit(),[])
        self.table['alt']='D0 左移至 D1。'
        self.assertIn('位移',str(self.review_unit()))
        self.table['alt']='两线向右下方倾斜'
        self.unit['paragraphBindings']=[dict(sourceItemId='i',line=1,column=1,targetId='s',blocks=[0],passages=[])]
        self.finalize()
        self.assertEqual(self.fragments[0]['visual']['relationReview'],row['relationReview'])

    def test_v12_absent_month_cannot_be_overridden_by_matching_value(self):
        self.page['text']='表1 2024年1月，甲的读数为5米。'
        self.table.update(columns=['测点','2024年1月测量值（米）','2025年1月测量值（米）'],
                          rows=[['甲','5','9'],['乙','6','4'],['丙','7','1']])
        self.decision['source']=copy.deepcopy(self.table)
        self.attach()
        self.assertEqual(self.observation['scanVersion'],12)
        rec=self.review['visualReviews']['i.v1']
        self.table['caption']='2024年2月，甲的读数为5米。'
        self.assertTrue(self.review_unit())
        rec['tableBindings']=[dict(origin='caption',kind='reading',index=0,axis='column',position=1,
                                   header=self.table['columns'][1])]
        self.assertTrue(self.review_unit())
        rec.pop('tableBindings')
        self.table['caption']='2024年01月，甲的读数为500厘米。'
        self.assertFalse(self.review_unit())
