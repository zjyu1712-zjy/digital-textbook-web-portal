"""3.6. Bind each weight to its group first, then verify the written work.

Use the bounded rational reader. An undetermined role must not be chosen to
make a convenient denominator fit. A review is separate from a field proof.
"""
from collections import Counter
import re
import steps31 as base
import steps32 as units
import steps33 as sums
import steps34 as earlier
import steps35 as prior
from steps34 import RELATION, compare, derivation_errors

_MEAN=r'加权(?:平均[值数分]?|均[值分])'
_EXPLICIT=re.compile(_MEAN+r'\s*(?:为|是|得|等于|[：:])\s*(?=[(（\\0-9])')


def adjacent(body):
    # Preserve numerical equalities and also require a receipt for the role
    # of the denominator, even when “为” hides the name of the statistic.
    for left,op,right,reason in earlier.adjacent(body):
        if (not reason and op=='=' and _EXPLICIT.search(body) and not re.fullmatch(_MEAN,left)
                and earlier.compare(left,op,right,None)[0]=='checked'):
            try:
                _,tokens=sums._expression(left)
                division=units._division(tokens)
                if division and _products(division[0]):
                    reason='加权公式算术成立时仍须核实原组权重与分母'
            except (base._Manual,ValueError,ArithmeticError):
                pass
        yield left,op,right,reason


_WEIGHT=re.compile(r'加权|各组人数|权重|频数')
_HEAD=re.compile(r'(人数|频数|权重|组均值|组均分|各组均值|各组取值|各组分值|各组均分)\s*(?:分别|依次)?\s*(?:是|为|等于|[:：])\s*')
_SCALAR=re.compile('('+earlier._NUMBER+'|'+earlier._CN+r')\s*(人|名|件|个|次|分)?')
_NEXT=re.compile(r'\s*(?:、|，|,|和|及|与|以及)\s*')
_GROUP_VALUE={'组均分','组均值','各组均分','各组均值','各组取值','各组分值'}


def mean(xs):
    if len(xs)<4 or len(xs)%2:
        raise ValueError('各组须分别提供权重与数值')
    weights,values=xs[::2],xs[1::2]
    total=sum(weights)
    if min(weights)<0 or total<=0:
        raise ValueError('此规则仅适用于非负权重且权重和为正的加权平均')
    result=sum(w*v for w,v in zip(weights,values))/total
    if not min(values)<=result<=max(values):
        raise ValueError('加权均值超出分组数值范围')
    return result


def _products(tokens):
    terms=sums._terms(tokens)
    if len(terms)<2:
        return []
    pairs=[]
    for sign,term in terms:
        pair=sums._two_factors(units._strip(term))
        if sign!=1 or not pair:
            return []
        pairs.append(tuple(units._value(t) for t in pair))
    return pairs


def _denominator(tokens,weights):
    d=units._value(tokens)
    if d<=0 or any(x<0 for x in weights) or sum(weights)!=d:
        raise ValueError('加权分母须等于正的实际权重和')
    terms=units._summands(tokens)
    if len(terms)>1 and Counter(terms)!=Counter(weights):
        raise ValueError('分母各项须逐一对应原组权重')


def _roles(text):
    columns={}
    text=text.translate(base._NORMALIZE)
    for m in _HEAD.finditer(text):
        pos=m.end()
        values=[]
        while (item:=_SCALAR.match(text,pos)):
            x=item[1]
            v=earlier._cn(x) if re.fullmatch(earlier._CN,x) else base._Reader(x).value()
            if m[1] in ('人数','频数') and v.denominator!=1:
                raise ValueError('人数或频数必须为整数')
            values.append(v)
            sep=_NEXT.match(text,item.end())
            if not sep:
                break
            pos=sep.end()
        if len(values)<2:
            continue
        k='values' if m[1] in _GROUP_VALUE else 'weights'
        if k in columns and columns[k]!=values:
            raise ValueError('复核中存在多组冲突的权重或均值')
        columns[k]=values
    return columns


def _oriented(pairs,weights):
    if len(weights)!=len(pairs):
        raise ValueError('组数与明确列出的权重个数不一致')
    values=[]
    for (a,b),w in zip(pairs,weights):
        if w not in (a,b):
            raise ValueError('该组乘项没有包含对应权重')
        values.append(b if a==w else a)
    return values


def _review_inputs(expression,text,unit):
    try:
        result,tokens=sums._expression(expression)
        split=units._division(tokens)
        roles=_roles(text)
        declared='weights' in roles or '加权' in text
        if not split:
            if declared:
                raise ValueError('须明确展开每个权重、数值和分母')
            return prior._readings(expression,text,unit)
        top,bottom=split
        pairs=_products(top)
        if not pairs and not declared and (not _WEIGHT.search(text) or len(sums._terms(top))<2):
            return prior._readings(expression,text,unit)
        if not pairs:
            raise ValueError('分项权重或取值缺失，须还原逐组乘积')
        if 'weights' not in roles:
            raise ValueError('须按分子各组顺序列出人数、频数或权重')
        weights=roles['weights']
        values=_oriented(pairs,weights)
        if roles.get('values',values)!=values:
            raise ValueError('组均值与复核说明的组序或数值不符')
        _denominator(bottom,weights)
        for m in re.finditer(r'(?:分母|权重和|总人数)\s*(?:为|是|等于|[=:：])?\s*([+-]?\d[\d.+\-*/() ]*)',text.translate(base._NORMALIZE)):
            _denominator(base._Reader(m[1]).tokens,weights)
        if mean([n for pair in zip(weights,values) for n in pair])!=result:
            raise ValueError('加权均值与逐组代回不符')
        prior._subtotals(text,unit,units._value(top),sum(weights))
        prior._check_lists(text,values,unit)
    except (base._Manual,ArithmeticError,ValueError) as exc:
        return '加权均值须逐组核对取数、量纲和分母 '+str(exc)


