"""Source-led counterexamples. The synthetic originals require no network or student records."""
import copy
import sys
import unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'scripts'))
import source_integrity as si


def sample(line, target=None, visual=None, version=5):
    ev=si.scan_pages('s',line.encode(),version=version)
    ev['pages'][0].update(itemIds=['x'],visualCount=int(visual is not None))
    blocks=[dict(type='paragraph',text=target or line)]
    if visual is not None:
        blocks.append(copy.deepcopy(visual))
    p=ev['paragraphs'][0]
    p.update(sourceItemId='x',targetId='s1',blocks=[0])
    p['passages']=si.coverage29.propose(p,blocks)
    p['binding']=si.paragraph_fingerprint(p,blocks)
    for f in ev['fragments']:
        f['sourceItemId']='x'
    inv=dict(items=[dict(id='x',sourceId='s')],pageEvidence=[ev])
    c=dict(chapters=[dict(sections=[dict(id='s1',blocks=blocks)])],sources=[dict(id='s',sha256=ev['sha256'])],
           coverage=[dict(status='covered',sourceItemId='x',targets=['s1'])],questions=[],partSolutions={},
           sourceIntegrity=dict(profile='3.0' if version==5 else '2.9',required=True))
    return c,inv


class Symbols(unittest.TestCase):
    def test_loss_is_not_an_exact_match(self):
        for x,y in [('x²','x2'),('aᵀ','aT'),('A₁','A1'),('n!','n'),('10 20 30','1020 30'),
                    ('3 . 4','3.4'),('a≤b','a<b'),('A⁻¹','A−1'),('5%','5'),
                    ('a\tb','ab'),('[1 2; 3 4]','[1 23 4]'),('10⁻³','10−3')]:
            with self.subTest(x=x):
                raw=f'已知 {x}。'
                self.assertEqual(si.report_integrity(*sample(raw))['status'],'pass')
                r=si.report_integrity(*sample(raw,f'已知 {y}。'))
                self.assertEqual((r['status'],r['locatedSentences']),('fail',0))

    def test_reordered_and_duplicated_values_require_specific_review(self):
        for x,y,feature in [('1, 2, 2','2, 1','number'),('p!','p','math'),('x²','x2','math'),
                            ('5、6','5、6、7','number'),('2厘米','2毫米','unit')]:
            with self.subTest(x=x):
                obs=si.coverage29.observe(x,strict=True)[0]
                self.assertIn(feature,si.coverage29.differences(obs,y))

    def test_recheck_on_legacy_upgrade(self):
        line='排列个数为 n!。'
        c,inv=sample(line,'排列个数为 n。',version=4)
        old=inv['pageEvidence'][0]
        self.assertEqual(si.report_integrity(c,inv)['status'],'pass')
        fresh=si.upgrade_scan(old,line.encode(),{'s1':c['chapters'][0]['sections'][0]['blocks']})
        self.assertEqual((old['scanVersion'],fresh['scanVersion']),(4,5))
        self.assertFalse(fresh['paragraphs'][0]['passages'][0]['refs'])
        with self.assertRaises(ValueError):
            si.upgrade_scan(old,b'changed',{})

    def test_missing_or_changed_observation_never_passes(self):
        c,inv=sample('仅在 x² 大于零时取倒数。')
        ev=inv['pageEvidence'][0]
        self.assertNotIn('取倒数',str(ev))
        ev['paragraphs'][0]['sentences'][0]['features'].clear()
        self.assertIn('重新扫描',str(si.report_integrity(c,inv)['errors']))


TABLE=dict(type='table',columns=['项目','测量值（米）'],rows=[['甲','5'],['乙','6'],['丙','7']])
WEATHER=dict(type='table',columns=['日期','天气'],rows=[['周一','晴']])
CURVE=dict(type='diagram',caption='需求曲线',alt='向右下方倾斜',labels=[dict(x=0,y=0,text='需求曲线')],
           lines=[dict(points=[[0,10],[4,12],[6,25]])])
READINGS='表1 测量值为 5、6 和 7。'
DEMAND='图1 需求曲线向右下方倾斜。'


class VisualEvidence(unittest.TestCase):
    def bound(self,caption,block,spec):
        import visual30
        c,inv=sample(caption,visual=block)
        ev=inv['pageEvidence'][0]
        frag=ev['fragments'][0]
        v=frag['visual']=dict(targetId='s1',path=[1],locator='第 1 页标题正下方',source=copy.deepcopy(spec),
                              reviewer='测试审阅',evidence='按原图逐项核对数据位置和变化方向。')
        v['binding']=visual30.stamp(ev,frag,block)
        return c,inv

    def test_wrong_object_cannot_fulfil_a_visual(self):
        for caption,block in [(READINGS,WEATHER),(DEMAND,CURVE)]:
            r=si.report_integrity(*sample(caption,visual=block))
            self.assertEqual(r['status'],'fail')
            self.assertEqual(r['verifiedVisuals'],0)

    def test_grid_and_units(self):
        r=si.report_integrity(*self.bound(READINGS,TABLE,TABLE))
        self.assertEqual((r['status'],r['verifiedVisuals']),('pass',1),r)
        for other in [WEATHER,dict(TABLE,columns=['项目','测量值（厘米）']),dict(TABLE,rows=TABLE['rows'][::-1])]:
            r=si.report_integrity(*self.bound(READINGS,other,TABLE))
            self.assertEqual(r['status'],'fail',r)
        self.assertEqual(si.report_integrity(*self.bound(READINGS,WEATHER,WEATHER))['status'],'fail')

    def test_direction_all_segments_and_labels(self):
        spec=dict(type='diagram',labels=['需求曲线'],directions=['down'])
        self.assertEqual(si.report_integrity(*self.bound(DEMAND,CURVE,spec))['status'],'pass')
        for other in [dict(CURVE,lines=[dict(points=[[0,10],[4,9],[6,25]])]),
                      dict(CURVE,labels=[dict(text='供给曲线',x=0,y=0)])]:
            self.assertEqual(si.report_integrity(*self.bound(DEMAND,other,spec))['status'],'fail')
        up=dict(CURVE,lines=[dict(points=[[0,100],[20,1]])])
        self.assertEqual(si.report_integrity(*self.bound(DEMAND,up,dict(spec,directions=['up'])))['status'],'fail')

    def test_direct_raster_needs_a_visual_receipt(self):
        pic=dict(type='image',alt='扫描图',path='test.png',sha256='a'*64)
        c,i=self.bound('图1 分区图。',pic,dict(type='image',sha256=pic['sha256']))
        report=si.report_integrity(c,i)
        self.assertEqual((report['status'],report['manualVisuals']),('pass',1))
        c['chapters'][0]['sections'][0]['blocks'][1]['sha256']='e'*64
        self.assertEqual(si.report_integrity(c,i)['status'],'fail')

    def test_unlabelled_and_missing_declarations(self):
        c,i=sample('持续观察并记录。')
        p=i['pageEvidence'][0]['pages'][0]
        for count in [None,True,1]:
            p['visualCount']=count
            self.assertEqual(si.report_integrity(c,i)['status'],'fail')
