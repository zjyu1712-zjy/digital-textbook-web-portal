"""Check 3.7 review prose against scoped evidence, without executing source text."""
import re
from fractions import Fraction

import review36 as previous
import steps32
import steps37


# An error being *discussed* is different from a positively asserted equality.
# Reuse the bounded rational parser and dimensional checks used for solutions.
def arithmetic(note):
    for left, op, right, caution in steps32._adjacent(note):
        if caution or op != '=':
            continue
        left = re.sub(r'^[一-鿿]+(?=[(+\-0-9])', '', left)
        # Do not consume the next assertion or silently strip a trailing unit.
        right = re.sub(r'(?<=[0-9%])(?:且?与原(?:文|解|题|答案)|符合原题|成立|正确).*$','',right)
        state, reason = steps37.compare(left, op, right, None)
        if state == 'failed':
            return f'复核说明中的等式 {left}={right} 存在矛盾，{reason}'
        if state == 'pending' and all(re.fullmatch(r'[\d.+*/%()^\s-]+', v) for v in (left,right)):
            return '复核说明中的数值运算超出自动核算范围，须重新核对'


_NUM = r'[+-]?\d{1,24}(?:\.\d{1,18})?'
_VALUE = re.compile(r'(?:原答案|标准答案|答案|原解|最终数值|终值|最后结果|最终结果|判定值|数值判定|计算结果|结果|读数|平均数|平均值|均值|平均分|中位数|方差|标准差)'
                    r'(?:应为|是|为|等于|=|得到)('+_NUM+r')('+steps37.UNIT_PATTERN+r')?(?![\d.+*/×÷^\-])')
_VARIATION = re.compile(r'变式|另例|假设|误答|反例|误写|错误|错填|错选|若改|改为|改成|如果|换成|假如|若将|比原|增加到|减少到')
_BULK = re.compile(r'原答案|标准答案|原解|答案|最终数值|终值|最后结果|最终结果|判定值|数值判定|计算结果|结果')
_INFER = re.compile(r'(?:一定|肯定|必定|必然|由此可知|足以|证明|说明|表明|推出|推断|断定|认定|意味着|可见|所以|因此)')
_DENY = re.compile(r'不能|不可|无法|未能|不足以|并不|并非|未必|未证明|不证明|不说明|不代表|不意味着|不一定|没有证据|不必然|不等于|能否|是否|不支持|未说明|不成立')
_EQUIV = (('日期相同','日期一致','同一天','同日','同一日','同个日期','同一日期'),
          ('同一样本','同一个样本','样本相同'),('因果关系','互为因果','存在因果','因果性'))


def inference(premise, note):
    """An explicitly denied inference must not be reasserted by a paraphrase."""
    for source in re.split('[。；;！？]', previous.plain(premise)):
        if not _DENY.search(source) or re.search('能否|是否',source):
            continue
        for terms in _EQUIV:
            if not any(t in source for t in terms):
                continue
            for sentence in re.split('[。；;！？]',previous.plain(note)):
                if not (_INFER.search(sentence) and any(t in sentence for t in terms)):
                    continue
                if _DENY.search(sentence) or _VARIATION.search(sentence):
                    continue
                return '原件或引文否定的推论在说明中被肯定，请回查条件和对象'


def _fields(target, part=None):
    """Only judge a field if its approved objective rule unambiguously identifies it."""
    grade = target.get('grading') or {}
    if grade.get('kind') != 'numeric':
        return []
    rules = {r['fieldId']:r for r in grade.get('rules',[]) if isinstance(r,dict) and 'fieldId' in r}
    result = []
    for p in target.get('parts', []):
        if part and p['id'] != part:
            continue
        for field in p.get('fields', []):
            rule = rules.get(field['id'],{})
            if field.get('kind')!='number' or type(rule.get('expected')) not in (int,float):
                continue
            label = previous.plain(field.get('label',''))
            unit = re.search(r'\(('+steps37.UNIT_PATTERN+r')\)$',label)
            result.append((label.split('(')[0], unit[1] if unit else None, rule))
    return result


def _metric(name):
    return re.sub('平均值|平均数|平均分','均值',name)


def value_conflict(note, fields):
    for sentence in re.split(r'[。；;！？]',previous.plain(note)):
        if _VARIATION.search(sentence):
            continue
        for m in _VALUE.finditer(sentence):
            prefix = sentence[:m.start()]
            if prefix.endswith(('非','误','不','若','错误','假定','变式','中间')):
                continue
            label = _metric(m[0].split(m[1])[0])
            if _BULK.match(label):
                matches = fields
            else:
                matches = [x for x in fields if any(t in label and t in _metric(x[0])
                           for t in ('均值','中位数','标准差','方差','读数'))]
                if len(matches)>1:
                    matches=[x for x in matches if _metric(x[0]) in _metric(sentence[:m.end()])]
            if len(matches)!=1:
                continue
            name,unit,rule=matches[0]
            a,b=Fraction(m[1]),Fraction(str(rule['expected']))
            if m[2] and unit:
                da,sa=steps37.UNITS[m[2]]
                db,sb=steps37.UNITS[unit]
                if da!=db:
                    return f'复核结论与{name}量纲不同'
                a *= Fraction(sa,sb)
            elif m[2] == '%' and rule.get('allowPercent'):
                a /= 100
            elif m[2] and not unit:
                continue
            if abs(a-b)>Fraction(str(rule.get('tolerance',0))):
                return f'复核结论“{m[0]}”与本题{name}的判定依据不一致'


def problem(sample,record,obs,targets,course):
    issue=previous.problem(sample,record,obs,targets,course)
    if issue:
        return issue
    summary=record['evidence']
    pairs=[x for x in record['comparisons'] if 'provenance' not in x]
    fields=[v for tid in {p['targetId'] for p in pairs} for v in _fields(targets[tid])]
    issue=arithmetic(summary) or value_conflict(summary,fields)
    if issue:
        return issue
    for pair in pairs:
        idx=pair['point']
        quote,why=pair['quote'],pair['why']
        point=obs['expectedPoints'][idx]
        selected=_fields(targets[pair['targetId']],pair.get('partId'))
        issue=arithmetic(why) or value_conflict(why,selected)
        for fact in (point,quote,why):
            # A sample summary may contain multiple unrelated denominators.
            if not issue and len(pairs)==1:
                issue=previous.contradiction(fact,summary)
            if not issue and len(pairs)>1:
                # Compare directional assertions locally. Do not match free
                # divisors across distinct parts or use a sibling's answer.
                issue=previous.contradiction(previous._DIV.sub('',previous.plain(fact)),
                                             previous._DIV.sub('',previous.plain(summary)))
            issue=issue or inference(fact,summary)
            if fact!=why:
                issue=issue or inference(fact,why)
        if issue:
            return f"要点 {idx+1}（{pair['targetId']}）{issue}"
