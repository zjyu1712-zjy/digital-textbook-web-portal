"""Conservative, local conflict checks for source-first 3.6 evidence.

Only compare anchored facts about the same object. No absence of a conflict is
proof of meaning, authorship, or subject-matter accuracy.
"""
import re
from fractions import Fraction
from unicodedata import normalize

import review35
from steps32 import UNITS, UNIT_PATTERN


def plain(value):
    return re.sub(r'\s+', '', normalize('NFKC',value).replace('−','-')).replace('，',',')


# Match a stable predicate and its subject, not a negative word anywhere in a paragraph.
_RELATIONS = [
    ('充分性',r'必要条件',r'充分条件'),
    ('借贷',r'借方',r'贷方'),
    ('方向',r'增长|增加|上升|提高|升高|变大|上移',r'下降|降低|减少|减小|下移'),
    ('界限',r'至少|不低于|不少于|不小于|>=|≥',r'至多|不高于|不超过|不大于|<=|≤'),
    ('相关',r'正相关',r'负相关'),
    ('取向',r'向右移动|右移',r'向左移动|左移'),
]
_NEG=re.compile(r'不能|不可以|不应|不得|不允许|无法|没有|未能|并非|并不|未|不|可以|能够|能|应当|可|应')
_UNRESOLVED=re.compile(r'尚未(?:核|确认|解决|复)|(?:仍|存在|(?<!原)有|出现)(?:有|待解决的)?(?:冲突|矛盾|歧义|不一致)|'
                       r'待(?:核|查|确认|复核|核实)|(?:须|需|请)(?:重新|再)?(?:核实|复核|回查原页|核查原件)|'
                       r'无法(?:确认|核实|判定)|请勿放行|不应通过|未通过(?:审|复|核)')
_NUM=r'[+-]?\d{1,24}(?:\.\d{1,18})?'
_FACT=re.compile(r'([一-龥a-zA-Z]{1,20}?)(?:应为|为|是|达|等于|=)('+_NUM+r')('+UNIT_PATTERN+r')?(?![.\d+*/×÷-])')
_DIV=re.compile(r'(?:除以|分母(?:应|须)?(?:是|为|等于)|[÷/])([一二三四五六七八九十两]|\d{1,20}(?:\.\d+)?)(?![\d.])')
_SPLIT=re.compile(r'[,。；;!?！？\n]')
_EQUATION=re.compile(r'(?<![\d.])\(?([+-]?\d{1,16}(?:\.\d{1,12})?(?:\+[+-]?\d{1,16}(?:\.\d{1,12})?){0,24})\)?[/÷]('+_NUM+r')=('+_NUM+r')(?![\d.+*/×÷-])')
_CN={x:str(i) for i,x in enumerate('〇一二三四五六七八九十')}
_CN['两']='2'


def _divisors(s):
    return {Fraction(_CN.get(x,x)) for x in _DIV.findall(s)}


def _facts(s):
    facts={}
    for m in _FACT.finditer(s):
        name,value,unit=m.groups()
        kind,factor=UNITS.get(unit,(None,1))
        facts.setdefault(name,set()).add((kind,Fraction(value)*factor))
    return facts


def _keys(s):
    # Keep local context on both sides of a predicate. Distinct subjects,
    # examples and repeated/bidirectional statements cannot be merged globally.
    found={}
    def save(k,sign):
        found.setdefault(k,set()).add(sign)
    for phrase in _SPLIT.split(s):
        for label,up,down in _RELATIONS:
            for sign,pattern in enumerate((up,down)):
                for m in re.finditer(pattern,phrase):
                    subj=phrase[:m.start()]
                    if not subj or subj.endswith(('未','不','没','没有')): continue
                    save((label,subj[-8:]),sign)
        for m in re.finditer(r'证明|说明|推出|推断|得出|合并|计算|使用|确定|认定|忽略|代表|相同|成立|适用|满足|属于|计入|相等|等于|导致|影响|保留|替代|采用|直接平均',phrase):
            prefix=phrase[:m.start()]
            mod=next((n for n in _NEG.finditer(prefix) if n.end()==len(prefix)),None)
            subj=prefix[:mod.start()] if mod else prefix
            negative=bool(mod and mod[0].startswith(('不','未','无','没','并')))
            tail=phrase[m.end():m.end()+8]
            if len(subj)+len(tail)>=3:
                save((m[0],subj[-6:],tail),negative)
    return found