def review(note,row,sources,repeated,left,op,right,body):
    def readings(expression,text,unit):
        context='加权。' if '加权' in body else ''
        return _review_inputs(expression,context+note['method']+'。'+text,unit)
    # A mean can be written either side of the equality. Keep the actual
    # expression and its key intact in the review row.
    if op=='=' and re.fullmatch(r'(?:加权)?(?:平均数|平均值|均值)|\\(?:bar|overline)\s*(?:\{[a-zA-Z]\}|[a-zA-Z])',right):
        left,right=right,left
    if re.fullmatch(_MEAN,left):
        left='均值'
    elif re.fullmatch(_MEAN,right) and op=='=':
        left,right='均值',left
    elif _EXPLICIT.search(body) and op=='=' and earlier.compare(left,op,right,None)[0]=='checked':
        try:
            _,tokens=sums._expression(left)
            split=units._division(tokens)
            if split and _products(split[0]):
                left,right='均值',left
        except (base._Manual,ValueError,ArithmeticError):
            return '加权表达式须核实算术和输入依据'
    grouped=op=='=' and isinstance(note,dict) and bool(re.search('加权|权重|组均值',
            body+'。'+str(note.get('result',''))+'。'+str(note.get('method',''))))
    return earlier.review(note,row,sources,repeated,left,op,right,body,readings,grouped)


def _check_groups(spec,ledger,prompt,tokens,xs,*,scaled=False):
    refs=ledger.get('groups')
    if not isinstance(refs,list) or len(refs)*2!=len(xs):
        raise ValueError('须提供全部权重和数值所属组别')
    anchors=[]
    for i,item in enumerate(refs):
        if (not isinstance(item,dict) or set(item)!={'name','weight','value'}
            or not isinstance(item['name'],str) or not item['name'].strip()
            or prompt.count(item['name'])!=1
            or any(type(item[k]) is not int for k in ('weight','value'))
            or spec['indices'][2*i:2*i+2]!=[item['weight'],item['value']]):
            raise ValueError('须按原件给出唯一组名及对应的权重、取值位置')
        anchors.append(prompt.index(item['name']))
    if len(set(anchors))!=len(refs):
        raise ValueError('重复组名不能替代另一组')
    anchors=sorted(anchors)+[len(prompt)]
    weight_units=[]
    for item in refs:
        a=prompt.index(item['name'])
        b=anchors[anchors.index(a)+1]
        w,v=tokens[item['weight']],tokens[item['value']]
        if not (a+len(item['name'])<=min(w.start(),v.start()) and max(w.end(),v.end())<=b):
            raise ValueError('加权取数跨越指定组别')
        if scaled:
            continue  # Unit normalization is handled by the 3.7 caller.
        if not units.same_unit(units.unit_after(prompt[v.end():]) or '1',ledger['unit']):
            raise ValueError('原题组均值与结果量纲或尺度不一致')
        count=units.unit_after(prompt[w.end():]) or '1'
        if count not in ('人','件','1'):
            raise ValueError('权重须标明同单位的组人数、件数或无量纲数')
        weight_units.append(count)
    if scaled:
        return
    if len(set(weight_units))!=1 or weight_units[0]!='1' and any(w.denominator!=1 for w in xs[::2]):
        raise ValueError('权重单位不统一或样本量并非整数')


def trace(blocks,row,prefix,spec,ledger,prompt,tokens,xs,neighbors,*,scaled=False):
    if not scaled:
        _check_groups(spec,ledger,prompt,tokens,xs)
    elif ledger.get('decimals') is not None:
        # Read the exact expression to the left of the final rounded value.
        # The adjacent-relation verifier still requires a separate rounding review.
        prefix=re.sub(r'(?:≈|\\approx)\s*$','=',prefix)
    weights=xs[::2]
    pairs=Counter(tuple(sorted(p)) for p in zip(weights,xs[1::2]))
    total=mean(xs)*sum(weights)
    fences=[prefix.rfind(q)+len(q) for q in neighbors if isinstance(q,str) and q and prefix.count(q)==1]
    if fences:
        prefix=prefix[max(fences):]
        row=dict(row,blocks=[])
    expanded=divided=False
    for _,expr in sums._previous_expressions(blocks,row.get('blocks',[]),row['conclusion'],prefix):
        try:
            split=units._division(expr)
            top=split[0] if split else expr
            terms=_products(top)
            if terms:
                if Counter(tuple(sorted(p)) for p in terms)!=pairs:
                    raise ValueError('解析中的加权乘项未对应原题分组')
                expanded=True
            elif len(sums._terms(top))>1:
                # A subtotal can be written as the exact list of individual
                # products or as the list of weights. Equal sums alone do not suffice.
                actual=Counter(units._summands(top))
                products=Counter(w*v for w,v in zip(weights,xs[1::2]))
                if actual not in (products,Counter(weights)):
                    raise ValueError('分项小计或展开分母与原组取数不符')
            if split:
                _denominator(split[1],weights)
                if units._value(top)!=total:
                    raise ValueError('加权分子与原题的分组总和不符')
                divided=expanded
        except (base._Manual,ArithmeticError) as exc:
            raise ValueError('加权过程暂不能核实') from exc
    if not expanded or not divided:
        raise ValueError('需展开原组权重与数值的乘积并核实相除过程')
