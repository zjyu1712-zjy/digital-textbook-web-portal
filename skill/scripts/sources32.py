"""Scan v7 helpers. Store locations and categories, not source excerpts."""
import re
import unicodedata

_RISKS = {
    'teaching': re.compile(r'定义|例题|习题|试题|练习|结论|证明|定理|引理|注释?|解答|解析|假设|反例|图表|续表|性质|命题|推论|公式|推导|规律|法则|分录'),
    'instruction': re.compile(r'[？?]|计算|作答|列出|辨析|下列|验证|给出|求出|求解|说明|分析|比较|讨论|论述|画出'),
    'symbol': re.compile(r'[∂∇∆∏∑∫∞≡≈α-ωΑ-Ω]'),
}
_COLUMN = re.compile(r'(?<=\S)(?:\t+| {4,}|　{2,})(?=\S)')
_ASK = re.compile(r'[？?]|求[出解取值证]?|计算|估计|给出|试述|证明|简述|说明|画出|讨论|试论|分析|判断|写出|列出|填入|填写|指出|选择|解释|比较|编制')
_DATA = re.compile(r'\d|条件|资料|已知|材料|企业|分别|成本|收入|费用|假设|参数|给定|样本|如下|其中|若')
_GROUP = re.compile(r'(?:[甲乙丙丁戊己庚辛壬癸ABCD一二三四五六七八九十]|第[一二三四五六七八九十0-9]+)(?:组|企业|公司|工厂|部门|方案|地区|情形|班级|班|类|项)(?:数据|资料)?[：:、。 \t]*$')


def page_columns(body):
    # Keep ambiguity between columns and tabular layout explicit.
    return [[i,m.start()+1,m.end()+1] for i,line in enumerate(body.splitlines(),1)
            for m in _COLUMN.finditer(line)]


def risks(line,p,hit,fragment):
    out={key for obs in p['sentences'] for key in obs['features']}
    out.update(k for k,pat in _RISKS.items() if pat.search(line))
    if hit:
        out.add('question')
    if fragment:
        out.add('fragment')
    if len(line.strip())>28:
        out.add('prose')
    return sorted(out)


def possible_stem(prior,first):
    # A full stop does not finish a problem when its question is missing.
    if not _ASK.search(prior) and (_ASK.search(first) or _DATA.search(first)):
        return '页末题设未见设问，页首还有数据或任务'
    if _ASK.search(first) and _DATA.search(first):
        return '页首包含新的取数及设问，核实同题归属'
    return None


def exclusion_check(ev,result,issue,fingerprint):
    for group in ('paragraphs','fragments','candidates'):
        for p in ev[group]:
            if 'excludedReason' not in p:
                continue
            loc=f"{ev['sourceId']} 第{p['page']}页第{p['line']}行"
            if group=='paragraphs':
                result['excludedSentences']+=len(p['sentences'])
                if not p['risks'] and p.get('classification')!='out-of-scope':
                    continue
            elif p.get('questionId') or p.get('sourceItemId') or p.get('visual'):
                issue(loc+' 排除项不能同时映射至成品',source=ev['sourceId'])
            result['highRiskExclusions']+=1
            review=p.get('exclusionReview')
            if (not isinstance(review,str) or len(re.sub(r'[\W_]','',review))<10
                    or review.strip()==str(p.get('excludedReason','')).strip()
                    or p.get('exclusionDigest')!=fingerprint(ev,p)):
                issue(loc+' 高风险排除须另记原页复核与范围依据，并绑定当前分类 '+group, source=ev['sourceId'])
            else:
                result['reviewedExclusions']+=1


_REF_MARK=r'(?:第\s*)?(?:[（(]\s*[0-9０-９一二三四五六七八九十A-Za-z]{1,4}\s*[）)]|[①-⑳])(?:\s*小?问)?'
_REF=re.compile(r'(?:根据|利用|(?<![理自原])由|结合|依据|依照|代入|按照|参照|按)\s*'+_REF_MARK+
                r'(?:\s*(?:、|和|及|与|至|到)\s*'+_REF_MARK+r')*')


def mask_references(text):
    # Offsets must stay comparable with the raw physical page and quoted answers.
    return _REF.sub(lambda m:'参考'.ljust(len(m[0])),text)


def observe(text,parts,ordinals,marker_number,number,selectors):
    """Return one positioned record per leaf. A reset never erases a sibling."""
    text=mask_references(text)
    refs=[m.span() for m in selectors.finditer(text)]
    labels=[]
    for m in ordinals.finditer(text):
        labels.append((m.start(),number(m[1]),False))
    for m in parts.finditer(text):
        prefix=text[max(0,m.start()-6):m.start()]
        suffix=text[m.end():m.end()+6]
        if re.search(r'第\s*$',prefix) or re.match(r'\s*小?问',suffix):
            continue
        if any(start<=m.start()<end for start,end in refs):
            continue
        if m[1] is not None:
            token=unicodedata.normalize('NFKC',m[1])
            if (re.match(r'\s*[=+\-*/×÷<>≤≥^_]',suffix)
                    or re.search(r'[=+\-*/×÷<>≤≥^_]\s*$',prefix)
                    or re.match(r'\s*(?:式|项式|号线|号方程)',suffix)):
                continue
            if token.isalpha() and token.isascii() and token.lower() in ('x','y','z','n','t') and not _ASK.match(suffix.strip()):
                continue
        labels.append((m.start(),next(marker_number(m[0])),m[1] is None))
    labels.sort()
    grouped=[]
    number_group=1
    prev=None
    parent=None
    for pos,n,circled in labels:
        title=_GROUP.search(text[max(0,pos-14):pos])
        if (prev and (title or (n==1 and (not circled or parent is None)))):
            number_group+=1
            parent=None
        node=dict(group=number_group,parent=n,offset=pos,groupStart=pos if not title else pos-len(title[0]))
        if circled and parent is not None:
            node.update(parent=parent,child=n)
            if grouped and 'child' not in grouped[-1]:
                grouped.pop()
        elif not circled:
            parent=n
        grouped.append(node)
        prev=node
    return grouped


