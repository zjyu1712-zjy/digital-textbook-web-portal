"""Verify the additional reader never earns credit for text or courses not present."""
import copy
import sys
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
import pipeline
from deep_reading import fingerprints, validate


class DeepReading(unittest.TestCase):
    def setUp(self):
        self.book = pipeline.read(ROOT/'tests/fixtures/general.json')
        self.inv = pipeline.read(ROOT/'tests/fixtures/inventory.json')
        self.section = self.book['chapters'][0]['sections'][0]
        self.sid = self.section['id']
        self.guide = {'origin':'ai', 'title':'核对记录', 'sourceRefs':self.section['sourceRefs'][:1],
                      'layers':[{'kind':'intuition','text':'先看实物。'},
                                {'kind':'condition','text':'核对对象与单位。','tex':'n>0'}]}
        self.book['deepReading'] = {self.sid:self.guide}
        self.bind()

    def bind(self):
        for sid, token in fingerprints(self.book).items():
            self.book['deepReading'][sid]['review'] = {
                'reviewer':'test only', 'evidence':'fixture', 'fingerprint':token}

    def test_legacy_unchanged(self):
        old=copy.deepcopy(self.book)
        old.pop('deepReading')
        self.assertFalse(pipeline.validate(old, self.inv))
        self.assertFalse(pipeline.validate(self.book, self.inv))
        self.assertEqual(pipeline.active_learning.bindings(old), pipeline.active_learning.bindings(self.book))
        self.assertIn('n>0',pipeline.math_expressions(self.book))

    def test_no_coverage_substitution(self):
        self.section['blocks']=[]
        self.bind()
        self.assertIn(self.sid+': title without body',pipeline.validate(self.book, self.inv))

    def test_recheck_changed_text_and_source(self):
        self.guide['layers'][0]['text']='核对日期。'
        self.assertTrue(validate(self.book))
        self.bind()
        self.assertFalse(validate(self.book))
        self.section['blocks'].append({'type':'paragraph','text':'更改原文。'})
        self.assertTrue(validate(self.book))
        self.bind()
        self.guide['sourceRefs']=[{'sourceId':'unknown','locator':'1'}]
        self.bind()
        self.assertTrue(validate(self.book))

    def test_no_incomplete_escape(self):
        self.guide['review'].pop('evidence')
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaisesRegex(ValueError,'deepReading'):
                pipeline.build(self.book,self.inv,Path(tmp)/'bad.html',tmp,True)

    def test_reject_malformed_layers_and_links(self):
        for key,value in [('layers', []), ('layers',self.guide['layers']*2), ('layers',[None]),
                          ('layers',[{'kind':'why','text':' '}]), ('origin','official'),
                          ('links',[{'kind':'requires','sectionId':self.sid,'why':'循环'}]),
                          ('links',[{'kind':'related','sectionId':'absent','why':'无原文'}]),
                          ('links',[{'kind':'requires','sectionId':[],'why':'坏 ID'}]),
                          ('script','anything')]:
            with self.subTest(key=key):
                d=copy.deepcopy(self.book)
                d['deepReading'][self.sid][key]=value
                d['deepReading'][self.sid]['review']['fingerprint']=fingerprints(d)[self.sid]
                self.assertTrue(validate(d))

    def test_prerequisites_cycle_and_related_changes(self):
        peer=copy.deepcopy(self.section)
        peer['id']='later'
        self.book['chapters'][0]['sections'].append(peer)
        other=copy.deepcopy(self.guide)
        self.book['deepReading']['later']=other
        self.guide['links']=[dict(kind='requires',sectionId='later',why='先辨认观察对象。')]
        self.bind()
        self.assertFalse(validate(self.book))
        peer['title']='更新的名称'
        self.assertTrue(any(self.sid in e for e in validate(self.book)))
        other['links']=[dict(kind='requires',sectionId=self.sid,why='不应成环。')]
        self.bind()
        self.assertTrue(any('cycle' in e for e in validate(self.book)))

    def test_linked_requires_supported_widget(self):
        self.guide['explore']={'kind':'linked'}
        self.bind()
        self.assertTrue(validate(self.book))
        self.section['teaching']=dict(origin='ai',question='检验方向？',lead='试一次。',
             experiment={'kind':'basis','matrix':[[3,1],[0,2]]},
             story={'kind':'steps','title':'原来的矩阵','steps':[
                 {'title':'先看列','text':'取第一列。','why':'选底。'},
                 {'title':'再看高','text':'看第二列的纵坐标。','why':'底边水平。'}]})
        self.bind()
        self.assertFalse(pipeline.validate(self.book,self.inv))

    def test_invalid_observations(self):
        for values in ([],[True,2],[None,3],[2,5.5],[3,'0;alert()'],[0,-2],[1]*13):
            self.guide['explore']=dict(kind='missingMean',values=values,unit='米')
            self.bind()
            self.assertTrue(validate(self.book))
        self.guide['explore']=dict(kind='missingMean',values=[0,5,9],unit='米')
        self.bind()
        self.assertFalse(validate(self.book))

    def test_checkpoint_and_chapter_coverage(self):
        before=pipeline.checkpoint(self.book)
        cid=self.book['chapters'][0]['id']
        binding=pipeline.chapter_binding(self.book,self.inv,cid)
        self.guide['title']='不同的问题'
        self.bind()
        self.assertEqual(pipeline.changed(before,pipeline.checkpoint(self.book)),[cid])
        self.assertNotEqual(binding,pipeline.chapter_binding(self.book,self.inv,cid))

    def test_collapsed_math_and_rich_input(self):
        self.guide['layers'][0]['tex']=r'\notARealCommand'
        self.bind()
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/'out.html'
            with self.assertRaisesRegex(ValueError,'formula validation failed'):
                pipeline.build(self.book,self.inv,path,tmp)
            self.guide['layers'][0].update(tex='n=2',text='</script><script>throw 1</script>')
            self.bind()
            pipeline.build(self.book,self.inv,path,tmp)
            self.assertNotIn('<script>throw 1</script>',path.read_text(encoding='utf-8'))
            self.assertEqual(pipeline.inspect_html(path),[])
