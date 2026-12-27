"""Physical pages, semantic exclusions and scoped answer evidence. No personal inputs."""
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import test_sources33 as legacy
from test_sources33 import si, old, MIXED, STEM, ROOT


def scan(text):
    return si.scan_pages('synthetic',text.encode(),version=9)


def synth(text,count=None):
    with patch.object(old,'scan',scan):
        b,i=old.fixture(text) if count is None else old.solve(text,count)
    b['sourceIntegrity']['profile']='3.4'
    return b,i,i['pageEvidence'][0]


def first(text):
    return scan(text)['candidates'][0]


def measures(text,values,edited=None):
    b,i,e=synth(text,len(values))
    q=b['questions'][0]
    if edited:
        q['prompt'][0]['text']=edited
    for n,part in enumerate(q['parts']):
        row=b['partSolutions']['s1'][part['id']]
        q['answer']['blocks'][n]=dict(type='math',tex=values[n])
        del row['conclusion']['quote']
        row['requirements']['precision']=row['conclusion']
        row['reviewedDigest']=si.part_fingerprint(q,part,row)
    return si.report_integrity(b,i)


def omitted(line):
    b,i,e=synth(line+'\n基于样本选择方法。\f'+line+'\n解释抽样结果。')
    blocks=b['chapters'][0]['sections'][0]['blocks']
    blocks[:]=[blocks[1],blocks[3]]
    for index in [0,2]:
        p=e['paragraphs'][index]
        old.exclude(p)
        p.update(exclusionReview='两张物理页页首均为书名，正文自第二行开始。')
        p['exclusionDigest']=si.exclusion_fingerprint(e,p)
    for n,k in enumerate([1,3]):
        p=e['paragraphs'][k]
        p['blocks']=[n]
        p['passages']=si.coverage29.propose(p,blocks)
        p['binding']=si.paragraph_fingerprint(p,blocks)
    return si.report_integrity(b,i)


