"""Build the receipt after transcription, so tests exercise semantic checks rather than a stale hash."""
import copy, unittest
import test_sources30 as fixtures
import visual30


class Spatial(unittest.TestCase):
    def setUp(self):
        self.caption='图1 需求曲线向右下方倾斜，需求增加时从 D0 右移至 D1。'
        pts=[[[70,30],[270,230]],[[200,30],[400,230]]]
        self.spec=dict(type='diagram',labels=['D0','D1'],directions=['down','down'],
                       points=copy.deepcopy(pts),labelPositions=[[270,230],[400,230]],labelLines=[0,1])
        self.b=dict(type='diagram',caption='需求曲线',alt='向右下方倾斜',
                    lines=[dict(points=p) for p in pts],
                    labels=[dict(text='D0',x=270,y=230),dict(text='D1',x=400,y=230)])

    def report(self):
        c,i=fixtures.VisualEvidence().bound(self.caption,self.b,self.spec)
        ev=i['pageEvidence'][0]
        frag=ev['fragments'][0]
        frag['hint']=visual30.hint(self.caption,spatial=True)
        frag['visual']['binding']=visual30.stamp(ev,frag,self.b)
        result=dict(profile='3.1',visuals=0,manualVisuals=0,verifiedVisuals=0)
        errors=[]
        visual30.check(ev,{1:{'x'}},{'x':['s1']},{'s1':c['chapters'][0]['sections'][0]['blocks']},
                      set(),result,lambda msg,**kw:errors.append(msg))
        self.assertEqual(result['verifiedVisuals'],int(not errors))
        return errors

    def test_labels(self):
        self.assertFalse(self.report())
        self.b['labels'][0]['x'],self.b['labels'][1]['x']=400,270
        self.assertTrue(self.report())
        self.spec['labelPositions'].reverse()
        self.assertTrue(self.report())
        self.spec['labelLines'].reverse()
        self.assertTrue(self.report())

    def test_shape(self):
        self.b['lines'][0]['points'][1][0]=290
        self.assertTrue(self.report())
        del self.spec['points']
        self.assertTrue(self.report())

    def test_inconsistent_shift_and_crossing(self):
        self.caption='图1 从 D0 左移至 D1。'
        self.assertTrue(self.report())
        self.caption='图1 从 D0 右移至 D1。'
        self.b['lines'][1]['points'][0][0]=68
        self.spec['points'][1][0][0]=68
        self.assertTrue(self.report())

    def test_outside_and_missing(self):
        self.b['labels'][0]['x']=self.spec['labelPositions'][0][0]=700
        self.assertTrue(self.report())
        del self.spec['labelLines']
        self.assertTrue(self.report())
