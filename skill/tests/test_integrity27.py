"""2.7 source and solution adversarial cases, all inputs authored here."""
import copy
import sys
from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
import pipeline
from source_integrity import report_integrity, scan_pages

ONE = '（1）样本代号、采集日期、观察者。'
TWO = '（2）不能。相邻记录不证明采集日期相同，应明确标注缺失并核查原始笔记。'
FIGURE = {'type':'diagram','alt':'示意线段','caption':'线段','lines':[{'points':[[5,30],[90,60]]}],
          'labels':[{'x':1,'y':3,'text':'A'}]}


class Integrity27(unittest.TestCase):
    def setUp(self):
        self.book = pipeline.read(ROOT/'tests/fixtures/general.json')
        self.inv = pipeline.read(ROOT/'tests/fixtures/inventory.json')
        self.book['sourceIntegrity'] = {'required': True, 'profile':'2.7'}
        self.a = self.book['questions'][1]['answer']
        self.rows = {p:{'status':'ready','blocks':[0], 'provenance':'ai',
                        'conclusion':{'block':0, 'quote':quote}} for p,quote in [('a',ONE),('b',TWO)]}
        self.book['partSolutions'] = {
            'q1': self.rows, 'ex1': {'a':{'status':'ready','blocks':[0], 'provenance':'original',
                'sourceRefs':self.book['questions'][0]['answer']['sourceRefs'],
                'conclusion':{'block':0,'quote':'回查采集笔记'}}}}
        self.scan((ROOT/'tests/fixtures/general-source.txt').read_text(encoding='utf-8'), [['i1','i2','i3']])

    def scan(self, text, mappings):
        self.ev = scan_pages('s1', text.encode())
        self.book['sources'][0]['sha256'] = self.ev['sha256']
        self.inv['pageEvidence'] = [self.ev]
        for page, ids in zip(self.ev['pages'],mappings):
            page['itemIds'] = ids
        for row,iid,qid in zip(self.ev['candidates'], ['i2','i3'],['ex1','q1']):
            row.update(sourceItemId=iid,questionId=qid)

    def valid(self):
        issues = pipeline.validate(self.book,self.inv,strict_integrity=True)
        self.assertEqual(issues,[])

    def fail_for(self, detail):
        report = report_integrity(self.book,self.inv)
        self.assertEqual(report['status'],'fail')
        self.assertIn(detail, str(report['errors']))

    def test_shared_paragraph_two_conclusions(self):
        self.valid()
        self.a['blocks'][0]['text']=ONE
        self.fail_for('q1/b')
        self.assertLess(report_integrity(self.book,self.inv)['verifiedParts'],3)

    def test_legacy_preserves_shared_but_not_first_only(self):
        del self.book['sourceIntegrity']['profile']
        for r in self.rows.values():
            del r['conclusion']
        self.valid()
        self.a['blocks'][0]['text']=ONE
        self.fail_for('q1/b')

    def test_require_unique_nonoverlapping_conclusions(self):
        for bad in [ONE, '采集日期', '（2）', '', '原文不存在']:
            with self.subTest(bad=bad):
                self.rows['b']['conclusion']['quote']=bad
                self.fail_for('q1/b')

    def test_joint_conclusion_requires_reason(self):
        self.a['blocks'][0]['text']='这种情况下无法分别确定。'
        for row in self.rows.values():
            row['conclusion']={'block':0,'quote':self.a['blocks'][0]['text'],
                               'sharedReason':'原文要求两问一并判断两个日期的可确定性。'}
        self.valid()
        del self.rows['a']['conclusion']['sharedReason']
        self.fail_for('共同')

    def test_wrong_or_absent_binding(self):
        self.a['blocks'].append({'type':'paragraph','text':TWO})
        self.rows['b']['conclusion']['block']=1
        self.fail_for('q1/b')
        del self.rows['b']['conclusion']
        self.fail_for('q1/b')

    def test_swapped_numbered_paragraphs(self):
        for one,two in [(ONE,TWO),('第一问：需确认日期。','第二问：不能。'),('① 核对。','② 不能。'),('(a) 日期。','(b) 不确定。')]:
            with self.subTest(one=one):
                self.a['blocks']=[dict(type='paragraph',text=t) for t in [one,two]]
                for i,p in enumerate(('a','b')):
                    self.rows[p].update(blocks=[i],conclusion={'block':i,'quote':[one,two][i]})
                self.valid()
                self.rows['a'],self.rows['b']=self.rows['b'],self.rows['a']
                self.fail_for('其他小问')

    def test_profile_guard(self):
        import tempfile, subprocess
        with tempfile.TemporaryDirectory() as tmp:
            course,inv,out=(Path(tmp)/f for f in ('c.json','i.json','out.json'))
            pipeline.write(inv,self.inv)
            cmd=[sys.executable,'-B',str(ROOT/'scripts/pipeline.py'),'validate',str(course),'--inventory',str(inv),'--out',str(out),'--strict-integrity']
            def check(args):
                pipeline.write(course,self.book)
                return subprocess.run(args,capture_output=True).returncode
            self.assertEqual(check(cmd+['--require-profile','2.7']),0)
            del self.book['sourceIntegrity']['profile']
            self.assertEqual(check(cmd),0)
            self.assertNotEqual(check(cmd+['--require-profile','2.7']),0)
            self.assertIn('2.7',str(pipeline.read(out)['errors']))
            cmd[3]='build'
            cmd[-2]=str(Path(tmp)/'out.html')
            self.assertNotEqual(check(cmd+['--require-profile','2.7','--allow-incomplete']),0)
            self.assertFalse((Path(tmp)/'out.html').exists())

    def test_pure_diagram_is_real_and_must_be_claimed(self):
        self.a['blocks'].append(copy.deepcopy(FIGURE))
        self.fail_for('未归属')
        self.rows['b'].update(blocks=[1],conclusion={'block':1})
        self.valid()
        for points in [[[1,1]],[[1,1],[1,1]],[[1,2],[None,3]],[[2,4],[1,float('inf')]],[[1,1],[2,380]]]:
            self.a['blocks'][1]['lines'][0]['points']=points
            self.fail_for('q1/b')

    def test_invalid_diagram_unbound(self):
        self.a['blocks'].append(dict(FIGURE,lines=[{'points':[]}]))
        self.fail_for('图形')

    def test_number_formats(self):
        for label in ['例一','例题十二','第十七题','练习A','例Ⅳ','习题IX','练习2.3.1']:
            with self.subTest(label=label):
                row,=scan_pages('s',(label+'：（a）求均值 （b）解释结论').encode())['candidates']
                self.assertEqual(row['parts'], [1,2])
        for prompt in ['练习一 （一）给定 （二）试求','例A (i) 求 (ii) 给出','练习1 (Ⅰ) 证明 (Ⅱ) 讨论']:
            self.assertEqual(scan_pages('s',prompt.encode())['candidates'][0]['parts'],[1,2])
        self.assertEqual(scan_pages('s','例1 设 f(x) = x+1，求 f(3)。'.encode())['candidates'][0]['parts'],[])
        self.assertFalse(scan_pages('s','第一章 基础\n练习X 解析\n例题二配套讲解'.encode())['candidates'])

    def test_cross_page_middle(self):
        self.scan('例一：例题\n练习1 （1）列出字段。\f中间材料包含实质性条件。\f（2）写出依据。',
                  [['i2','i3'],['i1'],['i3']])
        self.fail_for('第2页')
        self.ev['pages'][1]['itemIds'].append('i3')
        self.valid()

    def test_unnumbered_continuation(self):
        self.scan('例一：例题\n练习1 （1）列出字段。\f续题：要求解释具体原因。',[['i2','i3'],['i1']])
        self.fail_for('第2页')
        self.ev['pages'][1]['itemIds'].append('i3')
        self.valid()

    def test_unnumbered_evidence(self):
        self.scan('定义：有效标签。\n证明：先核对。\n图1：示意。\n例：核对标记。\n练习1 （1）列出 （2）解释',[['i1','i2','i3']])
        self.fail_for('清单')
        for r in self.ev['fragments']:
            r['sourceItemId']='i1'
        self.fail_for('图形')
        self.book['chapters'][0]['sections'][0]['blocks'].append(copy.deepcopy(FIGURE))
        self.valid()
        self.ev['fragments'].pop()
        self.fail_for('重新扫描')

    def test_two_figure_candidates_cannot_share_one_unexplained_figure(self):
        self.scan('图1：示意。\n图2：放大。\n例：核对标记。\n练习1 （1）列出 （2）解释',[['i1','i2','i3']])
        for r in self.ev['fragments']:
            r['sourceItemId']='i1'
        blocks=self.book['chapters'][0]['sections'][0]['blocks']
        blocks.append(copy.deepcopy(FIGURE))
        self.fail_for('图表数量')
        blocks.append(copy.deepcopy(FIGURE))
        blocks[-1]['lines'][0]['points'][1][1]=50
        self.valid()
        blocks.pop()
        self.ev['fragments'][1]['sharedReason']='原图2为同图局部复用，合图图内已逐项保存标注。'
        self.valid()

    def test_ordinal_subquestions_in_source_text(self):
        self.scan('例1：例题\n练习1 第一问：列出。\f第二问：解释。\f第三问：再比较。',[['i1','i2','i3'],['i3'],['i3']])
        self.fail_for('原页小问')
        self.assertEqual(self.ev['candidates'][1]['parts'],[1,2,3])

    def test_legacy_scan_digest_compatibility(self):
        ev=self.ev
        for k in ('fragments','scanVersion'):
            ev.pop(k,None)
        from source_integrity import _scan_digest
        ev['scanDigest']=_scan_digest(ev)
        self.fail_for('重新扫描')
        del self.book['sourceIntegrity']['profile']
        self.valid()
