"""Source v7 cases use only authored prompts, never learners' material."""
import copy
import json
from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'scripts'))
import source_integrity as si


def scan(text):
    return si.scan_pages('synthetic',text.encode(),version=7)


def paragraph(text):
    return {'type':'paragraph','text':text}


def fixture(text):
    ev=scan(text)
    lines=text.replace('\f','\n').splitlines()
    blocks=[paragraph(v) for v in lines]
    for page in ev['pages']:
        page.update(itemIds=['source'],visualCount=0)
    for n,p in enumerate(ev['paragraphs']):
        p.update(sourceItemId='source',targetId='s1',blocks=[n])
        p['passages']=si.coverage29.propose(p,blocks)
        p['binding']=si.paragraph_fingerprint(p,blocks)
    inv=dict(items=[dict(id='source',sourceId='synthetic')],pageEvidence=[ev])
    book=dict(chapters=[dict(sections=[dict(id='s1',blocks=blocks)])],
              sources=[dict(id='synthetic',sha256=ev['sha256'])],
              coverage=[dict(status='covered',sourceItemId='source',targets=['s1'])],
              questions=[],partSolutions={},sourceIntegrity=dict(profile='3.2',required=True))
    return book,inv


def exclude(row):
    for key in ('binding','passages','sourceItemId','targetId','blocks'):
        row.pop(key,None)
    row.update(classification='header',excludedReason='页眉')


def solve(text,count):
    book,inv=fixture(text)
    candidate=inv['pageEvidence'][0]['candidates'][0]
    candidate.update(sourceItemId='source',questionId='s1')
    parts=[dict(id='p'+str(i),fields=[{'label':'填写数值'}]) for i in range(count)]
    inv['items'][0]['expectedParts']=[part['id'] for part in parts]
    answers=[paragraph('本问的数值为 '+str(i)) for i in range(count)]
    q=dict(id='s1',parts=parts,sourceRefs=[dict(sourceId='synthetic')],prompt=book.pop('chapters')[0]['sections'][0]['blocks'],
           answer=dict(provenance='ai',status='ready',blocks=answers))
    book.update(questions=[q],chapters=[],partSolutions={'s1':{}})
    for i,p in enumerate(parts):
        con={'block':i,'quote':answers[i]['text']}
        row=dict(provenance='ai',status='ready',blocks=[i],conclusion=con,requirements=dict(result=con),
                 reviewNote='此处为测试定位所用的合成内容。')
        row['reviewedDigest']=si.part_fingerprint(q,p,row)
        book['partSolutions']['s1'][p['id']]=row
    return book,inv


GROUP='习题 1：甲组（1）算均值。（2）算方差。乙组（1）算均值。（2）算方差。'
SPLIT='习题 1：已知某企业收入为 100 万元。\f成本为 80 万元。利润是多少？'


class Omission32(unittest.TestCase):
    def test_invalid_exclusions_and_stale_reclassification(self):
        for raw in ['本公式仅当分母不为零时成立。','x²=y+z','适用于100万元以下的业务。','注：另查凭证。','试给出反例。']:
            with self.subTest(raw=raw):
                b,i=fixture('总则。\n'+raw)
                ev=i['pageEvidence'][0]
                p=ev['paragraphs'][1]
                exclude(p)
                for frag in ev['fragments']:
                    frag.update(excludedReason='页眉')
                r=si.report_integrity(b,i)
                self.assertEqual(r['status'],'fail')
                self.assertGreater(r['highRiskExclusions'],0)
                self.assertIn('排除',str(r['errors']))
                self.assertGreater(r['excludedSentences'],0)
        b,i=fixture('总则。\n第 12 页')
        ev=i['pageEvidence'][0]
        p=ev['paragraphs'][1]
        exclude(p)
        p['exclusionReview']='原页页眉只有书页序号，正文已另行按段对读。'
        p['exclusionDigest']=si.exclusion_fingerprint(ev,p)
        r=si.report_integrity(b,i)
        self.assertFalse(r['errors'])
        self.assertEqual((r['reviewedExclusions'],r['excludedSentences']),(1,1))
        p['classification']='layout'
        self.assertIn('排除',str(si.report_integrity(b,i)['errors']))

    def test_question_and_paragraph_both_excluded(self):
        b,i=fixture('总则。\n习题 1：求 2 + 3 的结果。')
        ev=i['pageEvidence'][0]
        exclude(ev['paragraphs'][1])
        c=ev['candidates'][0]
        c['excludedReason']='页眉'
        r=si.report_integrity(b,i)
        self.assertEqual(r['highRiskExclusions'],2)
        self.assertEqual((r['status'],r['mappedCandidates']),('fail',0))
        self.assertNotIn('求 2',json.dumps(ev,ensure_ascii=False))

    def test_upgrade_does_not_transfer_approvals(self):
        text='第 8 页'.encode()
        old=si.scan_pages('s',text,version=6)
        p=old['paragraphs'][0]
        exclude(p)
        p.update(exclusionReview='第八页经过核对确为页码。',exclusionDigest='invalid')
        fresh=si.upgrade_scan(old,text,{})
        self.assertEqual((old['scanVersion'],fresh['scanVersion']),(6,7))
        self.assertNotIn('exclusionReview',fresh['paragraphs'][0])
        self.assertNotIn('exclusionDigest',fresh['paragraphs'][0])
        self.assertTrue(fresh['paragraphs'][0]['risks'])
        with self.assertRaises(ValueError):
            si.upgrade_scan(old,b'changed',{})


