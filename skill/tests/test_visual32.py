"""Compare source claims with both geometry and the final caption, after binding."""
import unittest
import test_visual31 as base
import test_sources30 as fixtures
import visual30 as v

class Meaning(unittest.TestCase):
    def setUp(self):
        case=base.Spatial()
        case.setUp()
        self.block,self.spec=case.b,case.spec
    def check(self,caption,manual=False):
        c,i=fixtures.VisualEvidence().bound(caption,self.block,self.spec)
        ev=i['pageEvidence'][0]
        f=ev['fragments'][0]
        f['hint']=v.hint(caption,spatial=True,semantic=True)
        if manual:
            f['visual']['relationReview']='逐条对照原件，D0 右移后为 D1，图中相同价格下数量较大。'
        f['visual']['binding']=v.stamp(ev,f,self.block)
        report=dict(profile='3.2',visuals=0,manualVisuals=0,verifiedVisuals=0)
        errors=[]
        v.check(ev,{1:{'x'}},{'x':['s1']},{'s1':c['chapters'][0]['sections'][0]['blocks']},
                set(),report,lambda msg,**kw:errors.append(msg))
        self.assertEqual(report['verifiedVisuals'],int(not errors))
        return errors
    def test_direction_synonyms(self):
        for phrasing in ('D0 左移至 D1','从 D0 向左移动到 D1','D₀ 往左平移为 D₁',
                         'D_0 左移后变为 D_1','D1 位于 D0 的左侧','由 D0 向左平移到 D1'):
            with self.subTest(phrasing=phrasing):
                self.assertTrue(self.check('图1 '+phrasing,True))
                self.assertEqual(self.check('图1 '+phrasing.replace('左','右')),[])
    def test_ambiguous_or_unbound_claim(self):
        self.assertTrue(self.check('图1 需求曲线向右平移。'))
        self.assertFalse(self.check('图1 需求曲线向右平移。',True))
        self.assertTrue(self.check('图1 D9 右移至 D1。',True))
    def test_drawing_caption_alt_and_named_slope(self):
        for key in ['caption','alt']:
            old=self.block[key]
            for phrase in ['D0 左移至 D1','D1 向右上方倾斜','D0 右移至 D1，D1 右移至 D0']:
                self.block[key]=phrase
                self.assertTrue(self.check('图1 D0 右移至 D1。',True))
            self.block[key]=old
        self.assertFalse(self.check('图1 D1向右下方倾斜，D0右移至D1。'))
    def test_data_sequence_in_same_column(self):
        self.block=self.spec=fixtures.TABLE
        self.assertFalse(self.check('表1 读数依次为5、6、7。'))
        self.assertTrue(self.check('表1 读数依次为5、7、6。'))
        self.assertTrue(self.check('表1 读数依次为5、6、7。'.replace('6','5')))
    def test_axes_and_assigned_slope(self):
        self.spec['directions'][0]='up'
        self.spec['points'][0][0][1]=310
        self.block['lines'][0]['points'][0][1]=310
        self.assertTrue(self.check('图1 D0 向右下方倾斜。'))
        self.assertFalse(self.check('图1 D0 向右上方倾斜。'))
