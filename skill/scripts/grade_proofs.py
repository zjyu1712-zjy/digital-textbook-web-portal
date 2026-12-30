"""Cross-check declared grading against actual conclusion spans, not title text.
Recompute targets from cited data. Separately check explicit numeric equalities.
"""
from fractions import Fraction
from statistics import median
import re
from grading import validate_grading
from steps31 import inspect_answer
import steps32
import steps33
import steps37
from source_integrity import _answer_text, _number

NUMBER=re.compile(r'(?<![0-9.])[-+−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][-+]?\d+)?(?:/[-+−]?\d+)?%?')
def exact(v):
    s=str(v).strip().replace('−','-').replace('／','/').replace('－','-').replace('＋','+').replace(' ','')
    if len(s)>450 or any(abs(int(n))>1024 for n in re.findall('[Ee]([-+]?\\d+)',s)):
        raise ValueError('数值超出复算范围')
    if '/' in s:
        a,b=s.split('/')
        return Fraction(int(a),int(b))
    return Fraction(s.rstrip('%').replace(',',''))/(100 if s.endswith('%') else 1)

def calculate(spec,prompt,*,weighted=False):
    # Index occurrences of full tokens. A repeated reading must never be silently deduplicated.
    raw=[m.group() for m in NUMBER.finditer(prompt)]
    op=spec['op']
    indices=spec['indices']
    if not isinstance(indices,list) or not indices or len(indices)>1000 or any(
            type(i)!=int or not 0<=i<len(raw) for i in indices):
        raise ValueError('复算数据无法定位到题设')
    inputs=[raw[i] for i in indices]
    if inputs!=spec['tokens']:
        raise ValueError('复算所用题设数据已变化')
    xs=list(map(exact,inputs))
    return _calculate(op,xs,weighted)


def _calculate(op,xs,weighted):
    if weighted and op=='weightedMean':
        import steps36
        return steps36.mean(xs)
    if op=='mean':return sum(xs)/len(xs)
    if op=='median':return median(xs)
    if op=='sum':return sum(xs)
    if op=='difference':
        a,b=xs
        return a-b
    if op=='ratio':
        a,b=xs
        return a/b
    if op=='product':
        a,b=xs
        return a*b
    if op=='collinear2':
        # [[a,b],[c,t]] has determinant a*t-b*c. If a==0 no unique
        # parameter can be graded. Reject rather than divide through by zero.
        a,b,c=xs
        if not a:
            raise ValueError('行列式中未知量系数为零，须按条件分别讨论')
        t=b*c/a
        if a*t-b*c:
            raise ValueError('求得参数代回行列式不为零')
        return t
    if op=='det2':
        a,b,c,d=xs
        return a*d-b*c
    if op=='area2':
        a,b,c,d=xs
        return abs(a*d-b*c)
    if op in ('multiplier','outputChange','income'):
        propensity,*rest=xs
        if not 0<=propensity<1:raise ValueError('复算需核对消费倾向')
        if op=='multiplier':
            if rest:raise ValueError('复算投资乘数只接受边际消费倾向')
            return 1/(1-propensity)
        a,b=rest
        return (a-b if op=='outputChange' else a+b)/(1-propensity)
    raise ValueError('没有此复算规则')


# Results from the numerical verifier are counted only after source, dimension,
# arithmetic, and explanation checks agree. Never evaluate formulas as code.
_UNIT = (r'个百分点|百分点|百分比|亿元|万元|元|小时|分钟|毫秒|秒|千克|公斤|毫克|克|毫升|升|'
         r'平方单位|平方厘米|平方米|毫米|厘米|千米|米|吨|件|人|分|%|％|(?:mm|cm|kg|mL|km|m|g|s)(?![a-zA-Z])')
