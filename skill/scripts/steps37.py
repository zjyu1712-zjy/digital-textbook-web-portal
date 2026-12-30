"""Exact scales for profile 3.7. Never infer an unknown unit from the expected answer."""
from fractions import Fraction
import re

import steps31 as arithmetic
import steps32 as legacy
import steps34
import steps36
from steps36 import adjacent, RELATION, derivation_errors

UNITS=dict(legacy.UNITS)
for _prefix,_n in [('',1),('百',100),('千',1000),('万',10000),('十万',100000),('百万',1000000),('千万',10000000),('亿',100000000)]:
    for _name,_dim in [('人','persons'),('名','persons'),('件','count'),('户','household'),
                       ('元','money'),('人次','visits'),('吨','mass')]:
        UNITS[_prefix+_name]=(_dim,_n*(10**9 if _name=='吨' else 1))
UNITS.update({'天':('time',86400000),'日':('time',86400000),'周':('time',604800000)})
for _numerator,_denominators in [('元 万元 千元 亿元','件 人 户 小时'),('克 千克 公斤 吨','小时 分钟 秒 人'),
                                 ('米 千米 公里','小时 分钟 秒')]:
    for _a in _numerator.split():
        for _b in _denominators.split():
            _dx,_ax=UNITS[_a]
            _dy,_by=UNITS[_b]
            UNITS[_a+'/'+_b]=(_dx+'/'+_dy,Fraction(_ax,_by))

UNIT_PATTERN='(?:'+'|'.join(re.escape(k) for k in sorted(UNITS,key=lambda k:(-len(k),k)) if k!='1')+r')(?![a-zA-Z²³])'
_TOKEN=legacy._SPACING+r'(?:\\(?:mathrm|text)\s*\{\s*('+UNIT_PATTERN+r')\s*\}|('+UNIT_PATTERN+r'))'
_AFTER=re.compile(_TOKEN)
_SUFFIX=re.compile(r'(?<=[\d%)}])'+_TOKEN+r'\s*$')
_END=re.compile(r'^(?:$|[、,，。；;：:）)\]】？！\s]|和|与|及|或|以及|且|的|为|有|是|时|均|平均|每|合计|共计|分别|相加|之和|计算|各|取|约|[一二三四五六七八九十两\d]+次)')
_COUNT={'persons','count','household','visits'}


def unit_after(s):
    m=_AFTER.match(s)
    return m[1] or m[2] if m else None


def same_unit(a,b):
    return a==b or (a in UNITS and UNITS[a]==UNITS.get(b))


def check_scales(base,rule):
    legacy.check_scales(base,rule,registry=UNITS)


def _unit_of(token,prompt,*,strict=False):
    if token[0].endswith('%'):
        return '%'
    tail=prompt[token.end():]
    parsed=_AFTER.match(tail)
    rest=tail[parsed.end():] if parsed else tail
    # Unsupported suffixes (even those with a known prefix) are not empty.
    if (strict and not _END.match(rest.lstrip()) or
            not strict and not parsed and re.match(r'\s*[A-Za-z一-鿿]',tail)
            and not _END.match(tail.lstrip()) or
            parsed and re.match(r'\s*(?:/|每|[千百万元亿]|次|民币|口|桶|次方)',rest)):
        raise ValueError('数值后的单位或数量级无法确认，请逐项核实')
    return parsed[1] or parsed[2] if parsed else None


def _convert(value,observed,target):
    if not observed:
        return value
    if observed in ('%','％') and target=='1':
        return value  # Token parser already stored the fraction.
    dim,scale=UNITS[observed]
    other,base=UNITS[target]
    if dim!=other:
        raise ValueError('原始取数与声明的结果量纲不同')
    return value*scale/base