class Structures32(unittest.TestCase):
    def test_full_stop_then_costs(self):
        b,i=solve(SPLIT,1)
        e=i['pageEvidence'][0]
        c=e['candidates'][0]
        self.assertEqual(c['lastPage'],2)
        self.assertEqual(len(e['boundaries']),1)
        self.assertIn('跨页',str(si.report_integrity(b,i)['errors']))
        c['checkedReason']='第一页列收入，第二页列成本及利润问题。'
        self.assertFalse(si.report_integrity(b,i)['errors'])
        exclude(e['paragraphs'][1])
        self.assertIn('续题原段',str(si.report_integrity(b,i)['errors']))
        for end in ('习题 2：求积。','答案：20。','第三章 新的知识'):
            self.assertFalse(scan('习题 1：求和。\f'+end)['boundaries'])

    def test_multicolumn_group_ownership(self):
        for raw in ['习题1：月初银行存款为100元。\t本期支付20元。计算期末余额。',
                    '习题1：甲组（1）算均值。（2）算方差。    乙组（1）算均值。（2）算方差。']:
            ev=scan(raw)
            self.assertTrue(ev['pages'][0]['layoutWarnings'])
            self.assertTrue(ev['pages'][0]['columnBreaks'])
            ev['pages'][0]['columnBreaks'].clear()
            self.assertNotEqual(ev['scanDigest'],si._scan_digest(ev))

    def test_grouped_and_nested_parts(self):
        for raw in (GROUP,GROUP.replace('甲组','甲企业').replace('乙组','乙企业'),
                    GROUP.replace('乙组','\f乙组'),GROUP.replace('甲组','').replace('乙组','')):
            with self.subTest(raw=raw):
                e=scan(raw)
                c=e['candidates'][0]
                self.assertEqual(c['parts'],[1,2,1,2])
                self.assertEqual([(l['group'],l['parent']) for l in c['leaves']],[(1,1),(1,2),(2,1),(2,2)])
                c['leaves'].pop()
                self.assertNotEqual(si._scan_digest(e),e['scanDigest'])
        c=scan('综合题1：甲组（1）①甲。②乙。（2）丙。乙组（1）①丁。②戊。（2）己。')['candidates'][0]
        self.assertEqual(len(c['leaves']),6)
        self.assertEqual([l.get('child') for l in c['leaves']],[1,2,None,1,2,None])

    def test_missing_group_and_swapped_order(self):
        b,i=solve(GROUP,2)
        self.assertIn('小问',str(si.report_integrity(b,i)['errors']))
        b,i=solve(GROUP,4)
        c=i['pageEvidence'][0]['candidates'][0]
        self.assertIn('leafIds',str(si.report_integrity(b,i)['errors']))
        c.update(checkedReason='甲组两项在前，乙组两项在后，每组分别求均值及方差。',
                 leafIds=['p0','p1','p2','p3'])
        r=si.report_integrity(b,i)
        self.assertFalse(r['errors'],r)
        self.assertEqual((r['sourceLeaves'],r['mappedLeaves']),(4,4))
        c['leafIds'][1:3]=['p2','p1']
        self.assertIn('leafIds',str(si.report_integrity(b,i)['errors']))

    def test_dependencies_and_equations_are_not_extra_questions(self):
        c=scan('习题1：已知 f(x)=x。（1）求值。（2）根据第（1）问的结果说明理由。第（2）问须代回原方程验证。')['candidates'][0]
        self.assertEqual(c['parts'],[1,2])