_SCALING = {
    '毫米':('length',1), '厘米':('length',10), '米':('length',1000), '千米':('length',1000000),
    '毫秒':('time',1), '秒':('time',1000), '分钟':('time',60000), '小时':('time',3600000),
    '元':('money',1), '万元':('money',10000), '亿元':('money',100000000),
    '毫克':('weight',1), '克':('weight',1000), '千克':('weight',1000000), '公斤':('weight',1000000),
    '毫升':('volume',1), '升':('volume',1000)
}
_EFFECTIVE_COUNT = re.compile(r'([一二三四五六七八九十百两0-9０-９]+)次有效(?:观测|读数|测量)')
_MEAN_STEPS = re.compile(r'[（(]([+−\-\d.\s]+)[）)]\s*[÷/]\s*(\d+)\s*=\s*$')


def _unit_after(text,full=False):
    if full:
        return steps32.unit_after(text)
    hit=re.match(r'\s*('+_UNIT+r')',text)
    return hit[1] if hit else None


def _check_unit(prompt,field,rule,unit,after,full=False,scaled=False):
    if not isinstance(unit,str) or not re.fullmatch(r'1|[A-Za-z%μ°²³一-鿿/]{1,20}',unit):
        raise ValueError('须核对基准单位，无量纲明确写 1')
    # A quote is allowed to be shorter than the conclusion. Read the original
    # text following the selected number, not just the submitted quote.
    registry=steps37 if scaled else steps32
    pattern=registry.UNIT_PATTERN if full else _UNIT
    matches=registry.same_unit if full else lambda a,b:a==b
    local_unit=registry.unit_after(after) if full else _unit_after(after)
    in_field=re.search(r'[（(]\s*('+pattern+r')\s*[）)]',field.get('label',''))
    fixed=re.search(r'(?:单位(?:已)?固定为|单位为|以)\s*('+pattern+r')(?=为单位|[，。；、\s]|$)',prompt)
    # Fixed units in a different subquestion should not change this field.
    target=in_field[1] if in_field else fixed[1] if fixed else None
    if target and not matches(target,unit):
        raise ValueError('输入框或题设单位与声明不符')
    if in_field and fixed and re.search(r'单位(?:已)?固定为',prompt) and not matches(fixed[1],unit):
        raise ValueError('题设固定单位与输入框冲突')
    if local_unit in ('%','％') and unit=='1' and rule.get('allowPercent'):
        local_unit=None
    if local_unit and not matches(local_unit,unit):
        raise ValueError('结论单位与输入尺度不符')
    if full:
        return registry.check_scales(unit,rule)
    units=rule.get('units')
    if units:
        if units.get(unit)!=1:
            raise ValueError('基准单位必须有且仅按一倍处理')
        if unit in _SCALING:
            dimension,scale=_SCALING[unit]
            for other,mul in units.items():
                if other not in _SCALING:
                    continue
                kind,ratio=_SCALING[other]
                if kind!=dimension or exact(mul)!=Fraction(ratio,scale):
                    raise ValueError('同类单位换算比例不正确或量纲不符')


