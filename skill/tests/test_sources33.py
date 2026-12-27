"""Self-authored v8 boundary, exclusion and obligation regressions."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import test_sources32 as old

si = old.si
ROOT = Path(__file__).resolve().parents[1]


def scan(text):
    return si.scan_pages('synthetic',text.encode(),version=8)


def synthetic(text, count=None):
    with patch.object(old,'scan',scan):
        b,i=old.fixture(text) if count is None else old.solve(text,count)
    b['sourceIntegrity']['profile']='3.3'
    return b,i,i['pageEvidence'][0]


def candidate(raw):
    return scan(raw)['candidates'][0]


def demands(raw):
    return [set(l['requirements']) for l in candidate(raw)['leaves']]


STEM='练习1 已知甲乙。（1）求甲。（2）求乙。'
CHAIN='习题1：应客户要求，企业已售出200件产品。\f单价为10元。\n求销售收入。'
MIXED='综合题1：（1）(a)求均值；(b)求方差。（2）(a)求均值；(b)求方差。'


class Exclusions(unittest.TestCase):
    def test_short_statement_cannot_disappear(self):
        for content in ('实践是检验真理的唯一标准。','边际消费倾向是新增消费与新增收入的比率。','动量守恒。'):
            b,i,ev=synthetic('原理。\n'+content)
            self.assertEqual(si.report_integrity(b,i)['status'],'pass')
            old.exclude(ev['paragraphs'][1])
            b['chapters'][0]['sections'][0]['blocks'].pop()
            r=si.report_integrity(b,i)
            self.assertEqual((r['status'],r['highRiskExclusions']),('fail',1))
            self.assertNotIn(content,json.dumps(ev,ensure_ascii=False))
            p=ev['paragraphs'][1]
            p['exclusionReview']='本行确为页眉，原页中已经完成核实。'
            p['exclusionDigest']=si.exclusion_fingerprint(ev,p)
            self.assertEqual(si.report_integrity(b,i)['status'],'fail')

    def test_repeated_running_header_requires_review_and_position(self):
        b,i,e=synthetic('会计学\n借贷方向。\f会计学\n期末余额。')
        for index in [0,2]:
            row=e['paragraphs'][index]
            old.exclude(row)
            row['exclusionReview']='两张物理页首行均为教材题名，下一行才开始本节内容。'
            row['exclusionDigest']=si.exclusion_fingerprint(e,row)
        self.assertEqual(si.report_integrity(b,i)['errors'],[])
        row['classification']='footer'
        row['exclusionDigest']=si.exclusion_fingerprint(e,row)
        self.assertEqual(si.report_integrity(b,i)['status'],'fail')

    def test_upgrade_keeps_old_scan_and_clears_receipts(self):
        ev=old.scan('本节标题')
        old.exclude(ev['paragraphs'][0])
        ev['paragraphs'][0].update(exclusionReview='旧核对意见不可复用',exclusionDigest='stale')
        b=si.upgrade_scan(ev,'本节标题'.encode(),{})
        self.assertEqual((ev['scanVersion'],b['scanVersion']),(7,8))
        self.assertNotIn('exclusionReview',b['paragraphs'][0])
        self.assertNotIn('exclusionDigest',b['paragraphs'][0])

    def test_explicit_cli_v8(self):
        with tempfile.TemporaryDirectory() as td:
            dest=Path(td)/'out.json'
            subprocess.run([sys.executable,'-B',str(ROOT/'scripts/source_integrity.py'),'--source-id','s',
                            '--text',str(ROOT/'tests/fixtures/general-source.txt'),'--count','1','--scan-version','8','--out',str(dest)],check=True,capture_output=True)
            self.assertEqual(json.loads(dest.read_text(encoding='utf8'))['scanVersion'],8)


class Boundaries(unittest.TestCase):
    def test_nouns_are_not_commands(self):
        for stem in ['应客户要求，企业已售出200件产品。','某商品需求量为200件。','按客户约定，企业已售出200件产品。']:
            ev=scan('习题1：'+stem+'\f单价为10元。\n求销售收入。')
            self.assertEqual(ev['candidates'][0]['lastPage'],2)
            self.assertEqual(len(ev['boundaries']),1)
        self.assertEqual(old.scan(CHAIN)['boundaries'],[])

    def test_followups_must_map_to_same_question(self):
        b,i,ev=synthetic(CHAIN,1)
        c=ev['candidates'][0]
        c['checkedReason']='第二页补充单价，问题在下一行。'
        self.assertFalse(si.report_integrity(b,i)['errors'])
        p=ev['paragraphs'][-1]
        old.exclude(p)
        p.update(classification='metadata',exclusionReview='对照封面与题目，确认仅为版本信息。')
        p['exclusionDigest']=si.exclusion_fingerprint(ev,p)
        self.assertIn('续题',str(si.report_integrity(b,i)['errors']))

    def test_multiple_pages_and_clear_termination(self):
        chain=CHAIN.replace('单价为10元。','本页还列出如下附加资料。\f单价为10元。')
        self.assertEqual(candidate(chain)['lastPage'],3)
        self.assertEqual(len(scan(chain)['boundaries']),2)
        for tail in ['习题2：求甲。','答案：2000元。','第三章 新知识']:
            self.assertFalse(scan('习题1：求乙。\f'+tail)['boundaries'])


class Parts(unittest.TestCase):
    def test_nested_letter_order_and_binding(self):
        b,i,e=synthetic(MIXED,4)
        c=e['candidates'][0]
        self.assertEqual([(r['parent'],r.get('child')) for r in c['leaves']],[(1,1),(1,2),(2,1),(2,2)])
        self.assertEqual(c['parts'],[1,2,1,2])
        c.update(checkedReason='每个父项内分别计算两个不同的样本统计量。',leafIds=['p0','p1','p2','p3'])
        self.assertFalse(si.report_integrity(b,i)['errors'])
        c['leafIds'].reverse()
        self.assertIn('leafIds',str(si.report_integrity(b,i)['errors']))

    def test_parent_action_is_preserved(self):
        s='习题1：（1）先求总数并说明理由。再算：(a)甲；(b)乙。（2）求丙。'
        self.assertEqual(demands(s),[{'reason'},set(),set(),set()])

    def test_three_levels_and_groups(self):
        raw='综合题1：甲组（一）（1）(a)求甲。(b)求乙。（2）求丙。乙组（一）（1）(a)求丁。(b)求戊。'
        rows=candidate(raw)['leaves']
        self.assertEqual([(r['group'],r['path']) for r in rows],[(1,[1,1,1]),(1,[1,1,2]),(1,[1,2]),(2,[1,1,1]),(2,[1,1,2])])

    def test_letter_in_formula_is_not_a_heading(self):
        self.assertEqual(candidate('题库1：f(a)=0。（1）求和。（2）利用（1）的结果说明理由。')['parts'],[1,2])

    def test_common_commands_and_exception(self):
        for phrase in ['两个小问均需写出计算过程。','两问都需写出计算过程。','两小题均须写出计算过程。','各问均须写出计算过程。','两小问都要写出计算过程。']:
            self.assertEqual(demands(STEM+phrase),[{'calculation'}]*2)
        self.assertEqual(demands(STEM+'两小题均须注明单位。第二问无需注明单位。'),[{'unit'},set()])
        self.assertEqual(demands(MIXED+'各问须写出计算过程。'),[{'calculation'}]*4)

    def test_list_of_targets_does_not_start_a_question(self):
        ev=scan(STEM+'第1、2问均须说明理由。')
        self.assertEqual(len(ev['candidates']),1)
        self.assertEqual(demands(STEM+'第1、2问均须说明理由。'),[{'reason'}]*2)
        self.assertEqual(demands(STEM+'第1问、第2问均须说明理由。'),[{'reason'}]*2)
        self.assertEqual(demands(STEM+'第1、2问结果分别保留一位和两位小数。'),[{'precision'}]*2)

    def test_nested_scope_and_waiver(self):
        self.assertEqual(demands(MIXED+'各问均须说明理由，第二问无需说明理由。'),
                         [{'reason'},{'reason'},set(),set()])
        self.assertEqual(demands(MIXED+'第二问须注明单位。'),[set(),set(),{'unit'},{'unit'}])

    def test_precision_for_each_question(self):
        for tail in ('结果分别保留两位、三位小数。','两小题结果分别保留2、3位小数。'):
            rows=candidate(STEM+tail)['leaves']
            self.assertEqual([r['requirements'] for r in rows],[['precision']]*2)
            self.assertEqual([r['decimalPlaces'] for r in rows],[2,3])
        self.assertTrue(candidate(STEM+'结果分别保留两位、三位、四位小数。')['warnings'])

    def test_significant_figures_and_decimal_places(self):
        rows=candidate(STEM+'两问结果分别保留2位和3位有效数字。')['leaves']
        self.assertEqual([r['requirements'] for r in rows],[['precision']]*2)
        self.assertTrue(all('decimalPlaces' not in r for r in rows))
        rows=candidate(STEM+'结果分别保留两位小数。')['leaves']
        self.assertEqual([r['decimalPlaces'] for r in rows],[2,2])

    def test_math_block_preserves_decimal_places(self):
        b,i,e=synthetic(STEM+'结果分别保留两位、三位小数。',2)
        q=b['questions'][0]
        for n,part in enumerate(q['parts']):
            row=b['partSolutions']['s1'][part['id']]
            q['answer']['blocks'][n]=dict(type='math',tex='3.'+'0'*(n+2))
            del row['conclusion']['quote']
            row['requirements']['precision']=row['conclusion']
            row['reviewedDigest']=si.part_fingerprint(q,part,row)
        self.assertEqual(si.report_integrity(b,i)['errors'],[])

    def test_numeric_final_does_not_supply_steps(self):
        b,i,e=synthetic(STEM+'两问均须写出计算过程。',2)
        q=b['questions'][0]
        part=q['parts'][0]
        row=b['partSolutions']['s1'][part['id']]
        q['answer']['blocks'][0]['text']=row['conclusion']['quote']='答案为 3.00'
        row['requirements']['calculation']=row['conclusion']
        row['reviewedDigest']=si.part_fingerprint(q,part,row)
        self.assertIn('计算过程不能',str(si.report_integrity(b,i)['errors']))

    def test_precision_and_reason_remain_local(self):
        s=STEM+'两问均须写出计算过程，结果分别保留两位和三位小数，并解释第二问的实际意义。'
        self.assertEqual(demands(s),[{'calculation','precision'},{'calculation','precision','interpretation'}])

    def test_rewording_must_not_hide_wrong_precision(self):
        b,i,e=synthetic(STEM+'结果分别保留两位、三位小数。',2)
        q=b['questions'][0]
        q['prompt'].append(old.paragraph('只需写出最终值。'))
        for n,part in enumerate(q['parts']):
            row=b['partSolutions']['s1'][part['id']]
            quote='答案为 3.'+'0'*(n+2)
            q['answer']['blocks'][n]['text']=quote
            row['conclusion']['quote']=quote
            row['requirements']['precision']=row['conclusion']
            row['reviewedDigest']=si.part_fingerprint(q,part,row)
        self.assertFalse(si.report_integrity(b,i)['errors'])
        q['answer']['blocks'][1]['text']=row['conclusion']['quote']='答案为 3.00'
        row['reviewedDigest']=si.part_fingerprint(q,part,row)
        self.assertIn('精度',str(si.report_integrity(b,i)['errors']))
