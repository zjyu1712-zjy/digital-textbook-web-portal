"""Review both the source caption and the rebuilt one against the same grid."""
import unittest
from unittest.mock import patch
import test_visual35 as old
import visual30 as v


class Compound36(unittest.TestCase):
    def setUp(self):
        self.helper=old.Bound()
        self.helper.setUp()
        self.b=self.helper.b

    def errors(self,caption,bindings=None):
        hint,check=v.hint,v.check
        def checked(ev,pages,targets,blocks,seen,result,issue):
            result['profile']='3.6'
            check(ev,pages,targets,blocks,seen,result,issue)
        def hints(line,**kw):
            kw['compound']=True
            return hint(line,**kw)
        with patch.object(v,'check',checked),patch.object(v,'hint',hints):
            return self.helper.errors('表1 '+caption,bindings)

    def test_paraphrases(self):
        for name in ['读数','测量结果','实测值','观测结果','观测数值','测量值','实测数据']:
            with self.subTest(name=name):
                self.assertFalse(self.errors('第一次测量，甲的'+name+'为500厘米。'))
                self.assertTrue(self.errors('第一次测量，甲的'+name+'为9米。'))
        self.assertTrue(self.errors('甲第一次测量结果为9米。'))
        self.assertFalse(self.errors('甲第一次测量结果为5米。'))
        self.assertTrue(self.errors('第一次测量，甲的测量结果最高。'))
        self.assertTrue(self.errors('第一次测量，甲、乙、丙的测量结果依次为9、4、1米。'))

    def test_qualifiers(self):
        self.b['columns'][1:]=['2024年第一次测量值（米）','2025年第一次测量值（米）']
        s='2024年第一次测量，甲的读数为5米。'
        ref=dict(origin='source',kind='reading',axis='column',index=0,position=1,header=self.b['columns'][1])
        self.assertFalse(self.errors(s,[ref]))
        self.assertFalse(self.errors(s))
        self.assertTrue(self.errors(s.replace('5米','9米')))
        self.assertTrue(self.errors(s.replace('2024','2025'),[ref]))
        self.assertTrue(self.errors(s.replace('第一次','第二次'),[ref]))
        self.assertTrue(self.errors(s.replace('2024年','')))
        self.assertFalse(self.errors('2024年第一次测量，甲的读数为5米。2025年第一次测量，甲的读数为9米。'))

    def test_transpose_and_quarter(self):
        self.b['columns']=['时期','甲','乙','丙']
        self.b['rows']=[['2023年第一季度','5米','6米','7米'],['2023年第二季度','9米','4米','1米']]
        self.assertFalse(self.errors('2023年第二季度，甲的实测值为9米。'))
        self.assertTrue(self.errors('2023年第二季度，甲的实测值为5米。'))
        self.assertTrue(self.errors('2023年第一季度，甲的实测值最高。'))
        self.assertFalse(self.errors('2023年第二季度，甲的实测值最高。'))

    def test_unresolved_numbers_and_caption(self):
        for s in ['第一次测量，甲的测量结果约有9米。','第二次测量，甲的读数为9英尺。','第二次测量，甲的读数为9.1至9.5米。']:
            self.assertTrue(self.errors(s),s)
        self.assertFalse(self.errors('实验数据汇总。'))
        self.b['caption']='第一次测量，甲的测量结果为9米。'
        self.assertTrue(self.errors('实验数据汇总。'))

    def test_continuation_preserves_year_not_previous_round(self):
        self.b['columns'][1:]=['2024年第一次测量值（米）','2024年第二次测量值（米）']
        self.b['columns'].append('2025年第二次测量值（米）')
        for row,n in zip(self.b['rows'],['4','3','2']):row.append(n)
        self.assertFalse(self.errors('2024年第一次测量，甲的读数为5米，第二次测量，甲的读数为9米。'))
        self.assertTrue(self.errors('2024年第一次测量，甲的读数为5米，第二次测量，甲的读数为4米。'))
        self.assertTrue(self.errors('2024年第一次测量，甲的读数为5米。第二次测量，甲的读数为9米。'))

    def test_unresolved_alias_and_value_without_owner(self):
        for phrase in ['甲的结果为9米','甲的测试值为9米','测量结果为5米','甲的读数为5米至6米','甲的测量结果为9英尺']:
            self.assertTrue(self.errors('第一次测量，'+phrase+'。'),phrase)

    def test_inline_context_in_either_orientation(self):
        self.b['columns'][1:]=['2024年第一次测量值（米）','2025年第一次测量值（米）']
        for prefix in ['甲在2024年第一次测量中的读数为','甲2024年第一次测量值为','甲的2024年第一次测量结果为',
                       '甲在2024年第一次测量为','2024年第一次测量，甲的读数为']:
            with self.subTest(prefix=prefix):
                self.assertFalse(self.errors(prefix+'5米。'))
                self.assertTrue(self.errors(prefix+'9米。'))

    def test_other_series_and_units(self):
        self.assertTrue(self.errors('第一次测量，甲、乙、丙的读数依次为5、6、7英尺。'))
        self.assertTrue(self.errors('第一次测量，甲的读数为5米、6米。'))
        self.assertFalse(self.errors('第一次测量，甲、乙、丙的读数依次为500、600、700厘米。'))

    def test_single_data_column_may_have_an_unlabelled_sequence(self):
        self.b.update(columns=['记录','观测值（毫米）'],rows=[['A','800'],['B','1000']])
        self.assertFalse(self.errors('读数为 800、1000。'))
        self.assertTrue(self.errors('读数为 800、900。'))
        self.assertTrue(self.errors('读数为 1000、800。'))
        self.assertFalse(self.errors('读数为 80、100厘米。'))
        self.assertTrue(self.errors('读数为 80、100米。'))

    def test_different_claim_types_share_one_scope_timeline(self):
        self.assertFalse(self.errors('第一次测量，甲的读数为5米，第二次测量，甲的读数最高。'))
        self.assertFalse(self.errors('第一次测量，甲的读数为5米，第二次测量，甲、乙、丙的测量结果依次为9、4、1米。'))
        self.assertTrue(self.errors('第一次测量，甲的读数为5米，第二次测量，甲的读数最低。'))
        self.assertTrue(self.errors('第一次、第二次测量，甲的读数为9米。'))

    def test_old_scan_remains_unchanged(self):
        import source_integrity
        raw='表1 2024年第一次测量，甲的测量结果为5米。'.encode()
        def hint(version):
            return source_integrity.scan_pages('s',raw,version=version)['fragments'][0]['hint']
        self.assertEqual(hint(10),{})
        self.assertEqual(hint(11)['locations36']['reading'],[{'year':2024,'round':1}])