class Sources34(unittest.TestCase):
    def test_repeated_text_is_not_automatically_furniture(self):
        self.assertEqual(omitted('统计学原理')['status'],'pass')
        for s in ('仅当总体方差已知时才适用。','此处只适用于总体方差已知的情形。','实践是检验真理的唯一标准。','边际成本是新增一件产品的成本。','例外：无有效样本时不能计算。'):
            with self.subTest(s=s):
                self.assertIn('教学',str(omitted(s)['errors']))
                self.assertNotIn(s,json.dumps(scan(s),ensure_ascii=False))

    def test_default_cli_and_upgrade(self):
        with tempfile.TemporaryDirectory() as td:
            dest=Path(td)/'out.json'
            subprocess.run([sys.executable,'-B',str(ROOT/'scripts/source_integrity.py'),'--source-id','s',
                            '--text',str(ROOT/'tests/fixtures/general-source.txt'),'--count','1','--scan-version','9','--out',str(dest)],check=True,capture_output=True)
            self.assertEqual(json.loads(dest.read_text(encoding='utf8'))['scanVersion'],9)
        b,i,ev=legacy.synthetic('课程名称。\n仅当成本不变时适用。')
        new=si.upgrade_scan(ev,'课程名称。\n仅当成本不变时适用。'.encode(),{'s1':b['chapters'][0]['sections'][0]['blocks']})
        self.assertEqual((ev['scanVersion'],new['scanVersion']),(8,9))
        self.assertEqual(si.report_integrity(b,i)['status'],'pass')
        b['sourceIntegrity']['profile']='3.4'
        self.assertIn('版本 9',str(si.report_integrity(b,i)['errors']))

    def test_prove_or_solution(self):
        for prefix in ('证明','试证明','请证明'):
            ev=scan('习题1 已知 f(x)=x²。\f'+prefix+'：（1）f 连续。（2）f 可导。')
            q=ev['candidates'][0]
            self.assertEqual((q['parts'],q['lastPage']),([1,2],2))
            self.assertTrue(ev['boundaries'])
            self.assertEqual([p['requirements'] for p in q['leaves']],[['proof']]*2)
        for tail in ['证明：由定义可知……','参考答案：略。','2.3 条件与结论']:
            self.assertEqual(first('例1 求证函数连续。\f'+tail)['lastPage'],1)

    def test_decimal_data_and_late_task(self):
        ev=scan('习题1 已记录以下样本。\f3.14  4.5  5.0\f计算平均数。')
        self.assertEqual(first('例1 以下列出样本。\f3.14  4.5  5.0\n求平均值。')['lastPage'],2)
        self.assertEqual(ev['candidates'][0]['lastPage'],3)
        self.assertEqual([r['to'][0] for r in ev['boundaries']],[2,3])
        self.assertEqual(first('例1 求均值。\f3.14 线性回归')['lastPage'],1)

    def test_independent_parent_demand(self):
        self.assertEqual(first('习题1（1）求甲。（2）求乙。')['parts'],[1,2])
        for s in ('再分别求','再求','然后依次计算'):
            c=first('习题1：（1）先求总数，'+s+'：(a)甲的占比；(b)乙的占比。（2）求丙的占比。')
            self.assertEqual([r['path'] for r in c['leaves']],[[1],[1,1],[1,2],[2]])
            self.assertTrue(c['leaves'][0]['parentTask'])
        self.assertEqual(first('习题1：（1）分别求：(a)甲；(b)乙。')['parts'],[1,2])

    def test_addressed_child_is_not_another_part(self):
        for clause in ['只要求第（1）问的(b)说明理由。','第（1）问的第(b)小问说明理由。','仅第1问中（b）须说明理由。']:
            q=first(MIXED+clause)
            self.assertFalse(q.get('instructionRisk'))
            self.assertEqual([r['requirements'] for r in q['leaves']],[[],['reason'],[],[]])
        self.assertTrue(first(MIXED+'只要求第（1）问的(c)说明理由。').get('instructionRisk'))

    def test_nested_result_and_second_requirement(self):
        q=first(MIXED+'第（1）问的(b)的结果保留3位小数，同时注明单位。')
        self.assertEqual([r['requirements'] for r in q['leaves']],[[],['precision','unit'],[],[]])
        self.assertEqual(q['leaves'][1]['decimalPlaces'],3)

    def test_grouped_scopes_and_dependency(self):
        stem='综合题1：甲组（1）(a)求甲；(b)求乙。乙组（1）(a)求丙；(b)求丁。'
        self.assertTrue(first(stem+'第（1）问的(b)说明理由。').get('instructionRisk'))
        q=first(stem+'只要求甲组第（1）问的(b)说明理由。')
        self.assertEqual([r['requirements'] for r in q['leaves']],[[],['reason'],[],[]])
        q=first(MIXED.replace('求方差','利用第（1）问的(a)求方差'))
        self.assertEqual(q['parts'],[1,2,1,2])

    def test_significant_figures_not_decimal_places(self):
        raw=STEM+'两问结果分别保留2位和3位有效数字。'
        self.assertEqual([r['significantFigures'] for r in first(raw)['leaves']],[2,3])
        for values in [('0.030','0.0300'),('1.2e5','1.20E-7'),(r'3.0\times 10^{2}',r'3.00 \times 10^{-2}')]:
            self.assertEqual(measures(raw,values)['errors'],[])
        self.assertIn('有效数字',str(measures(raw,['1.2345','2.3456'])['errors']))
        self.assertIn('原页精度',str(measures(raw,['0.0300','0.030'],STEM)['errors']))

    def test_nearest_hundredth(self):
        raw=STEM+'结果分别精确到百分位和千分位。'
        self.assertEqual([r['decimalPlaces'] for r in first(raw)['leaves']],[2,3])
        for tail in ['各问精确到百分位。','各问精确到0.01。','各问均保留两位小数。']:
            self.assertEqual(measures(STEM+tail,['1.20','0.03'])['errors'],[])
            self.assertIn('精度',str(measures(STEM+tail,['1.2','0.03'])['errors']))

    def test_specific_method_and_semantic_response(self):
        b,i,e=synth('习题1 用消元法求解方程组，并结合材料说明实际意义。',1)
        q=b['questions'][0]
        row=b['partSolutions']['s1']['p0']
        for name in ('interpretation','material','method'):
            row['requirements'][name]=row['conclusion']
        row['reviewedDigest']=si.part_fingerprint(q,q['parts'][0],row)
        r=si.report_integrity(b,i)
        self.assertIn('方法',str(r['errors']))
        self.assertIn('材料',str(r['errors']))

    def test_shared_named_method_and_local_yes_no(self):
        # A question about a requirement is not itself another mandatory command.
        for intro in ('按逐步比较法完成清单','按照分类统计法填写表格','采用比较法列出清单','用消元法作答'):
            text=('例1：'+intro+'。\n（1）先求总数，再分别列出\f(a)甲类。(b)乙类。'
                  '（2）分别写出(a)应保留的项目。(b)是否需要登记。\n仅第（2）问的(b)须说明理由。')
            candidate=first(text)
            self.assertFalse(candidate.get('instructionRisk'))
            self.assertEqual([r['requirements'] for r in candidate['leaves']],
                             [['method']]*4+[['method','reason']])
        for query,expected in [('按照舞台管理办法，是否需要遮幕？',[]),
                               ('是否需要使用逐项勾销法，说明理由。',['reason']),
                               ('能否用消元法求解，说明理由。',['reason']),
                               ('请使用消元法，说明理由。',['method','reason']),
                               ('按逐项勾销法完成清单，并判断是否需要登记。',['method'])]:
            candidate=first('例1 '+query)
            self.assertFalse(candidate.get('instructionRisk'))
            self.assertEqual(candidate['requirements'],expected)
        self.assertTrue(first('习题1：是否需要登记？还须另行编码。').get('instructionRisk'))

    def test_no_bare_counts_as_justification(self):
        import sources34
        for name in ('method','calculation'):
            for count in ('4张','2 本','答案为3台。','6次','12个','7份'):
                self.assertTrue(sources34.evidence_issue(name,count))
            self.assertFalse(sources34.evidence_issue(name,'先扣除已使用的四本，剩余 9 − 4 = 5 本。'))
