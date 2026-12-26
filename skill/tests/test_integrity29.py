"""Adversarial cases for the new profile. No student or textbook data."""
from pathlib import Path
import copy
import json
import sys
import unittest
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
import source_integrity as si


def para(text):
    return {'type':'paragraph', 'text':text}


class Scopes(unittest.TestCase):
    def needed(self, text, n):
        part = {'label':'填写答案', 'fields':[{'label':'填写答案'}]}
        q = {'prompt':[para(x) for x in text.split('\n')], 'parts':[part]*2}
        return si.part_obligations(q,part,n)

    def test_preamble_does_not_drop_reason(self):
        stem='阅读题目并作答。（1）求值。（2）说明理由。'
        self.assertEqual(self.needed(stem,2),{'reason','result'})
        self.assertEqual(self.needed(stem,1),{'result'})

    def test_both_prefix_and_final_demands(self):
        stem='以下各问均须列出计算过程。\n（1）求值。\n（2）说明理由。\n各问均需解释结果的经济含义。'
        self.assertEqual(self.needed(stem,1),{'calculation','interpretation','result'})
        self.assertEqual(self.needed(stem,2),{'calculation','interpretation','reason','result'})

    def test_formula_not_ordinal_or_proof(self):
        for text in ['已知 f(x)=x。\n第一问：求值。\n第二问：证明。', '已知 f(x)=x。① 求值。② 证明。',
                     '给定条件 (a) 求值 (b) 证明。','阅读后，(1) 求值。(2) 证明。']:
            with self.subTest(text=text):
                self.assertNotIn('proof',self.needed(text,1))
                self.assertIn('proof',self.needed(text,2))

    def test_unnumbered_common_requirement(self):
        self.assertIn('calculation',self.needed('根据材料回答以下两问，均列出计算过程。',1))
        self.assertIn('calculation',self.needed('根据材料回答以下两问，均列出计算过程。',2))

    def test_split_list_and_negated_demand(self):
        part={'label':'填写答案','fields':[]}
        q={'parts':[part,part],'prompt':[para('阅读材料后回答。'),
           {'type':'list','items':['（1）无需说明理由。','（2）写出依据。']},
           para('各小问均须注明单位。')]}
        self.assertEqual(si.part_obligations(q,part,1),{'result','unit'})
        self.assertEqual(si.part_obligations(q,part,2),{'result','unit','reason'})

    def test_current_mixed_part_keeps_reason_and_comparison(self):
        d=json.loads((ROOT/'examples/demo-course.json').read_text(encoding='utf-8'))
        i=json.loads((ROOT/'examples/demo-inventory.json').read_text(encoding='utf-8'))
        q=next(q for q in d['questions'] if q['id']=='q-mixed')
        row=d['partSolutions'][q['id']]['c']
        self.assertEqual(si.report_integrity(d,i)['status'],'pass')
        q['parts'][2]['fields'][0]['label']='填写答案'
        del row['requirements']['reason']
        row['reviewedDigest']=si.part_fingerprint(q,q['parts'][2],row)
        r=si.report_integrity(d,i)
        self.assertIn('q-mixed/c 缺少题意要求的理由',str(r['errors']))
        self.assertLess(r['verifiedParts'],r['parts'])

    def test_header_before_wrong_claim(self):
        text='参考答案。（1）必须代回核对。（2）不足以认定。'
        quote='必须代回核对'
        row={'blocks':[0],'conclusion':{'block':0,'quote':quote}}
        self.assertIn('其他小问',si._conclusion(row,[para(text)],2,{},True,True) or '')