def group_scope(prompt,leaves,position,count,shared_re):
    """Extract the prompt of one group. Never let a local #1 select all groups."""
    if count!=len(leaves) or not 1<=position<=len(leaves):
        raise ValueError('分组末级小问范围与实际作答区不符')
    groups=[]
    for idx,leaf in enumerate(leaves):
        if idx==0 or leaf['group']!=leaves[idx-1]['group']:
            groups.append((idx,leaf['groupStart']))
    group=leaves[position-1]['group']-1
    a,start=groups[group]
    b,end=groups[group+1] if group+1<len(groups) else (len(leaves),len(prompt))
    head=prompt[:groups[0][1]]
    tail=shared_re.search(prompt,leaves[-1]['offset'])
    local=prompt[start:end]
    if group+1<len(groups) and tail:
        local+=' '+prompt[tail.start():]
    return head+' '+local,position-a,b-a


_CHECK=r'(?:代回|代入|回代)\s*(?:到|至)?\s*(?:原(?:方程组?|式|等式|条件|题)|方程组?)\s*(?:中)?(?:进行|加以)?(?:验算|检验|验证|核对|复核)?'
_EXAMPLE=r'(?:举(?:出)?|给出|提供|构造|写出|试找|找出)(?:一|1)?(?:个|则)?反例'
_ROUND=r'(?:四舍五入|(?:保留|精确|舍入|取)(?:到|至)?\s*小数点后|小数点后\s*(?:保留)?[一二两三四五六七八九十0-9０-９]+\s*位)'
_EXTRA={'counterexample':_EXAMPLE+r'|\bcounterexample\b',
        'check':_CHECK+r'|代回(?:去)?(?:后)?(?:进行)?(?:检验|验证|核对|验算)|检验(?:所得)?(?:根|解)是否',
        'precision':_ROUND,
        'method':r'(?:[两二2三3]种(?:不同)?(?:解法|方法|途径)|不同方法(?:求解|解答))',
        'comparison':r'比较[^，。；\n]{0,24}(?:优缺点|利弊|优劣|区别)|(?:优劣|优缺点)比较',
        'interpretation':r'(?:解释|说明|阐明|解读)[^。；\n]{0,24}(?:含义|意义|结果|影响|原因)',
        'condition':r'(?:写出|说明|讨论|给出)[^。；\n]{0,12}(?:适用|成立)(?:的)?条件',
        'calculation':r'(?:列出|给出|写出|展示)(?:详细|完整|各步)?(?:的)?(?:运算|演算|计算)(?:式|步骤|过程)',
        'material':r'(?:依据|联系|结合|根据)(?:上述|所给|以上|下列)?材料(?:内容)?(?:作答|分析|说明|论证)'}
_WAIVER=re.compile(r'(?:无需|不必|不用|无须|不要求|可省略|可不)('+_CHECK+'|'+_EXAMPLE+r'|四舍五入(?:到|至)?(?:小数点后)?[一二两三四五六七八九十0-9０-９]*位?)')
_MANDATORY=re.compile(r'(?:必须|务必|须|需要|均需|各问应|还应当|均应)([^，。；\n！？,;]{1,80})')


def normalized(prompt):
    """Canonicalize synonyms for inherited waivers on a scratch string only."""
    prompt=re.sub(_CHECK,'代回验证',prompt)
    return re.sub(_EXAMPLE,'举反例',prompt)


def cues(cue,patterns):
    found={k for k,v in _EXTRA.items() if re.search(v,cue,re.I)}
    for match in _MANDATORY.finditer(cue):
        command=match[1]
        if command.strip() in ("写出","说明","给出","提供","列出","注明","解释","画出","补充","标明","标出"):
            continue  # only a verb left after masking a scoped waiver
        if re.search(r'求(?:出|解)?|填写|写出答案|作答|判断|选择|回答|计算(?:出|[一二三数值])|解方程|给出结果',command):
            continue
        if not any(re.search(v,command,re.I) for v in patterns):
            raise ValueError('存在未归类的必答指令，须核查原题并明确作答要求')
    return found


def evidence(name,quote,conclusion,scope,number):
    words=re.sub(r'[\W_]','',quote)
    if name in ('counterexample','check','example') and (conclusion or
            re.fullmatch(r'(?:反例|举例|举反例|代入|验算|代回|验证|代回原方程验证|代回验证|'+_CHECK+r'|'+_EXAMPLE+r')(?:略|可知|成立|见上|如下)?',words)):
        return '须单独定位可验证的实际过程或例子'
    if name=='counterexample' and len(words)<3 and not re.search('[=<>≠≤≥]',quote):
        return '反例缺少具体内容'
    if name=='precision':
        dp=re.search(r'(?:小数点后(?:保留)?|保留(?:到|至)?)\s*([一二两三四五六七八九十0-9０-９]+)\s*位(?:小数)?(?!有效数字)',scope)
        values=re.findall(r'(?<![\d.])\d+(?:\.\d+)?',unicodedata.normalize('NFKC',quote))
        if dp and (not values or len(values[-1].partition('.')[2])!=number(dp[1])):
            return '须定位到按题设小数位数写出的最终值，核对舍入及末尾零'
        if not values and not re.search(r'有效数字|精确|小数|四舍五入',quote):
            return '未定位可核验的精度'
    return None
