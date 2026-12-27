"""Matching cells by provenance rather than a convenient matching number."""
import copy,unittest
import test_sources30 as data
import visual30 as v

class Bound(unittest.TestCase):
    def setUp(self):
        self.b=copy.deepcopy(data.TABLE)
        self.b['columns'][1:] = ['第一次测量值（米）','第二次测量值（米）']
        for row,n in zip(self.b['rows'],['9','4','1']):row.append(n)
    def errors(self,caption,bindings=None):
        c,i=data.VisualEvidence().bound(caption,self.b,copy.deepcopy(self.b))
        ev=i['pageEvidence'][0]
        f=ev['fragments'][0]
        f['hint']=v.hint(caption,spatial=True,semantic=True,extended=True,precise=True,bound=True)
        f['visual']['relationReview']='原页指示此处描述第一次测量，第二次另列，首行五米。'
        if bindings is not None:f['visual']['tableBindings']=bindings
        f['visual']['binding']=v.stamp(ev,f,self.b)
        r=dict(profile='3.5',visuals=0,manualVisuals=0,verifiedVisuals=0)
        errors=[]
        v.check(ev,{1:{'x'}},{'x':['s1']},{'s1':c['chapters'][0]['sections'][0]['blocks']},
                set(),r,lambda msg,**kw:errors.append(msg))
        self.assertEqual(r['verifiedVisuals'],int(not errors))
        return errors
    def test_observation_identity(self):
        for value,ok in [('5米',True),('500厘米',True),('9米',False),('6米',False),('5千克',False)]:
            s='表1 第一次测量，甲的读数为'+value+'。'
            self.assertEqual(not self.errors(s),ok,s)
        self.assertFalse(self.errors('表1 第2次测量，甲的读数为9米。'))
        self.assertTrue(self.errors('表1 第三次测量，甲的读数为9米。'))
        self.assertTrue(self.errors('表1 第一次测量，甲的读数最高。'))
        self.assertFalse(self.errors('表1 第二次测量，甲的读数最高。'))
    def test_per_clause_and_ordered_series(self):
        self.assertFalse(self.errors('表1 第一次测量，甲的读数为5米，第二次测量，甲的读数为9米。'))
        self.assertTrue(self.errors('表1 第一次测量，甲的读数为5米，第二次测量，甲的读数为5米。'))
        self.assertFalse(self.errors('表1 第一次测量，甲、乙、丙的读数分别为5、6、7米。'))
        self.assertTrue(self.errors('表1 第一次测量，甲、乙、丙的读数分别为9、4、1米。'))
    def test_explicit_binding_required_for_ambiguity(self):
        s='表1 甲的读数为5米。'
        self.assertTrue(self.errors(s))
        ref=dict(origin='source',kind='reading',index=0,axis='column',position=1,header=self.b['columns'][1])
        self.assertFalse(self.errors(s,[ref]))
        for alt in [dict(position=2),dict(header='其他'),dict(position=True),dict(origin='caption'),dict(axis='row')]:
            self.assertTrue(self.errors(s,[{**ref,**alt}]))
        self.assertTrue(self.errors(s,[ref,ref]))
        self.assertTrue(self.errors('表1 第二次测量，甲的读数为5米。',[ref]))
    def test_caption_and_year(self):
        self.b['columns'][1:]=['2024年（米）','2025年（米）']
        self.b['caption']='2024年，甲的读数为9米。'
        self.assertTrue(self.errors('表1 核对记录。'))
        self.b['caption']='2024年，甲的读数为5米。'
        self.assertFalse(self.errors('表1 核对记录。'))

    def test_inline_selectors(self):
        for body in ('甲第一次测量的读数为','甲的第一次测量值为','甲第一次测量为','第一次测量，甲的读数为','甲的第一次测量为',
                     '甲第一次测量值为','甲在第一次测量中的读数为','甲的第1次测量的读数为','第1次测量，甲读数为'):
            with self.subTest(body=body):
                self.assertTrue(self.errors('表1 '+body+'9米。'))
                self.assertFalse(self.errors('表1 '+body+'5米。'))
    def test_row_and_header_for_transposed_values(self):
        self.b['columns']=['测次','甲','乙','丙']
        self.b['rows']=[['第一次','5米','6米','7米'],['第二次','9米','4米','1米']]
        self.assertFalse(self.errors('表1 第一次测量，甲的读数为5米。'))
        self.assertTrue(self.errors('表1 第一次测量，甲的读数为9米。'))
        ref=dict(origin='source',kind='extreme',index=0,axis='row',position=1,header='第二次')
        self.assertFalse(self.errors('表1 甲的读数最高。',[ref]))
        self.assertTrue(self.errors('表1 甲的读数最低。',[ref]))
    def test_prose_and_wrong_column_cannot_clear_a_conflict(self):
        self.b['columns'][1]='测量值（米）'
        self.assertTrue(self.errors('表1 第一次测量，甲的读数为9米。'))
        ref=dict(origin='source',kind='reading',index=0,axis='column',position=1,header=self.b['columns'][1])
        self.assertFalse(self.errors('表1 第一次测量，甲的读数为5米。',[ref]))
        self.assertTrue(self.errors('表1 第一次测量，甲的读数为9米。',[ref]))
        self.assertTrue(self.errors('表1 第一次测量，甲的读数为9米。',[{**ref,'position':2,'header':self.b['columns'][2]}]))
