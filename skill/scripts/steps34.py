"""Bounded comparisons and independent result checks for the 3.4 profile.

Keep the original authored relation and the reviewer's arithmetic separate.
No source text is run. Ambiguous contexts remain in the review queue.
"""
import math
import operator
import re
from fractions import Fraction

import steps31 as base
import steps32 as units
import steps33 as previous

_OPS={'<':operator.lt, '>':operator.gt, '≤':operator.le,
      '≥':operator.ge, '≠':operator.ne, '=':operator.eq}
_SYMBOLS = {'<=':'≤','>=':'≥','!=':'≠','＜':'<','＞':'>','≦':'≤','≧':'≥',
            r'\le':'≤',r'\ge':'≥',r'\leq':'≤',r'\geq':'≥',r'\ne':'≠',r'\neq':'≠',
            r'\leqslant':'≤',r'\geqslant':'≥',r'\lt':'<',r'\gt':'>'}
_TRANSLATE=re.compile(r'<=|>=|!=|[＜＞≦≧]|\\(?:leqslant|geqslant|leq?|geq?|neq?|lt|gt)(?![a-zA-Z])')
_REL=r'[<>≤≥≠]|'+base._RELATION.pattern
RELATION=re.compile(_REL+'|'+_TRANSLATE.pattern)
_CAUTION=re.compile(base._QUESTIONABLE.pattern+r'|题设|已知条件|反面示范|错例|错因|干扰项|选项|不应写|误区|是否成立|举反例')
_UNITS=units.UNITS
_SQRT=re.compile(r'\\sqrt\s*\{([^{}]+)\}|√\s*\(([^()]+)\)|√\s*('+base._LITERAL+r')')
_BAR=re.compile(r'\|([^|]+)\|')
_NUMBER=r'[+−-]?'+base._LITERAL+r'(?:\s*/\s*[+−-]?\d+)?(?:[%％])?'
_IDENT=r'(?<![\d.a-zA-Z*}/^])([a-zA-Z])'
_SIMPLE_NAME=re.compile(r'(?:[一-鿿\s]+)?'+_IDENT+r'$')
_CN=r'[正负]?[零〇一二两三四五六七八九十百千万]+(?:点[零〇一二两三四五六七八九]+)?'
_CN_VALUES=dict(zip('零一二三四五六七八九〇两',list(range(10))+[0,2]))
_SUMMARY=re.compile(r'(?:平均数|平均值|均值|每次|每份|乘数|计数为|改取|(?<!倍)参数|最终结果|结果|结论|最终|答案|精确值|终值)'
                    r'\s*(?:为|是|等于|得到|得|取|为：|[=:：])?\s*(?:('+_NUMBER+r')|('+_CN+r'))'
                    r'(?![\d.*/^+−\-]|[A-Za-z](?!\b))')
_TARGET=re.compile(_IDENT+r'\s*(?:[=＝]|为|取|是|等于|取值为)\s*('+_NUMBER+'|'+_CN+r')'
                   r'(?![\d.*/^+−\-]|[A-Za-z])')
_RESULT=re.compile(r'(?:故得|最后得到|最终得到|计算得|复算得|除[一二三四五六七八九十\d]+得|得到|最后得|计数为|改取|为)\s*('+_NUMBER+'|'+_CN+r')'
                   r'\s*(?:'+units.UNIT_PATTERN+r')?(?=[。，,\s；;]|$)')


def adjacent(body):
    body=_TRANSLATE.sub(lambda m:_SYMBOLS[m[0]],body.translate(base._NORMALIZE))
    # A marker belongs to the math span, not to surrounding Chinese prose.
    body=re.sub(r'\$([^$\n]*[<>≤≥≠][^$\n]*)\$',r'，\1，',body)
    body=re.sub(r'(?<=[<>≤≥≠])[ \t]*\n|\n[ \t]*(?=[<>≤≥≠])',' ',body)
    body=re.sub(r'(?<![假倘])若\s*(?=[0-9(+-])','假设 ',body)
    yield from units._adjacent(body,relation=RELATION,caution=_CAUTION)


_ARROW = re.compile(r'\\(?:Rightarrow|Leftrightarrow|implies)\b|⇒|⇔')
_AFFINE = re.compile(r'([+-]?(?:'+base._LITERAL+r')?)\*?([a-zA-Z])((?:[+-]'+base._LITERAL+r')?)')
_INVERT = {'≤':'≥','≥':'≤','<':'>','>':'<','=':'=','≠':'≠'}


def _bound(a,op,b):
    # Restrict solving to one explicit affine term, with no implicit assumptions.
    if op not in _INVERT:
        return None
    for left,relation,right in ((a,op,b),(b,_INVERT[op],a)):
        match=_AFFINE.fullmatch(left)
        if match:
            factor=base._Reader(match[1]+'1' if match[1] in ('','-','+') else match[1]).value()
            if not factor:
                return None
            offset=base._Reader(match[3] or '0').value()
            bound=(base._Reader(right).value()-offset)/factor
            return match[2],relation if factor>0 else _INVERT[relation],bound
    return None