class Passages(unittest.TestCase):
    def setUp(self):
        self.line='若观察时间跨越午夜，另注明具体时刻。'
        self.ev=si.scan_pages('s',self.line.encode(),version=4)
        self.p=self.ev['paragraphs'][0]
        self.p.update(sourceItemId='x',targetId='s1',blocks=[0])
        self.doc={'chapters':[{'sections':[{'id':'s1'}]}]}
        self.anchors=si.coverage29

    def verify(self,text):
        return self.anchors.Verifier(self.doc).verify(self.p,[para(text)],
             dict(sentences=0,locatedSentences=0,reviewedParaphrases=0))

    def test_scan_never_serializes_original(self):
        self.assertNotIn('午夜',json.dumps(self.ev,ensure_ascii=False))
        self.assertIn('condition',self.p['sentences'][0]['features'])
        before=self.ev['scanDigest']
        self.p['sentences'][0]['features'].clear()
        self.assertNotEqual(before,si._scan_digest(self.ev))

    def test_exact_passage_then_one_word_missing(self):
        self.p['passages']=self.anchors.propose(self.p,[para(self.line)])
        self.assertFalse(self.verify(self.line))
        self.assertTrue(self.verify(self.line.replace('午夜','中午')))
        self.assertTrue(self.verify(self.line.replace('若','')))

    def test_unchanged_v3_checksum_required_before_upgrade(self):
        old=si.scan_pages('s',self.line.encode(),version=3)
        old['paragraphs'][0].update(sourceItemId='x',targetId='s1',blocks=[0])
        content={'s1':[para(self.line)]}
        upgraded=si.upgrade_scan(old,self.line.encode(),content)
        self.assertEqual(upgraded['scanVersion'],4)
        self.assertEqual(old['scanVersion'],3)
        self.assertTrue(upgraded['paragraphs'][0]['passages'][0]['refs'])
        with self.assertRaises(ValueError):
            si.upgrade_scan(old,self.line.replace('若','').encode(),content)

    def test_unrelated_same_block_is_not_a_second_claim(self):
        old='观察时记录日期。'
        content=[para(old)]
        p={'targetId':'s1','sentences':self.anchors.observe(old),'blocks':[0]}
        p['passages']=self.anchors.propose(p,content)
        v=self.anchors.Verifier(self.doc)
        stats=dict(sentences=0,locatedSentences=0,reviewedParaphrases=0)
        self.assertEqual(v.verify(p,content,stats),[])
        self.p['passages']=copy.deepcopy(p['passages'])
        self.assertIn('合并依据',str(v.verify(self.p,content,stats)))
        self.p['passages'][0]['sharedReason']='两段内容都属于时间记录。'
        self.p['passages'][0]['review']='两段内容都属于时间记录。'
        self.assertIn('条件',str(v.verify(self.p,content,stats)))
        self.assertEqual(stats['locatedSentences'],1)

    def test_numbers_negation_and_units_in_missing_warning(self):
        for source,losses in [('不能超过15分钟。',['negative','number','unit']),
                              ('仅当数据完整且单位相同时成立。',['condition']),
                              ('至少 3 人，不一定相同。',['condition','number','negative']),
                              ('平均值为−2毫米。',['number','unit'])]:
            self.p['sentences']=self.anchors.observe(source)
            blob='可以取2'
            row={'refs':[self.anchors.anchor(0,blob)],'review':'这是刻意遗漏要素的测试。'}
            self.p['passages']=[row]
            missing=self.anchors.differences(self.p['sentences'][0],blob)
            self.assertTrue(set(losses)<=set(missing),missing)
            self.assertIn('对读',str(self.verify(blob)))

    def test_confirmed_paraphrase_must_be_bound(self):
        blob='跨日观察须另外记下时刻。'
        row={'refs':[self.anchors.anchor(0,blob)],'review':'跨日表示观察跨过午夜，须记下时刻。'}
        self.p['passages']=[row]
        self.assertIn('条件',str(self.verify(blob)))
        row['differences']={'condition':'跨日观察对应原文跨越午夜的前提。'}
        self.assertIn('审阅',str(self.verify(blob)))
        row['audited']=self.anchors.reviewed_stamp(self.p['sentences'][0],row)
        self.assertFalse(self.verify(blob))
        row['review']+='改动'
        self.assertIn('审阅',str(self.verify(blob)))

    def test_repeated_location_must_be_specific(self):
        txt=self.line+self.line
        self.assertEqual(self.anchors.propose(self.p,[para(txt)]),[{'refs':[]}])
        with self.assertRaises(ValueError):
            self.anchors.anchor(0,txt,self.line)
        self.p['passages']=[dict(refs=[self.anchors.anchor(0,txt,self.line,len(self.line))])]
        self.assertFalse(self.verify(txt))
        self.p['passages'][0]['refs'][0]['start']=-1
        self.assertTrue(self.verify(txt))

    def test_29_requires_nonlegacy_observation(self):
        c={'sourceIntegrity':{'required':True,'profile':'2.9'},
            'sources':[{'id':'s','sha256':self.ev['sha256']}],'chapters':[],
            'coverage':[],'partSolutions':{},'questions':[]}
        inv={'items':[],'pageEvidence':[si.scan_pages('s',self.line.encode(),version=3)]}
        self.assertIn('重新扫描',str(si.report_integrity(c,inv)['errors']))

    def test_body_literal_only_no_proof_for_another_sentence(self):
        c={'sourceIntegrity':{'required':True,'profile':'2.9'},
           'sources':[{'id':'s','sha256':self.ev['sha256']}],
           'chapters':[{'sections':[{'id':'s1','blocks':[para(self.line)]}]}],
           'coverage':[{'status':'covered','sourceItemId':'x','targets':['s1']}],
           'partSolutions':{},'questions':[]}
        self.ev['pages'][0]['itemIds']=['x']
        inv={'items':[{'sourceId':'s','id':'x'}],'pageEvidence':[self.ev]}
        blocks=c['chapters'][0]['sections'][0]['blocks']
        self.p['binding']=si.paragraph_fingerprint(self.p,blocks)
        self.assertIn('原句',str(si.report_integrity(c,inv)['errors']))
        self.p['passages']=self.anchors.propose(self.p,blocks)
        self.p['binding']=si.paragraph_fingerprint(self.p,blocks)
        self.assertEqual(si.report_integrity(c,inv)['status'],'pass')
        blocks[0]['text']='记录具体时刻。'
        self.p['binding']=si.paragraph_fingerprint(self.p,blocks)
        result=si.report_integrity(c,inv)
        self.assertEqual(result['status'],'fail')
        self.assertEqual(result['locatedSentences'],0)
        self.assertEqual(result['mappedParagraphs'],0)