def _inputs(spec,ledger,prompt,field,rule,body,start,end,enhanced=False,full=False,trace=False,scaled=False):
    if not isinstance(ledger,dict):
        raise ValueError('缺少原题取数清单 inputs')
    tokens=list(NUMBER.finditer(prompt))
    positions=ledger.get('positions')
    exclude=ledger.get('exclude')
    basis=ledger.get('basis')
    if (not isinstance(positions,list) or not positions or len(positions)>1000
            or any(type(x) is not int or not 0<=x<len(tokens) for x in positions)
            or len(set(positions))!=len(positions) or positions!=spec['indices']):
        raise ValueError('原题取数位置有遗漏、重复或顺序不一致')
    if (not isinstance(exclude,dict) or set(exclude)!={str(i) for i in set(range(len(tokens)))-set(positions)}
            or any(not isinstance(reason,str) or len(reason.strip())<4 for reason in exclude.values())):
        raise ValueError('未核对全部题设数字的参与或排除依据')
    if not isinstance(basis,str) or len(basis.strip())<8:
        raise ValueError('缺少方法、前提或取数依据')
    unit=ledger.get('unit')
    _check_unit(prompt,field,rule,unit,body[end:],full,scaled)
    op=spec['op']
    if full and not trace:
        steps32.check_expansions(body[:start],op,list(map(exact,spec['tokens'])))
    if op in ('mean','median','sum'):
        # Equal observations remain separate records. A stated count supplies
        # an independent guard even if a defective index list was copied twice.
        counts={_number(m[1]) for m in _EFFECTIVE_COUNT.finditer(prompt)}
        if len(counts)==1 and len(positions)!=next(iter(counts)):
            raise ValueError('复算用量与题设有效观测次数不符')
        for i in (() if scaled else positions):
            observed=_unit_after(prompt[tokens[i].end():],full)
            if observed and not (steps32.same_unit(observed,unit) if full else observed==unit) and not (observed in ('%','％') and unit=='1' and rule.get('allowPercent')):
                raise ValueError('统计量的原始数据与结果单位不一致，须先核实换算')
    if op=='mean' and not full:
        span=body[:start]
        if enhanced:
            # A valid-looking final step must not hide a mean expanded
            # from the wrong set of readings earlier in the same chain.
            span=span.translate(str.maketrans('０１２３４５６７８９＋－／＝','0123456789+-/='))
            chain=span.rstrip().split('=')
            expanded=None
            if not chain[-1]:
                for expr in reversed(chain[:-1]):
                    expanded=_MEAN_STEPS.search(expr+'=')
                    if expanded or not re.fullmatch(r'[-+−0-9.,÷/()*×（）\s]+',expr):
                        break
        else:
            expanded=_MEAN_STEPS.search(span)
        if expanded:
            terms=expanded[1].replace('−','-').split('+')
            if len(terms)!=int(expanded[2]) or sorted(map(exact,terms))!=sorted(map(exact,spec['tokens'])):
                raise ValueError('解析中展开的和式或分母与独立取数不符')
    if op in ('income','multiplier','outputChange') and not re.search(r'两部门|二部门|two[ -]sector',prompt+' '+basis,re.I):
        raise ValueError('须核对两部门模型假设')
    if op=='multiplier' and unit!='1':
        raise ValueError('乘数应为无量纲量')
    if not scaled and op in ('income','outputChange'):
        for i in positions[1:]:
            observed=_unit_after(prompt[tokens[i].end():],full)
            if observed and not (steps32.same_unit(observed,unit) if full else observed==unit):
                raise ValueError('投资、收入的单位与题干不一致')
    if rule.get('tolerance',0)>0:
        places=ledger.get('decimals')
        if (type(places) is not int or not 0<=places<=12
                or exact(rule['tolerance'])>Fraction(1,2*10**places)):
            raise ValueError('需明确小数位数，容差不能超过末位的一半')


