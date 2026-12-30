"""Original-page and final-output checks. Synthetic cases only."""
import copy
import json
import unittest
from unittest.mock import patch
from test_sources36 import si, old, MIXED
import test_sources36 as prev

def scan(text):
    return si.scan_pages('synthetic',text.encode(),version=12)

def synth(text,count=None,build=old.synth):
    with patch.object(old,'scan',scan):
        d,i,e=build(text,count)
    d['sourceIntegrity']['profile']='3.7'
    return d,i,e

TASK='练习1 已知甲乙。（1）求甲的两个分量 x 与 y。（2）求乙。各问均保留两位小数。'

class Source37(unittest.TestCase):
    def test_repeated_claims(self):
        with patch.object(old,'synth',synth):
            for line in ['总体方差已知。','已知总体标准差。','样本量固定。','金额均以万元计。','单位：千人',
                         '所有产量以万吨计。','数据按不变价计算。','以下单位均为万元。','单价均为万元。',
                         '各组权重之和为1。','金额（万元）','所有数值均取整。','以下计算保留两位小数。','除特别说明外，结果四舍五入。']:
                with self.subTest(line=line):
                    self.assertIn('教学',str(old.omitted(line)['errors']))
                    self.assertNotIn(line,json.dumps(scan(line),ensure_ascii=False))
            for title in ['统计学原理','数据分析基础','经济统计学']:
                self.assertEqual(old.omitted(title)['status'],'pass')

    def test_series(self):
        for sep in ['、','或','与','和','以及','及','，',' 和 ',';']:
            for unit in ['万元','千人','米','个标准箱','kg','个百分点']:
                text='习题1 已记录以下数值。\f3.14 '+unit+sep+'4.52 '+unit+'。\f（1）计算均值。（2）解释均值。'
                with self.subTest(sep=sep,unit=unit):
                    ev=scan(text)
                    c=ev['candidates'][0]
                    self.assertEqual((c['lastPage'],len(c['leaves'])),(3,2))
                    self.assertEqual([v['to'][0] for v in ev['boundaries']],[2,3])
        for title in ['3.14 线性回归','3.14 货币与4种分类','3.14 万元产值能耗']:
            self.assertEqual(scan('习题1 已记录以下数值。\f'+title)['candidates'][0]['lastPage'],1)

    def test_coupled_quantities(self):
        obs=scan('3.14 千人和4.52 万人')['paragraphs'][0]['sentences'][0]
        self.assertFalse(si.coverage29.differences(obs,'3.14 千人和4.52 万人'))
        self.assertIn('unit',si.coverage29.differences(obs,'3.14 万人和4.52 万人'))

    def test_tail(self):
        for sep in ['且','，','， ','、',',','，\n','并且']:
            c=scan(MIXED+'第（1）问的(a)和(b)均须注明单位'+sep+'保留两位小数。')['candidates'][0]
            self.assertFalse(c.get('instructionRisk'))
            self.assertEqual([x['requirements'] for x in c['leaves']],[['precision','unit']]*2+[[],[]],sep)
        c=scan(MIXED+'第（1）问的(a)注明单位，第（2）问的(b)保留两位小数。')['candidates'][0]
        self.assertEqual([x['requirements'] for x in c['leaves']],[['unit'],[],[],['precision']])

    def test_selection(self):
        self.assertTrue(scan(MIXED+'四个小问中任选两个作答。')['candidates'][0].get('instructionRisk'))
        with patch.object(old,'synth',synth):
            for tail,can_review in [('两问中任选一问作答。',True),('任选三问作答。',False),('任选部分作答。',False)]:
                d,i,e=synth('练习1 （1）求甲。（2）求乙。'+tail,2)
                self.assertTrue(e['candidates'][0]['instructionRisk'])
                self.assertEqual(si.report_integrity(d,i)['status'],'fail')
                e['candidates'][0]['checkedReason']='两问中选答一问，题干和两个小问及解答都已逐一核对保留。'
                self.assertEqual(si.report_integrity(d,i)['status']=='pass',can_review)

    def test_all_results(self):
        with patch.object(old,'synth',synth):
            for text,ok in [('x=1.20,y=2.30',True),('y=2.30 与 x=1.20',True),('x=1.20',False),('y=2.30',False),
                            ('x=1.20,x=2.30',False),('x=1.20,y=',False),('x=1.2及y=2.30',False),
                            ('x=1.2 以及 y=2.30',False),('x=1.20及y=2.30',True),('x=1.20及y=2.3',False),
                            ('x=1.2+1.1=2.30,y=2.30',True),('(x,y)=(1.20,2.30)',True)]:
                with self.subTest(text=text):
                    r=old.measures(TASK,[text,'2.30'])
                    self.assertEqual(r['status']=='pass',ok,r['errors'])

    def test_statistics(self):
        text=TASK.replace('甲的两个分量 x 与 y','样本的均值、方差、标准差及变异系数')
        with patch.object(old,'synth',synth):
            result='均值为1.00，方差为4.00，标准差为2.00，变异系数为2.00'
            self.assertEqual(old.measures(text,[result,'2.30'])['status'],'pass')
            self.assertEqual(old.measures(text,[result.replace('方差为4.00，',''),'2.30'])['status'],'fail')

    def test_original_terms_bound_even_without_precision(self):
        d,i,e=synth('练习1 求 p、q 和 r。',1)
        q=d['questions'][0]
        row=d['partSolutions']['s1']['p0']
        def check(sentence):
            q['answer']['blocks'][0]['text']=row['conclusion']['quote']=sentence
            row['reviewedDigest']=si.part_fingerprint(q,q['parts'][0],row)
            return si.report_integrity(d,i)
        self.assertEqual(check('p=1，r=3。')['status'],'fail')
        self.assertEqual(check('p=1，q=2，r=3。')['status'],'pass')
        e['candidates'][0]['outputKeys']=[]
        self.assertIn('清单已改动',str(check('p=1，q=2，r=3。')['errors']))

    def test_legacy(self):
        raw='总体方差已知。'
        d,i,e=prev.synth(raw)
        before=copy.deepcopy(e)
        upgrade=si.upgrade_scan(e,raw.encode(),{'s1':d['chapters'][0]['sections'][0]['blocks']})
        self.assertEqual(before,e)
        self.assertEqual(upgrade['scanVersion'],12)
        self.assertIn('teaching-claim',upgrade['paragraphs'][0]['risks'])
        self.assertEqual(si.report_integrity(d,i)['status'],'pass')
        d['sourceIntegrity']['profile']='3.7'
        self.assertIn('版本 12',str(si.report_integrity(d,i)['errors']))