def _invalid_consequence(old,new,equivalence):
    x,op,n=old
    y,rel,m=new
    if x!=y:
        return False
    # Truth values of two linear predicates are constant on every interval
    # cut by their bounds. Test both endpoints and one point in each gap.
    for v in (n,m,min(n,m)-1,max(n,m)+1,(n+m)/2):
        a,b=_OPS[op](v,n),_OPS[rel](v,m)
        if a and not b or equivalence and b and not a:
            return True
    return False


def _substitute(a,b,solution):
    name,op,value=solution
    if op!='=' or not re.fullmatch(r'[0-9.+*/^()' + name + r'-]+',a+b) or name not in a+b:
        return False
    def compute(text):
        return base._Reader(text.replace(name,'('+str(value)+')')).value()
    return compute(a)!=compute(b)


def derivation_errors(body):
    # Keep the normal pending rows, even for a correct numeric substitution.
    # One solution need not exhaust all roots. Without an explicit statement
    # of the domain we do not silently certify uniqueness or a converse.
    if not _ARROW.search(body) or len(body)>base._LIMIT:
        return
    for sentence in re.split('[。；;\n]',body):
        if _CAUTION.search(sentence) or re.search(r'若|当|已知|在.+域|限制|选取|取正|取负|其中|令|设|只取|因为|条件',sentence):
            continue
        for part in re.split('[，、]',sentence):
            pieces=_ARROW.split(part)
            for first,arrow,last in zip(pieces,_ARROW.findall(part),pieces[1:]):
                sides=[list(adjacent(x.strip('$ '))) for x in (first,last)]
                if any(len(s)!=1 or s[0][-1] for s in sides):
                    continue
                (a,op,b,_),(c,rel,d,_)=[tuple(re.sub(r'\s+','',x) if x else x for x in s[0]) for s in sides]
                try:
                    out=_bound(c,rel,d)
                    if not out:
                        continue
                    prior=_bound(a,op,b)
                    if prior and _invalid_consequence(prior,out,arrow in ('⇔',r'\Leftrightarrow')):
                        yield '一次关系变形后范围、端点或不等号方向不符'
                    elif op=='=' and _substitute(a,b,out):
                        yield '代回原方程不成立'
                except ZeroDivisionError:
                    yield '推导或代回时分母为零'
                except (ValueError,base._Manual):
                    continue


def _radicals(text):
    if len(text)>base._LIMIT:
        raise base._Manual('算式过长')
    def replace(m):
        v=base._Reader(next(x for x in m.groups() if x is not None)).value()
        if m.re is _BAR:
            v=abs(v)
        else:
            if v<0:
                raise base._Manual('根号内为负，需核实实数域条件')
            a,b=math.isqrt(v.numerator),math.isqrt(v.denominator)
            if a*a!=v.numerator or b*b!=v.denominator:
                raise base._Manual('无理数须另核精度及大小关系')
            v=Fraction(a,b)
        return '('+str(v)+')'
    text=re.sub(r'\\(?:left|right)(?=\|)','',text)
    return _BAR.sub(replace,_SQRT.sub(replace,text))


def _numeric(text):
    return units._numeric(_radicals(text))


def _scaled(a,ua,b,ub):
    if ua and ub:
        if ua[0]!=ub[0]:
            raise ValueError('两侧量纲不同')
        return a*ua[1],b*ub[1]
    return a,b


def compare(left,op,right,reason):
    if reason:
        return 'pending',reason
    if op not in _OPS:
        return 'pending','近似值或舍入精度须另核'
    try:
        left,right=_radicals(left),_radicals(right)
        # A symbolic left side must not hide a concrete undefined right side.
        for term in (left,right):
            try:
                units._numeric(term)
            except (base._Manual,ValueError):
                pass
        if op=='=':
            return previous._compare(left,op,right,None)
        a,ua=units._numeric(left)
        b,ub=units._numeric(right)
        if bool(ua)!=bool(ub):
            bare=right if ua else left
            if re.search(r'[%％]\s*$',bare):
                return 'failed','百分比不可与带单位的量或百分点直接比较'
            return 'pending','比较两侧需确认单位是否省略'
        a,b=_scaled(a,ua,b,ub)
        if not _OPS[op](a,b):
            return 'failed','比较关系与实际数值不符'
        return 'checked',''
    except ZeroDivisionError:
        return 'failed','出现除零'
    except base._Manual as exc:
        return ('failed' if str(exc).startswith('根号内为负') else 'pending'),str(exc)
    except ValueError as exc:
        return 'failed',str(exc)


def _cn(value):
    if len(value)>24:
        raise base._Manual('中文数字过长')
    sign=-1 if value.startswith('负') else 1
    main,_,places=value.lstrip('正负').partition('点')
    n=0
    if main and all(c in _CN_VALUES for c in main):
        n=int(''.join(str(_CN_VALUES[c]) for c in main))
    else:
        last=0
        for c in main:
            if c in _CN_VALUES:
                last=_CN_VALUES[c]
            else:
                mul={'十':10,'百':100,'千':1000,'万':10000}[c]
                n=(n+last or 1)*mul if c=='万' else n+(last or 1)*mul
                last=0
        n+=last
    decimal=''.join(str(_CN_VALUES[c]) for c in places)
    return sign*Fraction(str(n)+('.'+decimal if decimal else ''))


