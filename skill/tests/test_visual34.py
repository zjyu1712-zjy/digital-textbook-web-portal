"""Cross-check equivalent claims, cell identity, scale and geometry on bound drawings."""
import unittest,copy
import test_visual31 as old
import test_sources30 as data
import visual30 as v

class Bound(unittest.TestCase):
    def setUp(self):
        self.b=copy.deepcopy(data.TABLE)
        self.s=copy.deepcopy(self.b)

    def errors(self,caption,review=None):
        c,i=data.VisualEvidence().bound(caption,self.b,self.s)
        ev=i['pageEvidence'][0]
        f=ev['fragments'][0]
        f['hint']=v.hint(caption,spatial=True,semantic=True,extended=True,precise=True)
        if review:f['visual']['relationReview']=review
        f['visual']['binding']=v.stamp(ev,f,self.b)
        r=dict(profile='3.4',visuals=0,manualVisuals=0,verifiedVisuals=0)
        errors=[]
        v.check(ev,{1:{'x'}},{'x':['s1']},{'s1':c['chapters'][0]['sections'][0]['blocks']},
                set(),r,lambda msg,**kw:errors.append(msg))
        self.assertEqual(r['verifiedVisuals'],int(not errors))
        return errors

    def test_repeated_conjunction_before_sequence(self):
        self.assertFalse(self.errors("表1 "+"和"*240+"。甲与乙和丙的读数分别为5、6、7米。"))

    def test_separate_readings(self):
        for body in ['甲的读数为5米，乙的读数为7米，丙的读数为6米','甲、乙、丙分别测得5米、7米和6米',
                     '甲、乙、丙的读数分别为5、7、6米','甲的读数最高','乙的读数为6厘米','甲的读数为5千克']:
            with self.subTest(body=body):
                self.assertTrue(self.errors('表1 '+body+'。'))
        for body in ['甲的读数为5米，乙的读数为6米，丙的读数为7米','甲、乙、丙分别测得5米、6米和7米',
                     '甲的读数最低','丙的读数最高','乙的读数为600厘米']:
            self.assertFalse(self.errors('表1 '+body+'。'),body)

    def test_conversion_keeps_raw_table(self):
        for series in ['500厘米、600厘米、700厘米','5、6、7米','500、600、700厘米','5米、600厘米、0.007千米']:
            self.assertFalse(self.errors('表1 甲、乙、丙的读数分别为'+series+'。'),series)
        for series in ['500、600、701厘米','5米、600毫米、7米','5、6、7千克']:
            self.assertTrue(self.errors('表1 甲、乙、丙的读数分别为'+series+'。'))
        self.b['rows'][1][1]='7'
        self.assertTrue(self.errors('表1 原表。'))

    def test_actual_caption_in_output(self):
        self.b['caption']='丙的读数为6米。'
        self.assertTrue(self.errors('表1 原表。'))
        self.b['caption']='丙的读数为7米。'
        self.assertFalse(self.errors('表1 原表。'))

    def test_control_for_ambiguous_table(self):
        self.b['columns'].append('第二次测量值（米）')
        for row,val in zip(self.b['rows'],['9','4','1']):row.append(val)
        self.s=copy.deepcopy(self.b)
        self.assertTrue(self.errors('表1 甲的读数为5米。'))
        self.assertFalse(self.errors('表1 甲的读数为5米。','原页指示此处描述第一次测量，第二次另列，首行五米。'))
        self.assertTrue(self.errors('表1 甲的读数为6米。','原页指示此处描述第一次测量，第二次另列，首行五米。'))

    def test_slopes_and_crossings(self):
        line=old.Spatial();line.setUp()
        self.b,self.s=line.b,line.spec
        self.assertTrue(self.errors('图1 D0、D1 斜率不同。'))
        self.assertFalse(self.errors('图1 D0 与 D1 的斜率相同。'))
        self.assertTrue(self.errors('图1 D0、D9 斜率相同。'))
        self.b['lines'][1]['points'][0][0]=self.s['points'][1][0][0]=30
        self.assertTrue(self.errors('图1 D0 与 D1 的斜率相同。'))
        self.assertFalse(self.errors('图1 D0、D1 斜率不同。'))

    def test_crossing_coordinates_require_calibrated_axes(self):
        line=old.Spatial();line.setUp()
        self.b,self.s=line.b,line.spec
        self.b['lines'][1]['points'][0]=self.s['points'][1][0]=[70,230]
        self.b['lines'][1]['points'][1]=self.s['points'][1][1]=[270,30]
        self.b['labels'][1].update(x=270,y=30)
        self.s['labelPositions'][1]=[270,30]
        self.s['directions'][1]='up'
        self.b['alt']='两条直线'
        self.assertTrue(self.errors('图1 D0 与 D1 交于(2,3)。'))
        self.s['axes']={'origin':[70,280],'step':[50,50]}
        self.assertFalse(self.errors('图1 D0 与 D1 交于(2,3)。'))
        self.assertTrue(self.errors('图1 D0 与 D1 交于(3,2)。','人工核对应该是两条线相交，横轴和纵轴均有标注。'))
