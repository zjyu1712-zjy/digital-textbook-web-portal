"""Synthetic, minimal source checks. v10 remains a readable legacy profile."""
import copy
import json
import unittest
from unittest.mock import patch
import test_sources35 as prev
from test_sources35 import si, old, MIXED

def scan(text):
    return si.scan_pages('synthetic', text.encode(),version=11)

def synth(text,count=None,build=old.synth):
    with patch.object(old,'scan',scan):
        b,i,e=build(text,count)
    b['sourceIntegrity']['profile']='3.6'
    return b,i,e

class Source36(unittest.TestCase):
    def test_header_controls(self):
        with patch.object(old,'synth',synth):
            for line in ('统计学原理','数据处理基础','经济统计学'):
                self.assertEqual(old.omitted(line)['status'],'pass')
            for line in ('保持其他条件不变。','必要条件：样本独立。','抽样采用不放回方式。','分母不为零。'):
                self.assertIn('教学',str(old.omitted(line)['errors']),line)
                self.assertNotIn(line,json.dumps(scan(line),ensure_ascii=False))

    def test_scaled_series(self):
        for unit in ('米','元','万人','个百分点','万美元','万件','亿吨','万户','万标准箱'):
            data='、'.join(k+' '+unit for k in ('3.14','4.50','5.00'))
            ev=scan('习题1 已记录以下数值。\f'+data+'\f（1）计算均值。（2）解释均值。')
            c=ev['candidates'][0]
            self.assertEqual((c['lastPage'],len(c['leaves'])),(3,2),unit)
            self.assertEqual([r['to'][0] for r in ev['boundaries'] if r.get('candidate')==0],[2,3])
        for line in ('3.14 线性回归','3.14 货币 2 种分类','3.14 万元产值能耗'):
            self.assertEqual(scan('习题1 已记录以下数值。\f'+line)['candidates'][0]['lastPage'],1)

    def test_local_references(self):
        for cmd,expected in [
            ('第（1）问的(a)与(b)都要说明理由，后者另须注明单位。',[['reason'],['reason','unit'],[],[]]),
            ('第（2）问的(a)和(b)均注明单位，前者另需说明理由。',[[],[],['reason','unit'],['unit']]),
            ('除第（1）问的(b)外，其余每一问都说明理由。',[['reason'],[],['reason'],['reason']]),
            ('除了第（2）问的(a)以外，其余各问均须注明单位。',[['unit'],['unit'],[],['unit']])]:
            c=scan(MIXED+cmd)['candidates'][0]
            self.assertFalse(c.get('instructionRisk'),cmd)
            self.assertEqual([x['requirements'] for x in c['leaves']],expected,cmd)
        for cmd in ('第（1）问的(a)注明单位，后者另须说明理由。','除第（2）问的(z)外，其余均须注明单位。'):
            self.assertTrue(scan(MIXED+cmd)['candidates'][0].get('instructionRisk'),cmd)

    def test_each_component(self):
        text='练习1 已知甲乙。（1）求甲的两个分量 x 与 y。（2）求乙。各问均保留两位小数。'
        with patch.object(old,'synth',synth):
            for expr,ok in [('x=1.20,y=2.30',True),('x=1.2,y=2.30',False),('x=1.20,y=2.3',False),
                           ('x=1.2±0.01,y=2.30±0.02',False),('x=1.20±0.01,y=2.30±0.02',True),
                           ('x=1.20±0.1,y=2.30±0.02',False),('x=1.2+1.1=2.30',True),
                           ('x=1.2 + 1.1 = 2.30',True),(r'x=1.2\quad y=2.30',False)]:
                r=old.measures(text,[expr,'2.30'])
                self.assertEqual(r['status']=='pass',ok,(expr,r['errors']))

    def test_scaled_features(self):
        import coverage29
        for unit in ('万人','万美元','万件','个百分点','亿户'):
            text='3.14 '+unit
            obs=scan(text)['paragraphs'][0]['sentences'][0]
            self.assertFalse(coverage29.differences(obs,text))
            self.assertIn('unit',coverage29.differences(obs,'3.14 人'))

    def test_columns(self):
        page=scan('甲组样本  乙组样本\n首先核对  其次核算')['pages'][0]
        self.assertEqual(len(page['columnBreaks']),2)
        self.assertTrue(page['layoutWarnings'])
        self.assertFalse(scan('3.14  5.16')['pages'][0]['columnBreaks'])

    def test_upgrade(self):
        raw='抽样采用不放回方式。'
        d,i,e=prev.synth(raw)
        baseline=copy.deepcopy(e)
        nxt=si.upgrade_scan(e,raw.encode(),{'s1':d['chapters'][0]['sections'][0]['blocks']})
        self.assertEqual(e,baseline)
        self.assertEqual(nxt['scanVersion'],11)
        self.assertIn('teaching-claim',nxt['paragraphs'][0]['risks'])
        self.assertEqual(si.report_integrity(d,i)['status'],'pass')
        d['sourceIntegrity']['profile']='3.6'
        self.assertIn('版本 11',str(si.report_integrity(d,i)['errors']))
