"""Cross-check declared grading against actual conclusion spans, not title text.
No formula evaluation. Arithmetic uses only individually cited prompt numbers.
"""
from fractions import Fraction
from statistics import median
import re
from grading import validate_grading
from source_integrity import _answer_text

NUMBER=re.compile(r'(?<![0-9.])[-+−]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][-+]?\d+)?(?:/[-+−]?\d+)?%?')
def exact(v):
    s=str(v).strip().replace('−','-').replace('／','/').replace('－','-').replace('＋','+').replace(' ','')
    if len(s)>450 or any(abs(int(n))>1024 for n in re.findall('[Ee]([-+]?\\d+)',s)):
        raise ValueError('数值超出复算范围')
    if '/' in s:
        a,b=s.split('/')
        return Fraction(int(a),int(b))
    return Fraction(s.rstrip('%').replace(',',''))/(100 if s.endswith('%') else 1)

def calculate(spec,prompt):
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
    if op=='det2':
        a,b,c,d=xs
        return a*d-b*c
    if op=='area2':
        a,b,c,d=xs
        return abs(a*d-b*c)
    if op in ('multiplier','outputChange','income'):
        propensity,*rest=xs
        if not 0<=propensity<1:raise ValueError('复算需核对消费倾向')
        if op=='multiplier' and not rest:return 1/(1-propensity)
        a,b=rest
        return (a-b if op=='outputChange' else a+b)/(1-propensity)
    raise ValueError('没有此复算规则')

def _one(q,pid,field,rule,proof,row):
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
    if 'compute' in proof:
        calc=calculate(proof['compute'],'\n'.join(_answer_text(b) for b in q['prompt']))
        if abs(calc-value)>exact(rule.get('tolerance',0)):
            raise ValueError('题设复算值 '+str(calc)+' 与解析不一致')
    elif not isinstance(proof.get('reference'),str) or len(proof['reference'].strip())<6:
        raise ValueError('缺少独立复算或已核对的原答案依据')
    return str(expected)

def grade_report(course, *, probes=False):
    report={'status':'not-configured','fields':0,'recomputed':0,'errors':[]}
    integrity=course.get('sourceIntegrity')
    if not isinstance(integrity,dict) or integrity.get('profile')!='2.9':return report
    errors=report['errors']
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
                    good[fid]=_one(q,p['id'],field,rr[fid],proof,ref)
                    report['fields']+=1
                    report['recomputed']+=int('compute' in proof)
                    checks.append({'id':fid,'part':p['id'],'wrong':proof['wrong']})
                except (KeyError,IndexError,TypeError,AttributeError,ArithmeticError,ValueError) as exc:
                    errors.append(f'{qid}/{fid} 判分交叉核查失败 · {exc}')
        if isinstance(proofs.get(qid),dict) and set(proofs[qid])-set(rules):
            errors.append(str(qid)+' 多余判分依据')
        if checks:cases.append({'q':q,'good':good,'checks':checks})
    if set(proofs)-used:errors.append('判分依据指向未知题目或自评题')
    if probes and not errors:report['probes']=cases
    report['status']='fail' if errors else 'pass' if report['fields'] else 'not-applicable'
    return report
