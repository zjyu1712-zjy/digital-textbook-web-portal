"""Compare actual bound graphics under profile 3.3, including negative controls."""
import copy
import unittest
import test_visual31 as old
import test_sources30 as fixtures
import visual30 as v


class Caption33(unittest.TestCase):
    def setUp(self):
        base = old.Spatial()
        base.setUp()
        self.block, self.spec = base.b, base.spec

    def errors(self, caption, note=None):
        course, inv = fixtures.VisualEvidence().bound(caption, self.block, self.spec)
        ev = inv['pageEvidence'][0]
        f = ev['fragments'][0]
        opts = dict(spatial=True, semantic=True, extended=True)
        f['hint'] = v.hint(caption, **opts)
        if note:
            f['visual']['relationReview'] = note
        f['visual']['binding'] = v.stamp(ev, f, self.block)
        report = dict(profile='3.3', visuals=0, manualVisuals=0, verifiedVisuals=0)
        errors = []
        v.check(ev, {1:{'x'}}, {'x':['s1']}, {'s1':course['chapters'][0]['sections'][0]['blocks']},
                set(), report, lambda msg, **kw:errors.append(msg))
        self.assertEqual(report['verifiedVisuals'], int(not errors))
        return errors

    def test_location_and_intersection(self):
        for claim in ['D1 比 D0 更靠左', 'D0 与 D1 相交', 'D0 和 D1 垂直', 'D0 与 D1 不平行']:
            with self.subTest(claim=claim):
                self.assertTrue(self.errors('图1 '+claim))
        for claim in ['D1 比 D0 更靠右', 'D0 与 D1 不相交', 'D0、D1 互相平行', 'D₀ 向右平移至 D₁']:
            with self.subTest(claim=claim):
                self.assertFalse(self.errors('图1 '+claim))

    def test_translation_is_stronger_than_displacement(self):
        self.spec['points'][1][0][0]=self.block['lines'][1]['points'][0][0]=100
        self.assertFalse(self.errors('图1 D0 右移至 D1。'))
        self.assertTrue(self.errors('图1 D0 向右平移至 D1。'))
        self.assertTrue(self.errors('图1 D0 与 D1 平行。'))
        self.block['alt']='D1比D0更靠左'
        self.assertTrue(self.errors('图1 需求曲线。'))

    def test_crossing_and_unknown_label(self):
        self.spec['points'][1][0][0]=self.block['lines'][1]['points'][0][0]=30
        self.assertFalse(self.errors('图1 D0 与 D1 相交。'))
        self.assertTrue(self.errors('图1 D0 与 D1 不相交。'))
        self.assertTrue(self.errors('图1 D0 与 D1 平行。'))
        self.assertTrue(self.errors('图1 D0 与 D9 相交。'))

    def test_units_and_order(self):
        self.block=copy.deepcopy(fixtures.TABLE)
        self.spec=copy.deepcopy(self.block)
        for seq in ['5 米、7 米、6 米','5 米、5 米、7 米','5、7、6 米','5 千克、6 千克、7 千克']:
            with self.subTest(seq=seq):
                self.assertTrue(self.errors('表1 甲、乙、丙的读数分别为 '+seq+'。'))
        self.assertFalse(self.errors('表1 甲、乙、丙的读数分别为 5 米、6 米、7 米。'))
        self.block['caption']='表中数据依次为5米、7米、6米。'
        self.assertTrue(self.errors('表1 甲、乙、丙的读数分别为 5 米、6 米、7 米。'))

    def test_order_binds_labels(self):
        self.block=self.spec=copy.deepcopy(fixtures.TABLE)
        self.assertTrue(self.errors('表1 甲、丙、乙的读数分别为 5、6、7 米。'))
        self.assertFalse(self.errors('表1 甲、乙、丙的读数分别为 5、6、7 米。'))
