"""3.3 per-occurrence calculations. Keep private review material out of final HTML."""
from collections import Counter
from hashlib import sha256
import json
import re
import unicodedata

import steps32 as prev
from steps31 import _Manual, _Reader


def receipt(row, source_id, locator, method, result):
    """Format an already examined step. Produces no review content by itself."""
    return dict(status='verified', expression=row['expression'], sourceId=source_id,
                locator=locator, method=method, result=result, issues=[])


def _hash(data):
    return sha256(json.dumps(data, ensure_ascii=False, sort_keys=True,
                             separators=(',', ':')).encode('utf8')).hexdigest()


def _normal(text):
    return re.sub(r'[\W_]', '', unicodedata.normalize('NFKC', text)).casefold() if isinstance(text,str) else ''


_UNRESOLVED = re.compile(
    r'有误|错误|不成立|无法确认|不确定|不一致|存在疑|尚未|存疑|待补|待核|待验|另核|未核|未复核|未通过|'
    r'以后再|还要核|需要检查|(?:仍|尚)?需(?:要)?(?:再|另|重新)?(?:复核|核对|确认|补充|检查)|'
    r'待复|不正确|不通过|无法核|不可靠|有疑问|未解决|有问题|未确定|未能|待确认|待检查|'
    r'pending|todo|unverified|incorrect|notverified|failed|needsreview|notchecked|unresolved|wrong')
_EMPTY = re.compile(r'(?:已|经|由|完成|全部|逐项|逐条|重新|本步|本次|此处|步骤|本题|该题|算式|'
                    r'公式|数值|结果|数据|推导|计算|单位|均|没有问题|核查|核对|复算|复核|检查|验证|'
                    r'确认|审阅|通过|符合要求|无误|正确|一致|完毕|同上|见上文|略)+')


def _review(obj, row, sources, repeated):
    if not isinstance(obj,dict):
        return '缺少结构化复核记录'
    fields={'status','expression','sourceId','locator','method','result','issues'}
    if set(obj)!=fields or obj['status']!='verified' or obj['issues']!=[]:
        return '复核记录不完整、未确认或仍有疑问'
    if obj['expression']!=row['expression']:
        return '复核结论未对应当前算式'
    sid=obj['sourceId']
    loc=_normal(obj['locator'])
    if not isinstance(sid,str) or sid not in sources or len(loc)<2 or not any(
            r['sourceId']==sid and (not r['locator'] or loc.startswith(_normal(r['locator']))) for r in row['sources']):
        return '核查来源或位置与原资料不符'
    if not isinstance(obj['result'],str) or len(obj['result'])>8192:
        return '核查结论缺失或超过核查范围'
    method, result = _normal(obj['method']), _normal(obj['result'])
    if (len(method)<4 or not 8<=len(result)<=4096 or len(set(result))<5 or method==result or
            result==_normal(row['expression']) or _EMPTY.fullmatch(result) or
            _UNRESOLVED.search(result) or _UNRESOLVED.search(method) or
            any('?' in unicodedata.normalize('NFKC', obj[k]) for k in ('method','result'))):
        return '核查方法或结果空泛、含未解决的矛盾或疑问'
    for left,op,right,reason in prev._adjacent(obj['result']):
        if _compare(left,op,right,reason)[0]=='failed':
            return '核查结果自身含有矛盾的数值等式'
    if repeated[result]>1:
        return '多处复用同一结论，请逐项说明原始数据、条件或代回结果'
    return None


def _compare(left,op,right,reason):
    if reason or op!='=':
        return prev._compare(left,op,right,reason)
    try:
        a,ua=prev._numeric(left)
        b,ub=prev._numeric(right)
    except ZeroDivisionError:
        return 'failed','出现除零'
    except (_Manual,ValueError) as exc:
        return 'pending',str(exc)
    if bool(ua)!=bool(ub):
        bare=right if ua else left
        if re.search(r'(?:\\?%|％)\s*[)}]*\s*$',bare) and not re.search(r'[*/]|\\(?:times|cdot)',bare):
            return 'failed','百分比与带单位的量或百分点不能直接相等'
        # A number alone cannot justify a missing dimension. Keep the textbook
        # convention of putting the unit after the result of numeric operations.
        if not re.search(r'(?<=\d)[ \t]*[-+*/^()]|\\(?:[dt]?frac|times|div|cdot)|[*/]',bare):
            return 'pending','单独数值与带单位的量须核对量纲和单位来源'
        if a!=b:
            return 'failed','两侧数值不一致'
        return 'checked',''
    return prev._compare(left,op,right,reason)


