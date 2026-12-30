"""3.2 audit of displayed calculations. No text is ever evaluated as code."""
from fractions import Fraction
from hashlib import sha256
import json
import re

from steps31 import (_Reader, _Manual, _NORMALIZE, _RELATION, _SEPARATORS,
                     _END, _pieces, _segments)

# Scale is relative to the first unit of the same dimension. Keep e.g. mL and
# m apart, and keep absolute percentage points out of percentage conversions.
UNITS = {}
for _dimension, _scales in {
        'length':{1:'毫米 mm',10:'厘米 cm',1000:'米 m',1000000:'千米 公里 km'},
        'area':{1:'平方毫米 mm²',100:'平方厘米 cm²',1000000:'平方米 m²'},
        'volume':{1:'毫升 ml mL 立方厘米 cm³',1000:'升 L l',1000000:'立方米 m³'},
        'time':{1:'毫秒 ms',1000:'秒 s',60000:'分钟 min',3600000:'小时 h'},
        'mass':{1:'毫克 mg',1000:'克 g',1000000:'公斤 千克 kg',1000000000:'吨 t'},
        'money':{1:'元',10000:'万元',100000000:'亿元'},
        'points':{1:'个百分点 百分点'},
        'ratio':{1:'% ％ 百分比'},
        'area-unit':{1:'平方单位'},
        'count':{1:'件'},'persons':{1:'人'},'score':{1:'分'},'scalar':{1:'1'}
}.items():
    for _scale, _aliases in _scales.items():
        for _name in _aliases.split():
            UNITS[_name]=(_dimension,_scale)
UNIT_PATTERN='|'.join(re.escape(k) for k in sorted(UNITS,key=len,reverse=True) if k!='1')
UNIT_PATTERN=r'(?:'+UNIT_PATTERN+r')(?![a-zA-Z²³])'
_SPACING=r'(?:\s|\\(?:[,!;: ]|quad\b|qquad\b|thinspace\b))*'
_UNIT_TOKEN=_SPACING+r'(?:\\(?:mathrm|text)\s*\{\s*('+UNIT_PATTERN+r')\s*\}|('+UNIT_PATTERN+r'))'
_AFTER=re.compile(_UNIT_TOKEN)
_SUFFIX=re.compile(r'(?<=[\d%)}])'+_UNIT_TOKEN+r'\s*$')


def unit_after(text):
    match=_AFTER.match(text)
    return (match[1] or match[2]) if match else None



def same_unit(left,right):
    return left==right or (left in UNITS and UNITS[left]==UNITS.get(right))


def check_scales(base,rule,*,registry=UNITS):
    if base not in registry:
        raise ValueError('基准单位未验证，核实量纲和换算前请使用自评')
    if rule.get('allowPercent') and base!='1':
        raise ValueError('百分数只能作为无量纲比值输入，须核对单位')
    units=rule.get('units')
    if not units:
        return
    if units.get(base)!=1:
        raise ValueError('判分表中的基准单位须按一倍处理')
    dimension,scale=registry[base]
    for name,multiplier in units.items():
        if name not in registry:
            raise ValueError('未验证的换算单位 '+name+'，请改用自评')
        kind,factor=registry[name]
        if kind!=dimension or Fraction(str(multiplier))!=Fraction(factor,scale):
            raise ValueError('单位 '+name+' 的量纲或换算倍率错误')


def _strip(tokens):
    """Drop only matched groups that enclose the entire token range."""
    while tokens and tokens[0] in ('(','{') and _end(tokens,0)==len(tokens):
        tokens=tokens[1:-1]
    return tokens


def _end(tokens,start):
    level=0
    for i in range(start,len(tokens)):
        level+=(tokens[i] in ('(','{'))-(tokens[i] in (')','}'))
        if level==0:
            return i+1
    return None


def _outer(tokens,operators):
    level=0
    for i,t in enumerate(tokens):
        level+=(t in ('(','{'))-(t in (')','}'))
        if not level and t in operators and i and tokens[i-1] not in ('+','-','*','/','^'):
            yield i


def _multiplications(text):
    # Accept a TeX fraction next to a parenthesized sum, in either order.
    # Do not change the ambiguous syntax 8/2(2+2).
    text=re.sub(r'\\(?:left|right)\b','',text)
    return re.sub(r'(?<=\})\s*(?=\()|(?<=\))\s*(?=\\[dt]?frac\b)','*',text)