def _one(q,pid,field,rule,proof,row,strict=False,enhanced=False,full=False,trace=False,neighbors=(),tracked=False,weighted=False,scaled=False):
    # Restrict verification to this part's actual conclusion.
    con=row['conclusion']
    block=q['answer']['blocks'][con['block']]
    body=_answer_text(block)
    if block.get('type') in ('table','matrix'):
        i,j=proof['cell']
        if any(type(k)!=int or k<0 for k in (i,j)):raise ValueError('结论单元格无效')
        body=str(block['rows'][i][j])
    text=con.get('quote',body)
    quote=proof['quote']
    if not isinstance(quote,str) or not quote.strip() or body.count(text)!=1 or text.count(quote)!=1:
        raise ValueError('无法唯一定位本问判分依据')
    expected=rule['expected']
    if field['kind'] in ('choice','multiple'):
        if strict and ('compute' in proof or 'inputs' in proof):
            raise ValueError('选择题不能声明未执行的数值复算')
        options={str(i) if isinstance(o,str) else o['value']:o if isinstance(o,str) else o['label']
                 for i,o in enumerate(field['options'])}
        values=expected if isinstance(expected,list) else [expected]
        # Compare the entire selection, including its context. A quoted substring
        # must not turn 不能 into 能 or truncate a multi-select answer at A.
        prefix,tail=text.split(quote)
        matched=re.fullmatch(r'(?:正确)?(?:答案(?:是|为|[：:])|应选|选择|选)?\s*(.*?)\s*[。.]?',quote.strip())
        selected=matched.group(1) if matched else ''
        labels=[options[v].strip() for v in values]
        parts=[selected] if len(values)==1 else [s.strip() for s in re.split(r'[,，、;；|]',selected)]
        by_label=sorted(parts)==sorted(labels) and all(list(options.values()).count(label)==1 for label in labels)
        by_code=sorted(parts)==sorted(values) and all(not v.isdecimal() and not options[v].isdigit() for v in values)
        if (not (by_label or by_code) or re.search(r'(?:不|非|不是|不能|不应|排除|不选|不是选项|不可选)\s*$',prefix)
            or prefix.rstrip().endswith(('、',',','，','或','和','与'))
            or (prefix.strip() and not re.search(r'(?:给出的|答案为|答案是|应选|选择|选|[。！？：:；;])$',prefix.rstrip()))
            or (tail.strip() and not re.match(r'[。.!！；;（(]|[，,]\s*(?:因为|理由|所以|原因|依据)',tail.lstrip()))):
            raise ValueError('判分选项与解析结论不一致')
        return list(values) if isinstance(expected,list) else expected
    matches=list(NUMBER.finditer(text))
    start=text.index(quote)
    selected=[m for m in matches if start<=m.start() and m.end()<=start+len(quote)]
    if len(selected)!=1:raise ValueError('结论须只定位一个完整的数值及其正负号')
    value=exact(selected[0].group())
    if value!=exact(expected):
        raise ValueError('解析数值 '+str(value)+' 与判分值 '+str(expected)+' 不一致')
    prompt='\n'.join(_answer_text(b) for b in q['prompt'])
    start=body.index(text)+selected[0].start()
    end=body.index(text)+selected[0].end()
    if strict and (not any(m.span()==(start,end) for m in NUMBER.finditer(body))
                   or re.search(r'[-−－+]\s*$',body[:start])):
        raise ValueError('结论片段截断了完整的有符号数值')
    if 'compute' in proof:
        calc=calculate(proof['compute'],prompt,weighted=weighted)
        if strict:
            _inputs(proof['compute'],proof.get('inputs'),prompt,field,rule,body,start,end,enhanced,full,trace,scaled)
            if trace:
                spec=proof['compute']
                values=list(map(exact,spec['tokens']))
                if scaled:
                    values=steps37.normalized(spec,proof['inputs'],prompt,list(NUMBER.finditer(prompt)),values)
                    calc=_calculate(spec['op'],values,weighted)
                steps33.check_trace(q['answer']['blocks'],row,body[:start],spec['op'],
                                    values,calc,neighbors)
                if weighted and spec['op']=='weightedMean':
                    import steps36
                    steps36.trace(q['answer']['blocks'],row,body[:start],spec,proof['inputs'],
                                  prompt,list(NUMBER.finditer(prompt)),values,neighbors,scaled=scaled)
                if tracked and spec['op'] in ('sum','mean','median'):
                    import steps35
                    steps35.check_inputs(q['answer']['blocks'],row,values,proof['inputs']['unit'])
        if abs(calc-value)>exact(rule.get('tolerance',0)):
            raise ValueError('题设复算值 '+str(calc)+' 与解析不一致')
    elif not isinstance(proof.get('reference'),str) or len(proof['reference'].strip())<6:
        raise ValueError('缺少独立复算或已核对的原答案依据')
    elif strict:
        if 'inputs' in proof:
            raise ValueError('未复算的字段不能附加取数清单')
        _check_unit(prompt,field,rule,proof.get('unit'),body[end:],full,scaled)
    return str(expected)