def _source_refs(refs, sources):
    if not refs:
        refs=[dict(sourceId=sid,locator=s.get('locator','')) for sid,s in sources.items()]
    return [dict(sourceId=r['sourceId'],locator=r.get('locator','')) for r in refs
            if r.get('sourceId') in sources]


def _locations(course,**grammar):
    yield from prev._locations(course,**grammar)
    # The change-of-condition prediction prompt is teaching text. Unlike
    # multiple-choice alternatives, it must not silently assert a false identity.
    for sid,guide in course.get('deepReading',{}).items():
        case=guide.get('changeCase') if isinstance(guide,dict) else None
        if isinstance(case,dict) and isinstance(case.get('prompt'),str):
            yield 'deepReading',sid,('changeCase','prompt'),case['prompt'],None


def inspect_course(course,report,extension=None):
    reviews=course.get('calculationReviews',{})
    if not isinstance(reviews,dict):
        raise ValueError('calculationReviews 须按核查位置登记复核依据')
    report.update(reviewedSteps=0,pendingSteps=0,failedSteps=0)
    sources={r['id']:r for r in course.get('sources',[])}
    objects={s['id']:s for c in course.get('chapters',[]) for s in c.get('sections',[])}
    questions={q['id']:q for q in course.get('questions',[])}
    repeated=Counter(_normal(r.get('result')) for r in reviews.values()
                     if isinstance(r,dict) and r.get('status')=='verified')
    scope_cache={}
    live=set()
    locations=_locations(course,relation=extension.RELATION) if extension else _locations(course)
    adjacent=extension.adjacent if extension else prev._adjacent
    compare=extension.compare if extension else _compare
    for scope,tid,path,body,context in locations:
        if extension:
            for message in extension.derivation_errors(body):
                where='.'.join(map(str,path))
                report['errors'].append(f'{tid} {scope} {where} {message}')
        for ordinal,(left,op,right,reason) in enumerate(adjacent(body),1):
            status,reason=compare(left,op,right,reason)
            if status=='checked':
                report['checkedSteps']+=1
                continue
            if (scope,tid) not in scope_cache:
                is_question=scope in ('answer','activeQuestion')
                target=(questions if is_question else objects).get(tid,{})
                refs=list(target.get('sourceRefs',[]))
                if is_question:
                    refs.extend(target.get('answer',{}).get('sourceRefs',[]))
                links=_source_refs(refs,sources)
                # Bind to the source content and target version without depending
                # on unrelated chapters, other reviews or mutable learner data.
                tag=_hash([course['sourceIntegrity']['profile'] if extension else '3.3',course.get('id'),course.get('version'),target.get('version'),
                           target.get('answer',{}).get('version'),links,
                           [sources[ref['sourceId']] for ref in links]])
                scope_cache[scope,tid]=tag,links
            tag,links=scope_cache[scope,tid]
            key=_hash([tag,scope,tid,path,ordinal,body,context])
            live.add(key)
            row=dict(targetId=tid,scope=scope,path=list(path),ordinal=ordinal,
                     reason=reason,key=key,expression=left+op+right,sources=links)
            if scope in ('answer','activeQuestion'):
                row['questionId']=tid
            if status=='failed':
                where='.'.join(map(str,path))
                report['errors'].append(f"{tid} {scope} {where} 第{ordinal}处{'关系' if extension else '等号'}{reason}")
            else:
                report['uncheckedSteps']+=1
                note=reviews.get(key)
                problem=(extension.review(note,row,sources,repeated,left,op,right,body)
                         if extension else _review(note,row,sources,repeated))
                if problem:
                    row['reviewIssue']=problem
                    if isinstance(note,dict) and note.get('status')=='failed':
                        report['errors'].append(f'{tid} 第{ordinal}处复核明确发现错误')
                else:
                    status='reviewed'
            row['status']=status
            report[status+'Steps']+=1
            report['stepReview'].append(row)
    stale=len(set(reviews)-live)
    if stale:
        report['staleReviews']=stale
        report['errors'].append(f'{stale} 条计算复核记录已失效或不对应当前对象，须归档后重新核对')


