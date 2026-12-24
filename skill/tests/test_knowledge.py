"""Personal organization cannot substitute for evidence of teaching coverage."""
from pathlib import Path
import sys
import unittest
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import pipeline as p

class KnowledgeTests(unittest.TestCase):
    def setUp(self):
        home=Path(__file__).resolve().parents[1]/'examples'
        self.d=p.read(home/'demo-course.json')
        self.inv=p.read(home/'demo-inventory.json')
        self.d.pop('chapterChecks',None)
        self.s=self.d['chapters'][0]['sections'][0]
        self.points=self.d['studyPoints']['k1']

    def errors(self):
        return ' '.join(p.validate(self.d,self.inv))

    def test_duplicate_id(self):
        self.points[0]['id']='k1'
        self.assertIn('duplicate ID',self.errors())

    def test_old_names_not_reused(self):
        self.d['migrations']={'sectionAliases':{'label-fields':'k1'}}
        self.assertIn('reused old ID',self.errors())

    def test_alias_cycle(self):
        self.d['migrations']={'sectionAliases':{'x':'y','y':'x'}}
        self.assertIn('cycle',self.errors())

    def test_not_other_sections_work(self):
        self.points[0]['questionIds']=['q-mean']
        self.assertIn('point question mapping invalid',self.errors())

    def test_missing_section(self):
        self.d['studyPoints']['removed']=[]
        self.assertIn('invalid studyPoints',self.errors())

    def test_duplicate_anchor(self):
        for b in self.s['blocks']:b['anchorId']='same'
        self.assertIn('duplicate anchorId',self.errors())

    def test_invalid_anchor(self):
        self.s['blocks'][0]['anchorId']='javascript:alert("x")'
        self.assertIn('anchorId',self.errors())

    def test_cannot_replace_content(self):
        self.s['blocks']=[]
        self.assertIn('title without body',self.errors())

    def test_personal_map_is_not_content_and_triggers_ui_recheck(self):
        targets=['k1']
        old=p.review_fingerprint(self.d,self.inv,targets)
        binding=p.chapter_binding(self.d,self.inv,'ch1')
        before=p.checkpoint(self.d)
        self.points[0]['title']='核对缺失的标签字段'
        self.assertEqual(old,p.review_fingerprint(self.d,self.inv,targets))
        self.assertNotEqual(binding,p.chapter_binding(self.d,self.inv,'ch1'))
        self.assertEqual(p.changed(before,p.checkpoint(self.d)),['ch1'])
        self.assertFalse(self.errors())
