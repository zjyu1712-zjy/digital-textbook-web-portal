"""Source/answer counterexamples exercised against the 2.8 authored samples."""
import copy
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
import source_integrity as source


class Integrity28(unittest.TestCase):
    def setUp(self):
        read = lambda name: json.loads((ROOT/'examples'/name).read_text(encoding='utf-8'))
        self.book, self.inv = read('demo-course.json'), read('demo-inventory.json')
        # Recreate the exact v3 contract when the distributed demo is v4.
        # Additional synthetic exercises in the demo are not v2.8 source items.
        old_profile=self.book['sourceIntegrity']['profile']
        if old_profile in ('2.9','3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7'):
            self.book['sourceIntegrity']['profile']='2.8'
            self.book['questions']=[q for q in self.book['questions'] if q['origin']!='ai_supplement']
            rows=self.book['partSolutions']
            self.book['partSolutions']={q['id']:rows[q['id']] for q in self.book['questions']}
            blocks={s['id']:s['blocks'] for c in self.book['chapters'] for s in c['sections']}
            blocks.update({q['id']:q['prompt']+q['answer']['blocks'] for q in self.book['questions']})
            for ev in self.inv['pageEvidence']:
                self.assertEqual(ev['scanVersion'],{'2.9':4,'3.0':5,'3.1':6,'3.2':7,'3.3':8,'3.4':9,'3.5':10,'3.6':11,'3.7':12}[old_profile])
                ev['scanVersion']=3
                for p in ev['paragraphs']:
                    del p['sentences']
                    if p.get('targetId'):
                        del p['passages']
                        p['binding']=source.paragraph_fingerprint(p,blocks[p['targetId']])
                ev['scanDigest']=source._scan_digest(ev)
        self.ev = self.inv['pageEvidence'][0]
        self.q = next(q for q in self.book['questions'] if q['id']=='q1')
        self.row = self.book['partSolutions']['q1']['b']

    def report(self):
        return source.report_integrity(self.book,self.inv)

    def failed(self, reason):
        r=self.report()
        self.assertEqual(r['status'],'fail')
        self.assertIn(reason,str(r['errors']))
        return r

    def test_pages_and_answers(self):
        r=self.report()
        self.assertEqual(r['status'],'pass',r['errors'])
        self.assertEqual(r['profile'],'2.8')
        self.assertEqual(r['verifiedParts'],7)
        self.assertEqual(r['paragraphs'],r['mappedParagraphs']+r['excludedParagraphs'])
        self.assertGreater(r['mappedParagraphs'],10)

    def test_same_line_and_alternate_heads(self):
        for head in (' 练习2：','【练习2】','\n思考题2：','\n[练习2]','\n思考题：','\t练习２：'):
            with self.subTest(head=head):
                ev=source.scan_pages('s',('练习1：（1）一（2）二'+head+'（1）三').encode())
                self.assertEqual([r['parts'] for r in ev['candidates']],[[1,2],[1]])
                self.assertEqual(len(ev['paragraphs']),2)

    def test_no_invented_head_in_reference(self):
        ev=source.scan_pages('s','参见练习2的解析，图表见例1。\n题库2配套讲解：方法。'.encode())
        self.assertFalse(ev['candidates'])

    def test_added_ordinary_condition_is_not_covered_by_page(self):
        raw=(ROOT/'tests/fixtures/general-source.txt').read_bytes()
        ev=source.scan_pages('s1',raw+'\n若观察时间跨越午夜，另注明具体时刻。'.encode(),version=3)
        self.assertNotIn('午夜',str(ev))
        self.book['sources'][0]['sha256']=ev['sha256']
        for key in ['pages','candidates','paragraphs']:
            for new,old in zip(ev[key],self.ev[key]):
                new.update({k:v for k,v in old.items() if k not in new})
        ev['pages'][0]['itemIds']=self.ev['pages'][0]['itemIds']
        self.inv['pageEvidence'][0]=ev
        self.failed('原段')

    def test_digest_detects_removed_paragraph(self):
        self.ev['paragraphs'].pop()
        self.failed('重新扫描')

    def test_title_and_unrelated_target_cannot_count(self):
        p=next(p for p in self.ev['paragraphs'] if p.get('sourceItemId')=='i1')
        p['targetId']='q1'
        self.failed('原段')
        p.update(targetId='k1',blocks=[999])
        self.failed('原段')

    def test_one_word_answer_does_not_pass(self):
        a=self.q['answer']['blocks'][0]
        a['text']=a['text'].split('（2）')[0]+'（2）不能。'
        self.row['conclusion']['quote']='（2）不能。'
        self.row['requirements']['reason']={'block':0,'quote':'不能。'}
        self.row['reviewedDigest']=source.part_fingerprint(self.q,self.q['parts'][1],self.row)
        r=self.failed('理由')
        self.assertLess(r['verifiedParts'],r['parts'])

    def test_reason_obligation_cannot_be_dropped(self):
        del self.row['requirements']['reason']
        self.row['reviewedDigest']=source.part_fingerprint(self.q,self.q['parts'][1],self.row)
        self.failed('理由')

    def test_wrong_part_cannot_supply_a_reason(self):
        self.row['requirements']['reason']={'block':0,'quote':'样本代号、采集日期、观察者'}
        self.row['reviewedDigest']=source.part_fingerprint(self.q,self.q['parts'][1],self.row)
        self.failed('其他小问')

    def test_swap_body_even_with_same_numbering(self):
        self.q['answer']['blocks'][0]['text']='（1）不能。相邻记录不证明采集日期相同。（2）样本代号、采集日期、观察者。'
        for key,quote in [('a','（1）不能。'),('b','（2）样本代号、采集日期、观察者。')]:
            self.book['partSolutions']['q1'][key]['conclusion']['quote']=quote
        self.failed('逐问复核')

    def test_old_scan_cannot_claim_28(self):
        ev=source.scan_pages('s1',(ROOT/'tests/fixtures/general-source.txt').read_bytes(),version=2)
        self.inv['pageEvidence'][0]=ev
        self.failed('重新扫描')