def _terms(tokens):
    """Flatten an additive expression, preserving individual signed terms."""
    tokens=prev._strip(tokens)
    cuts=list(prev._outer(tokens,'+-'))
    if not cuts:
        return [(1,tokens)]
    result=[]
    start=0
    for end in cuts+[len(tokens)]:
        sign=-1 if start and tokens[start-1]=='-' else 1
        result.extend((sign*s,part) for s,part in _terms(tokens[start:end]))
        start=end+1
    return result


def _expression(text):
    # Parse once using the same bounded grammar and grammar limits as the
    # numeric checker. A prose heading can introduce a subtotal.
    text=re.sub(r'^[一-鿿\s]+[：:]?','',text).strip('$ ')
    text=prev._multiplications(text)
    match=prev._SUFFIX.search(text)
    if match and (match[1] or match[2]) not in ('%','％'):
        text=text[:match.start()]
    reader=_Reader(text)
    value=reader.value()
    return value,prev._strip(reader.tokens)


def _previous_expressions(blocks,indices,conclusion,prefix):
    """Keep statements and earlier blocks of this part, never another answer."""
    where=conclusion['block']
    for idx in sorted(set(indices)|{where}):
        if type(idx) is not int or idx<0:
            raise ValueError('取数步骤的解析块无效')
        if idx>where:
            break
        pieces=[prefix] if idx==where else [body for _,body in prev._pieces([blocks[idx]])]
        for body in pieces:
            for left,op,right,reason in prev._adjacent(body):
                if op!='=' or reason:
                    continue
                for expression in (left,right):
                    try:
                        yield _expression(expression)
                    except (_Manual,ZeroDivisionError,ValueError):
                        # The independent adjacent equality scan routes unsupported
                        # relations to review; this pass never credits them.
                        continue


def _check_binary(tokens,op,readings):
    """A directly stated binary operation must retain the original operands."""
    if op=='ratio':
        ratio=prev._division(tokens,allow_product=False)
        if ratio and [prev._value(t) for t in ratio]!=readings:
            raise ValueError('除式的原题取数或次序不符')
    if op in ('difference','product'):
        operator='-' if op=='difference' else '*'
        cuts=list(prev._outer(tokens,'+-*/'))
        if len(cuts)==1 and tokens[cuts[0]]==operator:
            a,b=prev._value(tokens[:cuts[0]]),prev._value(tokens[cuts[0]+1:])
            if [a,b]!=readings and not (op=='product' and [b,a]==readings):
                raise ValueError('算式与原题取数不符')


def _two_factors(tokens):
    """Accept an explicit product or a numeric coefficient before parentheses."""
    pos=list(prev._outer(tokens,'*/'))
    if len(pos)==1 and tokens[pos[0]]=='*':
        return tokens[:pos[0]],tokens[pos[0]+1:]
    if len(tokens)>2 and tokens[0][0].isdigit() and tokens[1]=='(':
        return tokens[:1],tokens[1:]
    return None


def _model_trace(tokens,op,readings):
    # In a two-sector model check the direction of the shock and the
    # multiplier separately. Equal products alone do not justify their inputs.
    propensity=readings[0]
    ratio=prev._division(tokens,allow_product=False)
    if ratio:
        top,bottom=ratio
        if prev._value(bottom)!=1-propensity:
            raise ValueError('乘数分母与原题取数不符')
        if op=='multiplier':
            if prev._value(top)!=1:
                raise ValueError('乘数分子与原题取数不符')
            return
    else:
        pair=_two_factors(tokens)
        if not pair or op=='multiplier':
            return
        coefficient,change=pair
        if prev._value(change)==1/(1-propensity):
            coefficient,change=change,coefficient
        if prev._value(coefficient)!=1/(1-propensity):
            raise ValueError('乘数与题设消费倾向取数不符')
        top=prev._strip(change)
    if op=='outputChange':
        _check_binary(top,'difference',readings[1:])
    elif op=='income':
        vals=prev._summands(top)
        if len(vals)>1 and sorted(vals)!=sorted(readings[1:]):
            raise ValueError('自主消费或投资取数不符')


