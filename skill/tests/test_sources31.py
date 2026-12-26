"""Adversarial source alignment and page seams. All data authored for these tests."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import source_integrity as si

GROUPS='甲组数据如下。样本均值为 12。乙组数据如下。样本均值为 18。'
REPEAT='第一次试验。未观察到沉淀。第二次试验。未观察到沉淀。'
STEM='习题 1：某批次生产 100 件，'
TAIL='其中 4 件不合格。求合格率。'


def scan(raw,version=6):
    return si.scan_pages('s',raw.encode(),version=version)


def mapped(raw,body=None):
    ev=scan(raw)
    blocks=[dict(type='paragraph',text=body or raw)]
    for page in ev['pages']:
        page.update(itemIds=['x'],visualCount=0)
    for p in ev['paragraphs']:
        p.update(sourceItemId='x',targetId='s1',blocks=[0])
        p['passages']=si.coverage29.propose(p,blocks)
        p['binding']=si.paragraph_fingerprint(p,blocks)
    inv=dict(items=[dict(id='x',sourceId='s')],pageEvidence=[ev])
    book=dict(chapters=[dict(sections=[dict(id='s1',blocks=blocks)])],sources=[dict(id='s',sha256=ev['sha256'])],
              coverage=[dict(status='covered',sourceItemId='x',targets=['s1'])],questions=[],partSolutions={},
              sourceIntegrity=dict(profile='3.1',required=True))
    return book,inv


class Alignment31(unittest.TestCase):
    def test_group_assignment(self):
        self.assertEqual(si.report_integrity(*mapped(GROUPS))['status'],'pass')
        d=si.report_integrity(*mapped(GROUPS,GROUPS.replace('12','*').replace('18','12').replace('*','18')))
        self.assertIn('顺序',str(d['errors']))
        self.assertLess(d['locatedSentences'],4)

    def test_intentional_reorder_requires_review(self):
        book,inv=mapped('甲组 12。乙组 18。','乙组 18。甲组 12。')
        p=inv['pageEvidence'][0]['paragraphs'][0]
        r=p['passages'][1]
        r['orderReview']='乙组提前，甲组仍为十二，乙组仍为十八。'
        blocks=book['chapters'][0]['sections'][0]['blocks']
        p['binding']=si.paragraph_fingerprint(p,blocks)
        self.assertEqual(si.report_integrity(book,inv)['status'],'fail')
        r['audited']=si.coverage29.reviewed_stamp(p['sentences'][1],r)
        p['binding']=si.paragraph_fingerprint(p,blocks)
        self.assertEqual(si.report_integrity(book,inv)['status'],'pass')

    def test_preserve_every_occurrence(self):
        book,inv=mapped(REPEAT)
        d=si.report_integrity(book,inv)
        self.assertEqual((d['status'],d['locatedSentences']),('pass',4))
        p=inv['pageEvidence'][0]['paragraphs'][0]
        self.assertNotEqual(p['passages'][1],p['passages'][3])
        p['passages'][3]=p['passages'][1]
        p['binding']=si.paragraph_fingerprint(p,book['chapters'][0]['sections'][0]['blocks'])
        self.assertIn('共用',str(si.report_integrity(book,inv)['errors']))
        self.assertEqual(si.report_integrity(*mapped(REPEAT,REPEAT[:-8]))['status'],'fail')

    def test_across_paragraphs_and_pages(self):
        d=si.report_integrity(*mapped('甲组。\n均值 12。\f乙组。\n均值 18。','甲组。均值 18。乙组。均值 12。'))
        self.assertIn('顺序',str(d['errors']))
        d=si.report_integrity(*mapped('甲组。\n无沉淀。\f乙组。\n无沉淀。','甲组。无沉淀。乙组。'))
        self.assertIn('共用',str(d['errors']))

    def test_pair_repeat_across_pages(self):
        source='甲组。\n无沉淀。\f乙组。\n无沉淀。'
        book,inv=mapped(source,'甲组。无沉淀。乙组。无沉淀。')
        blocks=book['chapters'][0]['sections'][0]['blocks']
        rows=inv['pageEvidence'][0]['paragraphs']
        for p,passages in zip(rows,si.coverage29.propose_group(rows,blocks)):
            p['passages']=passages
            p['binding']=si.paragraph_fingerprint(p,blocks)
        self.assertEqual(si.report_integrity(book,inv)['status'],'pass')
        with self.assertRaises(ValueError):
            si.coverage29.propose_group(rows[::-1],blocks)
        legacy=scan(source,5)
        for row in legacy['paragraphs']:
            row.update(targetId='s1',sourceItemId='x',blocks=[0])
        fresh=si.upgrade_scan(legacy,source.encode(),{'s1':blocks})
        self.assertEqual(fresh['paragraphs'],rows)

    def test_unchanged_source_upgrade_does_not_clone_approvals(self):
        old=scan(REPEAT,5)
        old['pages'][0]['visualCount']=0
        fresh=si.upgrade_scan(old,REPEAT.encode(),{})
        self.assertEqual((fresh['scanVersion'],old['scanVersion']),(6,5))
        self.assertNotIn('visualCount',fresh['pages'][0])
        with self.assertRaises(ValueError):
            si.upgrade_scan(old,GROUPS.encode(),{})


class Boundaries31(unittest.TestCase):
    def test_inferred_and_explicit_continuations(self):
        self.assertEqual(scan(STEM+'\f'+TAIL,5)['candidates'][0]['lastPage'],1)
        for sep in ['\f','\f\n第 2 页\n','\f（续上页）']:
            ev=scan(STEM+sep+TAIL)
            candidate=ev['candidates'][0]
            self.assertEqual(candidate['lastPage'],2)
            if '续' not in sep:
                self.assertTrue(candidate['warnings'])
        self.assertEqual(scan('习题 1：求和。\f习题 2：求积。')['candidates'][0]['lastPage'],1)
        self.assertEqual(scan('习题 1：求和。\f答案：20。')['candidates'][0]['lastPage'],1)
        self.assertEqual(scan('习题 1：给定数据。\f其中首个数据缺失，\f求有效个数。')['candidates'][0]['lastPage'],3)

    def test_required_second_page_maps_to_same_question(self):
        b,i=mapped(STEM+'\f'+TAIL,STEM+'。'+TAIL)
        e=i['pageEvidence'][0]
        c=e['candidates'][0]
        c.update(sourceItemId='x',questionId='s1')
        blocks=b['chapters'][0]['sections'][0]['blocks']
        x=dict(type='paragraph',text='合格的有96件，合格率为96%。')
        b['chapters']=[]
        p=dict(id='a',fields=[])
        q=dict(id='s1',parts=[p],sourceRefs=[dict(sourceId='s')],prompt=blocks,
               answer=dict(provenance='ai',status='ready',blocks=[x]))
        b['questions']=[q]
        quote={'block':0,'quote':'合格率为96%'}
        r=dict(provenance='ai',status='ready',blocks=[0],conclusion=quote,requirements=dict(result=quote),
               reviewNote='原件给出总数和不合格件数，应相减求合格数。')
        r['reviewedDigest']=si.part_fingerprint(q,p,r)
        b['partSolutions']={'s1':{'a':r}}
        i['items'][0]['expectedParts']=['a']
        self.assertIn('跨页',str(si.report_integrity(b,i)['errors']))
        c['checkedReason']='题干跨页完整，次页补充不合格件数。'
        self.assertEqual(si.report_integrity(b,i)['status'],'pass')
        tail=e['paragraphs'][1]
        for k in ('targetId','sourceItemId','binding','blocks','passages'):
            del tail[k]
        tail.update(classification='header',excludedReason='误当作页眉')
        self.assertIn('续题原段',str(si.report_integrity(b,i)['errors']))

    def test_non_question_seams_and_review(self):
        for text in ['证明：因为 a=b，\f所以 a−b=0。','表1 项目与占比\n甲 12\f乙 18','x = a +\f b。','图1 产量变化。\f图中横轴为时间。']:
            ev=scan(text)
            self.assertTrue(ev['boundaries'],text)
            self.assertNotIn('横轴',json.dumps(ev,ensure_ascii=False))
            ev['boundaries'].clear()
            self.assertNotEqual(ev['scanDigest'],si._scan_digest(ev))
        book,inv=mapped('已知 a=2，\f故 a+1=3。','已知 a=2，。故 a+1=3。')
        self.assertIn('跨页',str(si.report_integrity(book,inv)['errors']))
        inv['pageEvidence'][0]['boundaries'][0]['review']='两页保留了相同的 a 值和加一推论。'
        self.assertEqual(si.report_integrity(book,inv)['status'],'pass')

    def test_columns_and_ocr(self):
        for text in ['甲栏练习内容。\t乙栏例题内容。','习题1：求和。    习题2：求积。','所得数值为 1O5 毫米。']:
            ev=scan(text)
            self.assertTrue(ev['pages'][0]['layoutWarnings'])
        b,i=mapped('所得数值为 1O5 毫米。')
        self.assertIn('版面',str(si.report_integrity(b,i)['errors']))
        i['pageEvidence'][0]['pages'][0]['layoutReview']='核实原件保留字母 O，并在成书另标疑误。'
        self.assertEqual(si.report_integrity(b,i)['status'],'pass')
        self.assertEqual(scan('无法辨识\ufffd')['pages'][0]['state'],'pending')

    def test_cli_v6(self):
        with tempfile.TemporaryDirectory() as t:
            path=Path(t)/'scan.json'
            subprocess.run([sys.executable,'-B',str(ROOT/'scripts/source_integrity.py'),'--source-id','s',
                            '--text',str(ROOT/'tests/fixtures/general-source.txt'),'--count','1','--scan-version','6','--out',str(path)],
                           capture_output=True,check=True)
            self.assertEqual(json.loads(path.read_text(encoding='utf-8'))['scanVersion'],6)