class Instructions32(unittest.TestCase):
    stem='（1）解方程 x+2=4。（2）解方程 3x=6。（3）解方程 2x−5=1。'

    def obligations(self,tail,text=None,count=3):
        q={'parts':[dict(fields=[]) for x in range(count)],'prompt':[paragraph((text or self.stem)+tail)]}
        return [si.part_obligations(q,p,n)-{'result'} for n,p in enumerate(q['parts'],1)]

    def test_common_paraphrases(self):
        self.assertEqual(self.obligations('第一问须代回原方程验证。第2问须举反例。'),
                         [{'check'},{'counterexample'},set()])
        self.assertEqual(self.obligations('各小问的答案均须四舍五入到小数点后两位。'),
                         [{'precision'}]*3)
        self.assertEqual(self.obligations('各问均须代回原方程验证，第二问不必代回原方程验证。'),
                         [{'check'},set(),{'check'}])
        self.assertEqual(self.obligations('第2问须说明第一问结果的经济含义。'),
                         [set(),{'interpretation'},set()])
        self.assertEqual(self.obligations('前三问须分别用两种方法求解并比较优缺点。'),
                         [{'method','comparison'}]*3)

    def test_grouped_local_and_shared_commands(self):
        text=GROUP.replace('均值。','均值并举反例。',1).replace('乙组（1）算均值。','乙组（1）算均值并说明理由。')
        self.assertEqual(self.obligations('各小问均须注明单位。',text,4),
                         [{'counterexample','unit'},{'unit'},{'reason','unit'},{'unit'}])

    def test_unknown_mandatory_instruction_pending(self):
        with self.assertRaisesRegex(ValueError,'指令'):
            self.obligations('第2问须按附录专用范式处理。')

    def test_evidence_must_say_more_than_verification_or_example(self):
        for command,key,bad,good in [('举反例','counterexample','举反例略','取 x=0 时原式无意义，命题不成立。'),
                                      ('代回原方程验证','check','代回原方程验证','代入得到 2×3−5=1，左右相等。'),
                                      ('四舍五入到小数点后两位','precision','3.1','3.10')]:
            q=dict(id='q',parts=[dict(fields=[])],prompt=[paragraph('求解并须'+command+'。')])
            con=dict(block=0,quote='答案为3。')
            row=dict(blocks=[0],conclusion=con,reviewNote='测试专用的核查说明。',requirements={'result':con})
            def problems(value):
                q['answer']={'blocks':[paragraph('答案为3。'+value)]}
                row['requirements'][key]={'block':0,'quote':value}
                row['reviewedDigest']=si.part_fingerprint(q,q['parts'][0],row)
                return si._requirements(q,q['parts'][0],1,row,q['answer']['blocks'],True)
            self.assertTrue(problems(bad),bad)
            self.assertFalse(problems(good),good)

    def test_rewording_prompt_does_not_remove_source_command(self):
        c=scan('习题1：（1）求甲。（2）求乙。第一问须代回原方程验证。第2问须举反例。')['candidates'][0]
        self.assertEqual([x['requirements'] for x in c['leaves']],[['check'],['counterexample']])

    def test_cli_explicit_v7_unchanged(self):
        import subprocess,tempfile
        root=Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'scan.json'
            subprocess.run([sys.executable,'-B',str(root/'scripts/source_integrity.py'),'--source-id','s',
                            '--text',str(root/'tests/fixtures/general-source.txt'),'--count','1','--scan-version','7','--out',str(path)],
                           capture_output=True,check=True)
            self.assertEqual(json.loads(path.read_text(encoding='utf-8'))['scanVersion'],7)

    def test_reworded_source_requirements_remain_binding(self):
        b,i=solve('习题 1：（1）求甲。（2）求乙。第一问须代回原方程验证。第2问须举反例。',2)
        q=b['questions'][0]
        q['prompt']=[paragraph('（1）求甲。（2）求乙。')]
        for p in q['parts']:
            row=b['partSolutions']['s1'][p['id']]
            row['reviewedDigest']=si.part_fingerprint(q,p,row)
        errors=str(si.report_integrity(b,i)['errors'])
        self.assertIn('原页指令缺少代回',errors)
        self.assertIn('原页指令缺少反例',errors)

    def test_dependency_without_word_for_part_is_not_a_group(self):
        for ref in ['根据（1）','利用 (1)','由（1）','结合（1）','根据第（1）问','由（1）和（2）']:
            with self.subTest(ref=ref):
                text='习题1：（1）求和。（2）'+ref+'的结果说明理由。'
                c=scan(text)['candidates'][0]
                self.assertEqual(c['parts'],[1,2])
                self.assertEqual([l['requirements'] for l in c['leaves']],[[],['reason']])
                self.assertEqual(self.obligations('第一问须验算。',text,2),[{'check'},{'reason'}])
        grouped='习题1：甲组（1）求和。（2）根据（1）的结果说明理由。乙组（1）求值。（2）举反例。'
        self.assertEqual(self.obligations('',grouped,4),[set(),{'reason'},set(),{'counterexample'}])
        nested='习题1：（1）①求和。②根据①的结果说明理由。（2）求值。'
        self.assertEqual(self.obligations('',nested,3),[set(),{'reason'},set()])