def _division(tokens,allow_product=True):
    tokens=_strip(tokens)
    if not tokens:
        return None
    if tokens[0].endswith('frac'):
        n=_end(tokens,1)
        if n and _end(tokens,n)==len(tokens):
            return _strip(tokens[1:n]),_strip(tokens[n:])
    if not list(_outer(tokens,'+-')):
        slash=list(_outer(tokens,'*/'))
        if len(slash)==1 and tokens[slash[0]]=='/':
            n=slash[0]
            return _strip(tokens[:n]),_strip(tokens[n+1:])
        products=list(_outer(tokens,'*'))
        if allow_product and len(products)==1:
            n=products[0]
            a,b=_strip(tokens[:n]),_strip(tokens[n+1:])
            for factor,total in ((a,b),(b,a)):
                frac=_division(factor,allow_product=False)
                if frac and _value(frac[0])==1:
                    return total,frac[1]
    return None


def _value(tokens):
    return _Reader(' '.join(tokens)).value()


def _summands(tokens):
    """Keep repeated readings, signs and nested sums separate."""
    tokens=_strip(tokens)
    cuts=list(_outer(tokens,'+-'))
    if not cuts:
        return [_value(tokens)]
    result=[]
    start=0
    for end in cuts+[len(tokens)]:
        terms=_summands(tokens[start:end])
        if start and tokens[start-1]=='-':
            terms=[-x for x in terms]
        result.extend(terms)
        start=end+1
    return result


