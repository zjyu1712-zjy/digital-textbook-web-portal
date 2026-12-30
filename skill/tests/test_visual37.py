"""Physical dates must exist in the selected header. No lookup by measured value."""
import unittest
from unittest.mock import patch
import test_visual35 as old
import visual30 as v


class Date37(unittest.TestCase):
    def setUp(self):
        self.helper=old.Bound()
        self.helper.setUp()
        self.b=self.helper.b
        self.b['columns'][1:]=['2024年1月测量值（米）','2025年1月测量值（米）']

    def errors(self,caption,bindings=None):
        hint,check=v.hint,v.check
        def checked(ev,pages,targets,blocks,seen,result,issue):
            result['profile']='3.7'
            check(ev,pages,targets,blocks,seen,result,issue)
        def hints(line,**kw):
            kw.update(compound=True,dated=True)
            return hint(line,**kw)
        with patch.object(v,'check',checked),patch.object(v,'hint',hints):
            return self.helper.errors('表1 '+caption,bindings)

    def test_missing_month_and_caption(self):
        self.assertFalse(self.errors('2024年一月，甲的读数为5米。'))
        self.assertFalse(self.errors('2024年01月，甲的读数为500厘米。'))
        for text in ('2024年2月，甲的读数为5米。','2024年2月，甲的读数最低。','2024年二月，甲、乙、丙的读数依次为5、6、7米。'):
            self.assertTrue(self.errors(text),text)
        self.b['caption']='2024年2月，甲的读数为5米。'
        self.assertTrue(self.errors('测量数据。'))

    def test_binding_and_column_order(self):
        self.b['columns'][1:]=['2024年2月测量值（米）','2024年1月测量值（米）']
        caption='2024年1月，甲的读数为9米。'
        ref=dict(origin='source',kind='reading',axis='column',position=1,index=0,header=self.b['columns'][1])
        self.assertFalse(self.errors(caption))
        self.assertTrue(self.errors(caption.replace('9米','5米'),[ref]))
        self.b['rows'][0][2]='5'
        self.assertTrue(self.errors(caption.replace('9米','5米'),[ref]))
        self.assertFalse(self.errors(caption.replace('9米','5米')))
        self.assertTrue(self.errors('2024年，甲的读数为5米。'))

    def test_day_round_and_iso(self):
        self.b['columns'][1:]=['2024年2月29日第1次测量值（米）','2024年2月29日第2次测量值（米）']
        self.assertFalse(self.errors('2024年2月29日，第一次测量，甲的读数为5米。'))
        self.assertTrue(self.errors('2024年2月28日第一次测量，甲的读数为5米。'))
        self.assertFalse(self.errors('2024-02-29 第二次测量，甲的读数为9米。'))
        self.assertTrue(self.errors('2024-02-28 第二次测量，甲的读数为9米。'))
        self.assertTrue(self.errors('2024年2月29日，甲的读数为5米。'))
        self.b['columns'][1]='2023年2月29日第1次测量值（米）'
        self.assertTrue(self.errors('2023年2月29日第一次测量，甲的读数为5米。'))

    def test_transpose_and_qualifier_reset(self):
        self.b['columns']=['日期','甲','乙','丙']
        self.b['rows']=[['2024-12-31','5米','6米','7米'],['2025年1月1日','9米','4米','1米']]
        self.assertFalse(self.errors('2024年12月31日，甲的读数为5米，2025年1月1日，甲的读数为9米。'))
        self.assertTrue(self.errors('2024年12月30日，甲的读数为5米。'))
        self.assertTrue(self.errors('2025年1月1日，甲的读数最低。'))
        self.assertFalse(self.errors('2025年1月1日，甲的读数最高。'))

    def test_range_not_silently_reduced_to_endpoint(self):
        self.assertTrue(self.errors('2024年1月至2025年1月，甲的读数为9米。'))
        self.assertTrue(self.errors('2024年1—2月，甲的读数为5米。'))

    def test_temporal_scope_and_index_basis(self):
        self.b['columns'][1:]=['2024年1月同比测量值（米）','2024年1月环比测量值（米）']
        self.assertFalse(self.errors('2024年1月同比，甲的读数为5米。'))
        self.assertTrue(self.errors('2024年1月环比，甲的读数为5米。'))
        self.assertFalse(self.errors('2024年1月同比，甲的读数为5米，环比，甲的读数为9米。'))
        self.assertTrue(self.errors('2024年1月至2月，甲的读数最低。'))

    def test_date_hint_and_legacy(self):
        import source_integrity
        source='表1 2024年1月2日，甲的读数为5米。'
        def scan(version):
            return source_integrity.scan_pages('x',source.encode(),version=version)['fragments'][0]['hint']
        self.assertEqual(scan(12)['locations36']['reading'],[{'year':2024,'month':1,'day':2}])
        self.assertNotIn('month',scan(11)['locations36']['reading'][0])

    def test_large_decimal_readings_are_not_calendar_labels(self):
        self.b['rows'][0][1]='1234.50'
        self.assertFalse(self.errors('2024年1月，甲的读数为1234.50米。'))
        self.assertTrue(self.errors('2024年2月，甲的读数为1234.50米。'))

    def test_dated_columns_and_same_month(self):
        self.b['columns'][1:]=['2024年第一季度1月测量值（米）','2024年01月第二次测量值（米）']
        self.assertFalse(self.errors('2024年第一季度1月，甲的读数为5米。'))
        self.assertTrue(self.errors('2024年第二季度1月，甲的读数为5米。'))
        self.assertFalse(self.errors('2024年01月第二次测量，甲的读数为9米。'))