def grade_report(course, *, probes=False):
    report={'status':'not-configured','fields':0,'recomputed':0,'errors':[]}
    integrity=course.get('sourceIntegrity')
    if not isinstance(integrity,dict) or integrity.get('profile') not in ('2.9','3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7'):return report
    scaled=integrity['profile']=='3.7'
    weighted=scaled or integrity['profile']=='3.6'
    tracked=weighted or integrity['profile']=='3.5'
    current=tracked or integrity['profile']=='3.4'
    trace=current or integrity['profile']=='3.3'
    full=trace or integrity['profile']=='3.2'
    enhanced=full or integrity['profile']=='3.1'
    strict=enhanced or integrity['profile']=='3.0'
    if enhanced:
        report.update(checkedSteps=0,uncheckedSteps=0,stepReview=[])
    errors=report['errors']
    if full:
        try:
            reviews=course.get('calculationReviews')
            structured=isinstance(reviews,dict) and any(isinstance(v,dict) for v in reviews.values())
            if current:
                import steps34, steps35, steps36
                steps33.inspect_course(course,report,extension=steps37 if scaled else steps36 if weighted else steps35 if tracked else steps34)
            else:
                (steps33 if trace or structured else steps32).inspect_course(course,report)
        except (KeyError,TypeError,AttributeError,ValueError,ArithmeticError,RecursionError) as exc:
            errors.append(f'复核教材算式失败 · {exc}')
    proofs=course.get('gradeProofs',{})
    cases=[]
    if not isinstance(proofs,dict):return dict(report,status='fail',errors=['gradeProofs 格式无效'])
    used=set()
    for q in course.get('questions',[]):
        qid=q.get('id')
        grading=q.get('grading',{})
        if validate_grading(q,course.get('partSolutions') or {}):
            errors.append(str(qid)+' 判分规则无效')
            continue
        if enhanced and not full:
            try:
                inspect_answer(q,report)
            except (KeyError,TypeError,AttributeError,ValueError,ArithmeticError) as exc:
                errors.append(f'{qid} 复核解析块失败 · {exc}')
        if grading.get('kind','self')=='self':continue
        used.add(qid)
        spec={a['partId']:a for a in grading.get('parts',[])}
        rules={}; good={}; checks=[]
        for p in q['parts']:
            g=spec.get(p['id'],grading)
            if g['kind']=='self':continue
            rr={r['fieldId']:r for r in g['rules']}
            for field in p['fields']:
                fid=field['id']
                rules[fid]=rr[fid]
                try:
                    proof=proofs[qid][fid]
                    ref=course['partSolutions'][qid][p['id']]
                    neighbors=[proofs[qid].get(other['id'],{}).get('quote') for other in p['fields']
                               if other['id']!=fid] if trace else ()
                    good[fid]=_one(q,p['id'],field,rr[fid],proof,ref,strict,enhanced,full,trace,neighbors,tracked,weighted,scaled)
                    report['fields']+=1
                    report['recomputed']+=int(field['kind'] in ('number','fill') and 'compute' in proof)
                    trial={'id':fid,'part':p['id'],'wrong':proof['wrong']}
                    if full and probes and rr[fid].get('units'):
                        base=proof['inputs']['unit'] if 'compute' in proof else proof['unit']
                        trial['unitProbes']=steps32.unit_probes(rr[fid],base,exact(rr[fid]['expected']),registry=steps37.UNITS if scaled else steps32.UNITS)
                        report['unitChecks']=report.get('unitChecks',0)+len(trial['unitProbes'])
                    checks.append(trial)
                except (KeyError,IndexError,TypeError,AttributeError,ArithmeticError,ValueError) as exc:
                    errors.append(f'{qid}/{fid} 判分交叉核查失败 · {exc}')
        if isinstance(proofs.get(qid),dict) and set(proofs[qid])-set(rules):
            errors.append(str(qid)+' 多余判分依据')
        if checks:cases.append({'q':q,'good':good,'checks':checks})
    if set(proofs)-used:errors.append('判分依据指向未知题目或自评题')
    if probes and not errors:report['probes']=cases
    if errors:
        report['status']='fail'
    elif report.get('pendingSteps'):
        report['status']='needs-review'
    elif report['fields'] or full and (report['checkedSteps'] or report['reviewedSteps']):
        report['status']='pass'
    else:
        report['status']='not-applicable'
    return report