class Extended37(unittest.TestCase):
    def test_following_clause(self):
        for clause in ['结果保留两位小数','计算结果保留两位小数','均保留两位小数','答案应保留两位小数']:
            c=scan(MIXED+'第（1）问的(a)和(b)均须注明单位，'+clause+'。')['candidates'][0]
            self.assertEqual([x['requirements'] for x in c['leaves']],[['precision','unit']]*2+[[],[]])

    def test_wrapped_data(self):
        for data in ['3.14 与 4.50 万元。','3.14 万元和\f4.50 万元。','3.14 千人以及\n4.50 万人。']:
            raw='习题1 已记录以下数值。\f'+data+'\f（1）求均值。（2）求极差。'
            c=scan(raw)['candidates'][0]
            self.assertEqual((c['lastPage'],len(c['leaves'])),(raw.count('\f')+1,2))

    def test_pair_and_non_output(self):
        for name in ('样本均值和方差','总体均值和方差','x_1 和 x_2','α、β','x 与 y 的值'):
            self.assertEqual(len(scan('练习1 求'+name+'。')['candidates'][0]['outputKeys']),2)
        for question in ('求 x 与 y 的和。','计算 A 和 B 的乘积。','根据甲和乙的均值求总平均数。'):
            self.assertNotIn('outputKeys',scan('练习1 '+question)['candidates'][0])
        with patch.object(old,'synth',synth):
            for text,ok in [('x、y分别为1.20和2.30',True),('x和y分别为1.20、2.30',True),
                            ('x和y分别为1.2、2.30',False),('x=1.20，y=未作答',False)]:
                r=old.measures(TASK,[text,'2.30'])
                self.assertEqual(r['status']=='pass',ok,r['errors'])

    def test_units_and_process(self):
        text='练习1 求 x 与 y，须注明单位。'
        d,i,e=synth(text,1)
        q=d['questions'][0]
        row=d['partSolutions']['s1']['p0']
        row['requirements']['unit']=row['conclusion']
        for value,ok in [('x=1米，y=2米。',True),('x=1，y=2米。',False),
                         ('x=1米，y=待核。',False),('x=1米，y=。',False)]:
            q['answer']['blocks'][0]['text']=row['conclusion']['quote']=value
            row['reviewedDigest']=si.part_fingerprint(q,q['parts'][0],row)
            r=si.report_integrity(d,i)
            self.assertEqual(r['status']=='pass',ok,(value,r['errors']))

    def test_authoring_may_split_unlabelled_list(self):
        d,i,e=synth('练习1 求 x 与 y。',2)
        q=d['questions'][0]
        for j,answer in enumerate(['x=2','y=4']):
            row=d['partSolutions']['s1']['p'+str(j)]
            q['answer']['blocks'][j]['text']=row['conclusion']['quote']=answer
            row['reviewedDigest']=si.part_fingerprint(q,q['parts'][j],row)
        self.assertEqual(si.report_integrity(d,i)['status'],'pass')
        q['answer']['blocks'][1]['text']=row['conclusion']['quote']='x=2'
        row['reviewedDigest']=si.part_fingerprint(q,q['parts'][1],row)
        self.assertEqual(si.report_integrity(d,i)['status'],'fail')

    def test_individual_reasoning(self):
        d,i,e=synth('练习1 求 x 与 y，均须写出计算过程。',1)
        q=d['questions'][0]
        row=d['partSolutions']['s1']['p0']
        row['requirements']['calculation']=row['conclusion']
        for value,ok in [('x=1+1=2，y=2+1=3。',True),('x=1+1=2，y=3。',False),
                         ('x=1，y=2。',False)]:
            q['answer']['blocks'][0]['text']=row['conclusion']['quote']=value
            row['reviewedDigest']=si.part_fingerprint(q,q['parts'][0],row)
            r=si.report_integrity(d,i)
            self.assertEqual(r['status']=='pass',ok,(value,r['errors']))

    def test_optional_wording_is_visible(self):
        d,i,e=synth('练习1 （1）求甲。（2）求乙。两问中任选一问作答。',2)
        e['candidates'][0]['checkedReason']='两问中选答一问，题干和两个小问及解答都已逐一核对保留。'
        self.assertEqual(si.report_integrity(d,i)['status'],'pass')
        q=d['questions'][0]
        q['prompt'][0]['text']=q['prompt'][0]['text'].replace('任选一问','任选两问')
        for p in q['parts']:
            row=d['partSolutions']['s1'][p['id']]
            row['reviewedDigest']=si.part_fingerprint(q,p,row)
        r=si.report_integrity(d,i)
        self.assertIn('选做数量',str(r['errors']))