def contradiction(first,second):
    a,b=plain(first),plain(second)
    if a==b:return None
    x,y=_keys(a),_keys(b)
    for key in sorted(x.keys() & y.keys()):
        if x[key].isdisjoint(y[key]):
            return '相同对象的断言方向有冲突，请核对“'+str(key[0])+'”'
    # A reviewer may restate a prohibition using a different inference verb.
    inference=r'(不可以|不能|无法|不得|可以|能够)(?:由此|据此|直接)?(?:推出|推断|推知|认定|断定|得出)'
    for one,two in ((a,b),(b,a)):
        if re.search('不(?:能|可)?(?:证明|说明|推断|推出|认定)',one):
            for verb in re.finditer(inference,two):
                if verb[1] in ('可以','能够') and not two[:verb.start()].endswith(('并非','并不','不')):
                    obj=_SPLIT.split(two[verb.end():])[0]
                    if obj and (obj[:5] in one or
                       re.search('同日|日期相同|同一天',obj) and re.search('同日|日期相同|同一天',one)):
                        return '原件或引文否定的推论在复核说明中被肯定'
    # Removing a single negative in an otherwise verbatim clause can also
    # change a predicate outside the common vocabulary above.
    for clause in _SPLIT.split(a):
        if len(clause)<5:continue
        for m in re.finditer('不|未|无|没',clause):
            if m.start()==0:continue
            if clause[:m.start()]+clause[m.end():] in b and clause not in b:
                return '原句中的否定被省略，须核对范围'
    x,y=_facts(a),_facts(b)
    for key in sorted(x.keys() & y.keys()):
        if len(x[key])==len(y[key])==1:
            (dx,nx),=x[key]
            (dy,ny),=y[key]
            if dx==dy and nx!=ny or dx and dy and dx!=dy:
                return '同一指标的数值或单位不一致，请核对“'+key+'”'
    x,y=_divisors(a),_divisors(b)
    if len(x)==len(y)==1 and x!=y and not re.search(r'变式|另例|改为|改成|若改',a+b):
        return '分母与所引计算步骤不符'
    return None


def _math_issue(text):
    body=plain(text)
    for expr in _EQUATION.finditer(body):
        if expr.start() and body[expr.start()-1] in '+-*/÷×.(^':continue
        if expr.end()<len(body) and body[expr.end()]=='%':continue
        total,den,answer=expr.groups()
        if '+' in total and not expr[0].startswith('('):continue
        if not Fraction(den) or sum(Fraction(x) for x in total.split('+') if x)/Fraction(den)!=Fraction(answer):
            return '复核说明中的除法等式不成立'


def _ownership(course,pair):
    if 'partId' not in pair:return None
    tid=pair['targetId']
    rows=course['partSolutions'][tid]
    target=pair['partId']
    block=pair['path'][3]
    siblings=[k for k,r in rows.items() if block in r.get('blocks',[])]
    if len(siblings)<2:return None
    quote=pair['quote']
    for pid in siblings:
        segment=rows[pid].get('conclusion') or {}
        text=segment.get('quote')
        if pid!=target and segment.get('block')==block and text and text in quote:
            return '引文跨越其他小问结论，请只摘取本问的依据'
    # A key from a sibling in a shared paragraph is not evidence for this part.
    key=pair['quoteKey']
    keys={k for k in siblings if any(
        x.get('block')==block and key in (x.get('quote') or '')
        for x in [rows[k]['conclusion'],*rows[k].get('requirements',{}).values()] if isinstance(x,dict))}
    if keys and target not in keys:
        return '关键依据来自同块内的其他小问'


def problem(sample,record,obs,targets,course):
    issue=review35.problem(sample,record,obs,targets,course)
    if issue:return issue
    evidence=record.get('evidence','')
    if _UNRESOLVED.search(evidence):return "整体说明仍有待核事项"
    issue=_math_issue(evidence)
    if issue:return issue
    for pair in record['comparisons']:
        if 'provenance' in pair:continue
        idx=pair['point']
        point=obs['expectedPoints'][idx]
        quote,why=pair['quote'],pair['why']
        issue=_ownership(course,pair)
        if not issue and _UNRESOLVED.search(why):
            issue='说明仍有待核事项，应记录实际问题和待核状态'
        issue=issue or _math_issue(why) or contradiction(point,quote) or contradiction(quote,why) or contradiction(point,why)
        if issue:return f"要点 {idx+1}（{pair['targetId']}）{issue}"