def check_expansions(prefix,op,readings):
    """Walk every numeric expression leading to the selected conclusion.

    A term such as (x+y+z)/3 records the actual observations. A quotient
    written as 3000/3 records only a subtotal and an observation count.
    """
    if op not in ('mean','median','sum'):
        return
    prefix=re.sub(r'\\[,!; ]',' ',prefix.translate(_NORMALIZE)).rstrip()
    if not prefix.endswith('='):
        return
    # Separate clauses may be other subquestions (e.g. median after mean).
    chain=_SEPARATORS.split(re.split(r'[。！？；;]',prefix)[-1])[-1].split('=')
    expected=sorted(readings)
    if op=='median':
        n=len(expected)
        expected=expected[(n-1)//2:n//2+1]
    for expression in reversed(chain[:-1]):
        expression=re.sub(r'^[一-鿿\s]+[：:]?', '',expression.strip()).strip('$ ')
        try:
            reader=_Reader(_multiplications(expression))
            reader.value()  # Validate grammar and bounds before decomposition.
            tokens=reader.tokens
            if op=='sum':
                numerator,denominator=tokens,1
            else:
                fraction=_division(tokens)
                if not fraction:
                    continue
                numerator,divisor=fraction
                denominator=_value(divisor)
            terms=_summands(numerator)
        except (_Manual,ZeroDivisionError):
            continue
        if len(terms)>1 and (sorted(terms)!=expected or denominator!=(1 if op=='sum' else len(expected))):
            raise ValueError('展开式与原题独立取数、项数或分母不符')
        if op=='mean' and len(terms)==1 and terms[0]==sum(expected) and denominator!=len(expected):
            raise ValueError('取数总和与均值分母不匹配')


def _fields(value,path=(),relation=_RELATION):
    """Only teaching content, not review metadata, digests or internal keys."""
    if isinstance(value,str):
        if relation.search(value) or '＝' in value:
            yield path,value
    elif isinstance(value,list):
        for i,v in enumerate(value):
            yield from _fields(v,(*path,i),relation)
    elif isinstance(value,dict):
        for k,v in value.items():
            if k not in {'review','sourceRefs','id','version','questionId','pointId',
                         'partId','origin','kind','type','expected','prompt','options'}:
                yield from _fields(v,(*path,k),relation)


def _locations(course,relation=_RELATION):
    for q in course.get('questions',[]):
        for path,body in _pieces(q.get('answer',{}).get('blocks',[])):
            yield 'answer',q['id'],path,body,q.get('prompt',[])
    for c in course.get('chapters',[]):
        for section in c.get('sections',[]):
            sid=section['id']
            for path,body in _pieces(section.get('blocks',[])):
                yield 'body',sid,path,body,None
            for path,body in _fields(section.get('teaching'),relation=relation):
                yield 'teaching',sid,path,body,None
    for sid,data in course.get('deepReading',{}).items():
        for path,body in _fields(data,relation=relation):
            yield 'deepReading',sid,path,body,None
    for category,scope in [('questions','activeQuestion'),('sections','activeSection')]:
        for tid,data in course.get('active',{}).get(category,{}).items():
            for path,body in _fields(data,relation=relation):
                yield scope,tid,path,body,None
    for i,item in enumerate(course.get('recallItems',[])):
        for path,body in _fields(item,relation=relation):
            yield 'recall',item.get('sectionId',''),(item.get('id',i),*path),body,item.get('prompt')


def _adjacent(body,**grammar):
    # Each complete inline formula or side of an implication is independent.
    # Do not turn text inside a summation subscript into a free equation.
    body=re.sub(r'\$([^$\n]*[=＝≈][^$\n]*)\$',r'，\1，',body)
    body=re.sub(r'\\(?:quad|qquad)\b',' ',body)
    body=re.sub(r'\\(?:Rightarrow|Leftrightarrow|implies)\b|⇒|⇔','，',body)
    body=re.sub(r'_(\{[a-zA-Z])\s*=\s*(\d+\})',r'_\1≔\2',body)
    body=re.sub(r'\([+-]?[a-zA-Z]\s*,\s*[+-]?[a-zA-Z]\)',lambda m:m[0].replace(',','‧'),body)
    body=re.sub(r'(?<=[0-9a-zA-Z])\s*(?:与|及|和)\s*(?=[a-zA-Z]\s*=)','，',body)
    for left,op,right,reason in _segments(body,preserve_units=True,**grammar):
        left=re.sub(r'^[一-鿿\s]*(?:计算|再算|得出|减少|增加|增长|降低|带来|包含|等于|约占)了?\s*(?=\d)','',left)
        right=re.sub(r'(?<=\d)\s*的(?:消费|投资|支出|增长|减少|增加|变化|增量)$','',right)
        yield left.replace('≔','=').replace('‧',','),op,right.replace('≔','=').replace('‧',','),reason


def _numeric(text):
    text=_multiplications(text.strip())
    suffix=_SUFFIX.search(text)
    if suffix:
        name=suffix[1] or suffix[2]
        if name not in ('%','％'):
            return _Reader(text[:suffix.start()]).value(),UNITS[name]
    return _Reader(_END.sub('',text)).value(),None


def _compare(left,op,right,reason):
    if op!='=':
        return 'pending','近似值或舍入精度须另核'
    if reason:
        return 'pending',reason
    try:
        a,ua=_numeric(left)
        b,ub=_numeric(right)
        if ua:
            if not ub:
                return 'pending','等号两侧单位是否一致需另核'
            if ua[0]!=ub[0]:
                return 'failed','两侧量纲不同'
            a*=ua[1]
            b*=ub[1]
        if a!=b:
            return 'failed','两侧数值不一致'
    except ZeroDivisionError:
        return 'failed','出现除零'
    except (_Manual,ValueError) as exc:
        return 'pending',str(exc)
    return 'checked',''


def inspect_course(course,report):
    reviews=course.get('calculationReviews',{})
    if not isinstance(reviews,dict):
        raise ValueError('calculationReviews 须按核查位置登记复核依据')
    report.update(reviewedSteps=0,pendingSteps=0,failedSteps=0)
    for scope,tid,path,body,context in _locations(course):
        for ordinal,(left,op,right,reason) in enumerate(_adjacent(body),1):
            status,reason=_compare(left,op,right,reason)
            if status=='checked':
                report['checkedSteps']+=1
                continue
            key=sha256(json.dumps([scope,tid,path,ordinal,body,context],ensure_ascii=False,
                                  separators=(',',':'),sort_keys=True).encode('utf8')).hexdigest()
            if status=='failed':
                where='.'.join(map(str,path))
                report['errors'].append(f'{tid} {scope} {where} 第{ordinal}处等号{reason}')
            else:
                report['uncheckedSteps']+=1
                note=reviews.get(key)
                if isinstance(note,str) and len(note.strip())>=8:
                    status='reviewed'
            row=dict(targetId=tid,scope=scope,path=list(path),ordinal=ordinal,status=status,
                     reason=reason,key=key,expression=left+op+right)
            if scope in ('answer','activeQuestion'):
                row['questionId']=tid
            report[status+'Steps']+=1
            report['stepReview'].append(row)


def unit_probes(rule,base,expected,*,registry=UNITS):
    """Build expected input pairs independently of the declared multipliers."""
    if not rule.get('units'):
        return []
    tolerance=Fraction(str(rule.get('tolerance',0)))
    _,scale=registry[base]
    probes=[]
    for name in rule['units']:
        ratio=Fraction(registry[name][1],scale)
        for value,status in [(expected,'correct'),(expected+tolerance+1,'incorrect')]:
            x=value/ratio
            if x.denominator==1 and abs(x.numerator)<=9007199254740991:
                text=str(x.numerator)
            elif rule.get('allowFraction'):
                text=f'{x.numerator}/{x.denominator}'
            else:
                try:
                    text=str(float(x))
                    if Fraction(text)!=x or (x.denominator==1 and abs(x)>9007199254740991):
                        continue  # Non-terminating exact conversion requires a fraction.
                except (OverflowError,ValueError):
                    continue
            probes.append([text+name,status])
    # Unknown or dimensionally incompatible input must never earn a score.
    probes.append(['1'+('kg' if registry[base][0]!='mass' else 'mm'),'invalid-input'])
    return probes
