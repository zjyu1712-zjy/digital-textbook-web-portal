"""Synthetic page and part checks. No copied course data."""
import copy
import json
import unittest
from unittest.mock import patch

import test_sources34 as old
from test_sources34 import MIXED, STEM, si

VERSION = 10


def scan(text):
    return si.scan_pages('synthetic', text.encode(), version=VERSION)


def synth(text,count=None,build=old.synth):
    with patch.object(old, 'scan', scan):
        course,inv,ev=build(text,count)
    course['sourceIntegrity']['profile']='3.5'
    return course,inv,ev


def first(text):
    return scan(text)['candidates'][0]


class Protection(unittest.TestCase):
    def test_short_conditions_repeated_at_page_edge(self):
        with patch.object(old,'synth',synth):
            self.assertEqual(old.omitted('统计学原理')['status'],'pass')
            for body in ('分母不得为零。','分母不为零。','样本量不小于30。','统计口径一致才可以比较。','只有样本独立才能使用该公式。','仅当方差相等时适用。','样本量至少为 30。','n ≥ 30','x ≠ 0',r'x \ne 0','不含缺失值。'):
                with self.subTest(body=body):
                    self.assertIn('教学',str(old.omitted(body)['errors']))
                    self.assertNotIn(body,json.dumps(scan(body),ensure_ascii=False))

    def test_page_edge_lab_instructions(self):
        with patch.object(old,'synth',synth):
            for body in ('计时前须将秒表归零。','实验前应检查装置。','注意先断开电源。','务必先校准仪器。',
                         '应先扣除容器质量。','每次读数前先调零。','须将秒表归零。','请先记录气温。'):
                with self.subTest(body=body):
                    self.assertIn('教学',str(old.omitted(body)['errors']))
            for title in ('统计学原理','应用统计学','物理实验手册','数据处理基础'):
                self.assertEqual(old.omitted(title)['status'],'pass')

    def test_bind_risks_and_part_targets(self):
        base=scan('分母不为零。\n'+MIXED+'第（1）问的(a)和(b)均应说明理由。')
        for key in ('risks','paths','columns'):
            ev=copy.deepcopy(base)
            if key=='risks': ev['paragraphs'][0]['risks']=[]
            if key=='paths': ev['candidates'][0]['leaves'][0]['requirements']=[]
            if key=='columns': ev['pages'][0]['columnBreaks']=[[1,4,6]]
            self.assertNotEqual(si._scan_digest(ev),base['scanDigest'],key)

    def test_measurement_or_real_heading(self):
        for data in ('3.14  4.50  5.00','3.14 米、4.50 米、5.00 米','3.14 cm, 4.5 cm, 5 cm','3.14 %，4.5 %，5 %','3.14 千米。'):
            with self.subTest(data=data):
                e=scan('习题1 已记录以下长度。\f'+data+'\f计算平均长度。')
                self.assertEqual(e['candidates'][0]['lastPage'],3)
                self.assertEqual([r['to'][0] for r in e['boundaries'] if r.get('candidate')==0],[2,3])
        for title in ('3.14 线性回归','3.14 米制单位的发展','3.14 表格 4 中的数字'):
            self.assertEqual(first('习题1 已记录以下长度。\f'+title)['lastPage'],1)

    def test_preserve_previous_scan_and_recheck(self):
        b,i,ev=old.synth('分母不为零。')
        original=copy.deepcopy(ev)
        new=si.upgrade_scan(ev,'分母不为零。'.encode(),{'s1':b['chapters'][0]['sections'][0]['blocks']})
        self.assertEqual(ev,original)
        self.assertEqual(new,dict(new,scanVersion=10,scanDigest=si._scan_digest(new)))
        self.assertIn('teaching-claim',new['paragraphs'][0]['risks'])
        self.assertEqual(si.report_integrity(b,i)['status'],'pass')
        b['sourceIntegrity']['profile']='3.5'
        self.assertIn('版本 10',str(si.report_integrity(b,i)['errors']))