def normalized(spec,ledger,prompt,tokens,raw):
    """Keep tokens and source positions unchanged. Only work on exact copies."""
    op=spec['op']
    target=ledger['unit']
    if op not in {'weightedMean','sum','mean','median','difference','ratio','income','outputChange'}:
        return raw
    values=list(raw)
    positions=spec['indices']
    if op=='weightedMean':
        dimensions=set()
        steps36._check_groups(spec,ledger,prompt,tokens,raw,scaled=True)
        for j,pos in enumerate(positions):
            u=_unit_of(tokens[pos],prompt,strict=True)
            if j%2:
                values[j]=_convert(values[j],u or '1',target)
                continue
            dim,scale=UNITS[u or '1']
            if dim not in _COUNT and dim not in ('scalar','ratio'):
                raise ValueError('人数、件数或无量纲权重的量纲无法确认')
            if dim in _COUNT:
                values[j]*=scale
                if values[j].denominator!=1:
                    raise ValueError('换算后的计数权重必须为整数')
            dimensions.add(dim)
        if len(dimensions)!=1:
            raise ValueError('权重单位不齐或量纲不一致')
        return values
    start=1 if op in ('income','outputChange') else 0
    labels=[_unit_of(tokens[i],prompt) for i in positions[start:]]
    known={UNITS[u] for u in labels if u}
    if None in labels and len(known)>1:
        raise ValueError('原题混用不同单位，须逐个核对省略的量纲')
    if op=='ratio':
        if not known:
            return values
        if None in labels or target!='1' or len({d for d,_ in known})!=1:
            raise ValueError('比值的两项须有明确、同量纲的单位')
        for j,u in enumerate(labels):
            if UNITS[u][0]!='ratio':
                values[j]*=UNITS[u][1]
        return values
    for j,u in enumerate(labels,start):
        if not u and known:
            # A shared unit at the end may qualify a preceding list. A single
            # explicit model datum may also set the unit of the intercept.
            u=labels[-1]
            if not u and next(iter(known))!=UNITS[target]:
                raise ValueError('须明确各取数所用单位后再换算')
            if u in ('%','％'):
                raise ValueError('须逐项标明百分数')
        values[j]=_convert(values[j],u,target)
    return values


_ADDEND=re.compile(r'([+-]?)\s*('+arithmetic._LITERAL+')'+_TOKEN)


def _quantity_sum(term):
    # Match only complete, bounded lists. Missing units stay unresolved.
    position=count=0
    first=None
    total=Fraction(0)
    while position<len(term) and count<100 and len(term)<=arithmetic._LIMIT:
        token=_ADDEND.match(term,position)
        if not token or (count and not token[1]):
            return None
        unit=UNITS[token[3] or token[4]]
        if unit[0]=='ratio':
            return None
        if first and unit[0]!=first[0]:
            raise ValueError('换算前各项量纲不一致')
        first=first or unit
        total+=arithmetic._Reader(token[1]+token[2]).value()*unit[1]/first[1]
        position=token.end()
        while position<len(term) and term[position].isspace():
            position+=1
        count+=1
    if count>=2 and position==len(term):
        return total,first


def _numeric(term):
    term=legacy._multiplications(steps34._radicals(term.strip()))
    mixed=_quantity_sum(term)
    if mixed:
        return mixed
    suffix=_SUFFIX.search(term)
    if suffix and (suffix[1] or suffix[2]) not in ('%','％'):
        return arithmetic._Reader(term[:suffix.start()]).value(),UNITS[suffix[1] or suffix[2]]
    return legacy._numeric(term)


def compare(left,op,right,reason):
    if reason or op not in steps34._OPS:
        return steps36.compare(left,op,right,reason)
    try:
        a,ua=_numeric(left)
        b,ub=_numeric(right)
        if ua and ub:
            a,b=steps34._scaled(a,ua,b,ub)
        elif not ua and ub and op=='=' and re.search(r'(?<=\d)\s*[-+*/^()]|\\(?:[dt]?frac|times|div|cdot)|[*/]',left):
            # The unit may be written once after an arithmetic expression.
            # A relative percentage must not become an absolute point change.
            if ub[0]=='points' and '%' in left:
                return 'failed','百分比与百分点不能直接等同'
            if left.rstrip().endswith('%') and not re.search(r'[*/]',left):
                return 'failed','百分比不能直接作为有量纲的终值'
        else:
            return steps36.compare(left,op,right,reason)
        if not steps34._OPS[op](a,b):
            return 'failed','单位换算后数值关系不成立'
        return 'checked',''
    except ZeroDivisionError:
        return 'failed','出现除零'
    except arithmetic._Manual:
        return steps36.compare(left,op,right,reason)
    except ValueError as exc:
        return 'failed',str(exc)


def review(note,row,sources,repeated,left,op,right,body):
    if isinstance(note,dict):
        for key in ('method','result'):
            text=note.get(key)
            if not isinstance(text,str):
                continue
            for a,rel,b,reason in adjacent(text):
                if compare(a,rel,b,reason)[0]=='failed':
                    return '复核说明中的数值或量纲不一致'
            if re.search(r'\d\s*(?:百|千|万|亿)(?:人|名|件|户)',text) and re.search(r'加权|人员|人数|频数|权重',text+body):
                return '请在逐组复核中按基础单位列明换算后的人数、件数或频数'
    return steps36.review(note,row,sources,repeated,left,op,right,body)