def _determinant_trace(tokens,readings):
    terms=_terms(tokens)
    if len(terms)!=2 or terms[1][0]!=-1:
        return
    a,b,c,d=readings
    for (_,term),values in zip(terms,([a,d],[b,c])):
        pair=_two_factors(term)
        if pair:
            if sorted(map(prev._value,pair))!=sorted(values):
                raise ValueError('行列式对角线乘积的取数与矩阵不符')
        elif prev._value(term)!=values[0]*values[1]:
            raise ValueError('行列式对角线小计与原始取数不符')


def check_trace(blocks,row,prefix,op,readings,computed,neighbors=()):
    """Verify origin of explicit numeric partial sums and distributed means.

    Each subtotal carries the values that produced it, including repetitions.
    Store bounded expansions; never enumerate combinations of raw observations.
    """
    if op not in ('sum','mean','median','difference','product','ratio',
                  'multiplier','outputChange','income','det2','area2'):
        return
    # In a single answer block a prior field may have the same numerical
    # result (e.g. mean and median). Preserve the separate calculation spans.
    fences=[prefix.rfind(q)+len(q) for q in neighbors if isinstance(q,str) and q and prefix.count(q)==1]
    if fences:
        prefix=prefix[max(fences):]
        row=dict(row,blocks=[])
    expected=sorted(readings)
    if op=='median':
        expected=expected[(len(expected)-1)//2:len(expected)//2+1]
    count=1 if op=='sum' else len(expected)
    total=sum(expected)
    observed=Counter(expected)
    partials={}

    def compare(values):
        vals_count=Counter(values)
        if vals_count==observed:
            return
        flattened=[]
        for v in values:
            if v in partials and (v not in observed or vals_count[v]>observed[v] or len(values)<len(expected)):
                flattened.extend(partials[v])
            else:
                flattened.append(v)
            if len(flattened)>len(expected):
                break
        if Counter(flattened)!=observed:
            raise ValueError('分步解析中的小计、分项或原题取数不一致')

    for value,tokens in _previous_expressions(blocks,row.get('blocks',[]),row['conclusion'],prefix):
        try:
            if op in ('multiplier','outputChange','income'):
                if value==computed:
                    _model_trace(tokens,op,readings)
                continue
            if op in ('det2','area2'):
                if value==readings[0]*readings[3]-readings[1]*readings[2]:
                    _determinant_trace(tokens,readings)
                continue
            if op in ('difference','product','ratio'):
                if value==computed:
                    _check_binary(tokens,op,readings)
                continue
            parts=_terms(tokens)
            if len(parts)>1:
                vals=[s*prev._value(t) for s,t in parts]
                has_ratio=any(prev._division(t) for _,t in parts)
                if (value==total and (op=='sum' or not has_ratio)) or (
                        op in ('mean','sum') and len(vals)==len(expected) and not has_ratio):
                    compare(vals)
                if value==computed and op!='sum':
                    fractions=[prev._division(t) for _,t in parts]
                    if all(fractions):
                        if any(prev._value(f[1])!=count for f in fractions):
                            raise ValueError('逐项求平均的取数分母不一致')
                        compare([s*v for (s,_),f in zip(parts,fractions)
                                 for v in prev._summands(f[0])])
                # A previous sum may itself coincide with a raw observation.
                # Preserve both possibilities and prefer the exact multiset.
                if value!=total:
                    raw=[]
                    for v in vals:
                        raw.extend(partials.get(v,[v]))
                        if len(raw)>len(expected):
                            break
                    partials[value]=raw
            elif value==computed and op!='sum':
                pair=prev._division(tokens)
                if pair:
                    numerator,denominator=pair
                    vals=prev._summands(numerator)
                    if len(vals)>1:
                        if prev._value(denominator)!=count:
                            raise ValueError('复算取数分母与原始项数不符')
                        compare(vals)
                    elif vals[0]!=total or prev._value(denominator)!=count:
                        raise ValueError('取数总和或均值分母不符')
        except (_Manual,ZeroDivisionError):
            continue