def _assertions(text,name,op,grouped=False):
    """Extract affirmative scalar conclusions, excluding unrelated subtotals."""
    if name:
        for hit in _TARGET.finditer(text):
            if hit[1]==name:
                yield hit[2],hit.end(2)
    if op!='=':
        return
    for hit in _SUMMARY.finditer(text):
        if grouped and text[max(0,hit.start()-1):hit.start()]=='组' and hit[0].startswith('均值'):
            continue
        k=1 if hit[1] else 2
        yield hit[k],hit.end(k)


_SOURCE_VALUES=re.compile(r'(?:原始读数|原始观测值|原始数据|原始取数|各项读数|原页有)\s*(?:[是为：:])?\s*('+
                          _NUMBER+r'(?:\s*[、，]\s*'+_NUMBER+r')+)')
_SUM=re.compile(r'(?<![0-9.−\-+/])('+base._LITERAL+r'(?:\s*\+\s*'+base._LITERAL+r')+)\s*=')


def _readings(right,text):
    """A correct mean cannot validate an explicit list with different inputs."""
    try:
        _,tokens=previous._expression(right)
        division=units._division(tokens)
        original=units._summands(division[0]) if division else []
    except (base._Manual,ValueError,ZeroDivisionError):
        return None
    if len(original)<2:
        return None
    for regex,sep in [(_SOURCE_VALUES,r'[、，]'),(_SUM,r'\+')]:
        for hit in regex.finditer(text):
            try:
                presented=[base._Reader(x.translate(base._NORMALIZE)).value() for x in re.split(sep,hit[1])]
            except (base._Manual,ValueError,ZeroDivisionError):
                return '需逐项核实说明中的原始数据'
            if regex is _SUM and sum(presented)!=sum(original):
                continue # e.g. summing individual counts in a denominator
            if sorted(original)!=sorted(presented):
                return '复核记录展开的数据与求平均所用的原始读数不符'
    return None


def _check_result(text,left,op,right,body,readings=None,grouped=False):
    if op not in _OPS:
        return None
    # Only compare a free scalar or mean explicitly defined by this relation.
    # In 2t-3=0, zero is not the numerical value of t.
    if _SIMPLE_NAME.fullmatch(right) and not _SIMPLE_NAME.fullmatch(left):
        left,op,right=right,_INVERT[op],left
    var=_SIMPLE_NAME.fullmatch(left)
    mean=bool(re.fullmatch(r'\\(?:bar|overline)\s*(?:\{[a-zA-Z]\}|[a-zA-Z])[′\']?|平均值|平均数|均值',left))
    if not (var or mean):
        return None
    try:
        expected,unit=_numeric(right)
    except (base._Manual,ValueError,ZeroDivisionError):
        return None
    if not unit:
        # Use a dimensional value attached to the same written chain.
        for a,relation,b,why in adjacent(body):
            if why or relation!='=' or a!=right:
                continue
            try:
                rhs,dim=_numeric(b)
            except (base._Manual,ValueError,ZeroDivisionError):
                continue
            if rhs==expected and dim:
                unit=dim
                break
    if mean or grouped:
        error=readings(right,text,unit) if readings else _readings(right,text)
        if error:
            return error
    claims=list(_assertions(text,var[1] if var else None,op,grouped))
    if not claims and op=='=':
        for hit in _RESULT.finditer(text):
            claims.append((hit[1],hit.end(1)))
    for number,end in claims:
        try:
            val=_cn(number) if re.fullmatch(_CN,number) else _numeric(number.translate(base._NORMALIZE))[0]
            actual=_UNITS.get(units.unit_after(text[end:]))
            if unit and not actual:
                return '复核说明须明确与原式相应的单位'
            if unit and actual and unit[0]!=actual[0]:
                return '复核说明中的单位与原式量纲不符'
            if unit and number.endswith(('%','％')):
                return '复核说明中的百分数与有量纲的结果不符'
            a,b=_scaled(val,actual,expected,unit)
            if not _OPS[op](a,b):
                return '复核说明中的结果与当前算式、单位或范围不符'
        except (base._Manual,ValueError,ZeroDivisionError,KeyError):
            return '复核说明中的结果或量纲无法复算'
    if not claims and op=='=':
        return '可计算的量须在复核结论中给出对应数值及所用单位'
    return None


def review(note,row,sources,repeated,left,op,right,body,readings=None,grouped=False):
    if isinstance(note,dict) and 'targetId' in note:
        if note['targetId']!=row['targetId']:
            return '复核记录关联的教材对象不符'
        note={k:v for k,v in note.items() if k!='targetId'}
    problem=previous._review(note,row,sources,repeated)
    if problem:
        return problem
    text=note['result']
    for a,rel,b,reason in adjacent(text):
        if compare(a,rel,b,reason)[0]=='failed':
            return '复核说明中的比较或等式不成立'
    return _check_result(text,left,op,right,body,readings,grouped)