class Directed(unittest.TestCase):
    def requirements(self,prompt):
        c=first(prompt)
        self.assertFalse(c.get('instructionRisk'),prompt)
        self.assertEqual(len(c['leaves']),4)
        return [r['requirements'] for r in c['leaves']]

    def test_siblings_receive_same_command(self):
        for connector in ('和','、','与','及','，','以及','至'):
            with self.subTest(connector=connector):
                self.assertEqual(self.requirements(MIXED+'第（1）问的(a)'+connector+'(b)都要说明理由。'),
                                 [['reason'],['reason'],[],[]])
        stem='综合题1：甲组（1）(a)求甲；(b)求乙。乙组（1）(a)求丙；(b)求丁。'
        self.assertEqual(self.requirements(stem+'乙组第（1）问的(a)和(b)都要注明单位。'),[[],[],['unit'],['unit']])

    def test_waived_and_affirmative(self):
        for waiver in ('不需要','不必','无需','无须','不要求'):
            text=MIXED+'第（1）问的(b)'+waiver+'说明理由。'
            self.assertEqual(self.requirements(text),[[],[],[],[]])
            self.assertEqual(self.requirements(MIXED+'各问都要说明理由。'+text[len(MIXED):]),
                             [['reason'],[],['reason'],['reason']])
        self.assertEqual(self.requirements(MIXED+'第（1）问的(b)不需要说明理由，同时注明单位。'),[[],['unit'],[],[]])
        self.assertEqual(self.requirements(MIXED+'第（1）问的(b)需要说明理由。'),[[],['reason'],[],[]])

    def test_missing_selector_or_unresolved_assignment(self):
        for command in ('第（1）问的(a)和(c)说明理由。','第（1）问的(a)和(b)分别说明理由和注明单位。'):
            self.assertTrue(first(MIXED+command).get('instructionRisk'),command)

    def test_independent_precision_per_sibling(self):
        c=first(MIXED+'第（1）问的(a)和(b)分别保留2位和3位小数。')
        self.assertFalse(c.get('instructionRisk'))
        self.assertEqual([x.get('decimalPlaces') for x in c['leaves']],[2,3,None,None])

    def test_missing_reason_detected_even_if_generated_prompt_shortened(self):
        b,i,e=synth(MIXED+'第（1）问的(a)和(b)都要说明理由。',4)
        c=e['candidates'][0]
        c.update(leafIds=['p0','p1','p2','p3'],checkedReason='逐问对照两个父问的均值、方差与对应作答字段。')
        b['questions'][0]['prompt'][0]['text']=MIXED
        errors=str(si.report_integrity(b,i)['errors'])
        for k in ('p0','p1'):
            self.assertIn(k+' 原页指令缺少理由证据',errors)
        self.assertNotIn('p2 原页指令缺少理由证据',errors)

    def test_central_value_and_bounds(self):
        with patch.object(old,'synth',synth):
            for value,ok in [('1.2',False),('1.20',True),(r'1.2\pm0.01',False),('1.2 ± 0.01',False),
                             (r'1.20\pm0.01',True),('[1.2,3.00]',False),('[1.20,3.00]',True),
                             (r'3.10\times10^{-3}',True)]:
                with self.subTest(value=value):
                    r=old.measures(STEM+'各问均保留两位小数。',[value,'2.30'])
                    self.assertEqual(r['status']=='pass',ok,r['errors'])

    def test_enumerated_targets_across_parents(self):
        for clause in ('第（1）问的(a)和第（2）问的(b)都要说明理由。',
                       '第（1）问的(a)、第（2）问的(b)分别说明理由。'):
            self.assertEqual(self.requirements(MIXED+clause),[['reason'],[],[],['reason']])
        self.assertEqual(self.requirements(MIXED+'第（1）问的(a)和(b)分别说明理由。'),
                         [['reason'],['reason'],[],[]])

    def test_waiver_does_not_silence_also_required_unit(self):
        for tail in ('不需要写出过程','无需写出计算过程','无须保留两位小数'):
            prompt=MIXED+'第（1）问的(a)和(b)'+tail+'，但要写明单位。'
            self.assertEqual(self.requirements(prompt),[['unit'],['unit'],[],[]])
        self.assertEqual(self.requirements(MIXED+'第（1）问的(b)不需要说明理由，第（2）问的(a)说明理由。'),
                         [[],[],['reason'],[]])

    def test_explicit_body_not_erased(self):
        stem=MIXED.replace('求方差','求方差并说明理由',1)
        c=first(stem+'第（1）问的(b)不需要说明理由。')
        self.assertTrue(c.get('instructionRisk') or 'reason' in c['leaves'][1]['requirements'])

    def test_ambiguous_selector_must_be_reviewed(self):
        for tail in ('各问必须说明理由，第（1）问的(b)除外。','第（1）问的(a)和(b)任选一问说明理由。'):
            self.assertTrue(first(MIXED+tail).get('instructionRisk'),tail)

    def test_default_cli(self):
        import subprocess,sys,tempfile
        from pathlib import Path
        with tempfile.TemporaryDirectory() as td:
            dest=Path(td)/'new.json'
            subprocess.run([sys.executable,'-B',str(old.ROOT/'scripts/source_integrity.py'),'--source-id','s',
                            '--text',str(old.ROOT/'tests/fixtures/general-source.txt'),'--count','1',
                            '--out',str(dest)],check=True,capture_output=True)
            self.assertEqual(json.loads(dest.read_bytes())['scanVersion'],12)
            previous=Path(td)/'previous.json'
            subprocess.run([sys.executable,'-B',str(old.ROOT/'scripts/source_integrity.py'),'--source-id','s',
                            '--text',str(old.ROOT/'tests/fixtures/general-source.txt'),'--count','1',
                            '--scan-version','11','--out',str(previous)],check=True,capture_output=True)
            self.assertEqual(json.loads(previous.read_bytes())['scanVersion'],11)

    def test_shared_precision_cannot_quote_error_only(self):
        b,i,e=synth(STEM+'两问均保留两位小数。',2)
        q=b['questions'][0]
        for n,part in enumerate(q['parts']):
            row=b['partSolutions']['s1'][part['id']]
            answer=['1.2 ± 0.01','2.30'][n]
            q['answer']['blocks'][n]=dict(type='paragraph',text=answer)
            row['conclusion']['quote']=answer
            row['requirements']['precision']=dict(block=n,quote=['0.01','2.30'][n])
            row['reviewedDigest']=si.part_fingerprint(q,part,row)
        self.assertIn('精度',str(si.report_integrity(b,i)['errors']))

    def test_child_range_with_unknown_tail(self):
        prompt=MIXED+'第（1）问的(a)和(b)不用证明，注明单位。'
        self.assertEqual(self.requirements(prompt),[['unit'],['unit'],[],[]])
        self.assertEqual(self.requirements(MIXED+'第（1）问的(a)和(b)只须写出结果。'),[[],[],[],[]])

    def test_data_in_other_units(self):
        for tail in ('6.02 毫升，8.2 毫升','6.02 平方厘米，8.2 平方厘米','6.02 kW，8.2 kW','6.02 mol/L，8.2 mol/L'):
            with self.subTest(tail=tail):
                self.assertEqual(first('例1 给定读数。\f'+tail+'\f求平均值。')['lastPage'],3)

class MeasurementReview(unittest.TestCase):
    SAMPLE=('统计口径一致才可以比较。\n练习1 某实验记录三次长度，数据如下。'
            '\f3.14 米、4.50 米、5.00 米\n（1）(a)计算均值；(b)计算极差。'
            '\f（2）(a)解释均值；(b)检查异常。\n第（1）问的(a)和(b)均保留两位小数，第二问无需计算。')

    def test_scanned_unit_loss_or_substitution(self):
        for unit in ('米','摄氏度','微秒','米²','kg','毫升','秒','cm','℃','平方米'):
            with self.subTest(unit=unit):
                text=self.SAMPLE.replace('米',unit)
                ev=scan(text)
                self.assertEqual(len(ev['candidates'][0]['leaves']),4)
                obs=ev['paragraphs'][2]['sentences'][0]
                line=text.split('\f')[1].splitlines()[0]
                self.assertEqual(si.coverage29.differences(obs,line),[])
                self.assertIn('unit',si.coverage29.differences(obs,line[:-len(unit)-1]))
                self.assertIn('unit',si.coverage29.differences(obs,line[:-len(unit)]+'克'))
        for heading in ('3.14 摄氏度的由来','3.14 微秒计时','3.14 米制单位'):
            self.assertEqual(first('练习1 已记录以下数据。\f'+heading)['lastPage'],1)
        self.assertNotIn('unit',scan('计时前须将秒表归零。')['paragraphs'][0]['risks'])

    def test_short_statistics_tasks_and_waivers(self):
        c=first(self.SAMPLE)
        self.assertEqual([l['requirements'] for l in c['leaves']],
                         [['precision'],['precision'],['interpretation'],['check']])
        for phrase in ('解释平均耗时','解释样本均值','解释平均值'):
            self.assertEqual(first('练习1 '+phrase+'。')['requirements'],['interpretation'])
        for phrase in ('不需要解释均值','无需检查异常','无需解释平均耗时','不必检查异常值'):
            self.assertEqual(first('练习1 '+phrase+'。')['requirements'],[])
        self.assertNotIn('unit',old.scan(self.SAMPLE)['paragraphs'][2]['risks'])
        self.assertEqual(old.scan(self.SAMPLE)['candidates'][0]['leaves'],[])
        self.assertEqual(old.scan('练习1 检查异常。')['candidates'][0]['requirements'],[])
