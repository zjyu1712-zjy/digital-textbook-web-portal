"""Version 11. Observe teaching risks without including original prose."""
import re
import unicodedata
import sources34
import sources35

# Changes to a prefix or the base unit change the interpretation of a reading.
SCALED=(r'(?:(?:万亿|千万|百万|十万|千|万|亿|百)(?:港元|美元|欧元|日元|英镑|元|吨|户|人次|人|件|份|个|'
        r'股|台|家|本|箱|公顷|亩|公里|平方米|千瓦时|千克|辆|笔|套|例|次|只|桶|册|名|米|支|公斤|台次)'
        r'|个百分点|基点|美元|港元|欧元|日元|英镑|元/人|元/件|元/吨|元/股|千瓦时|人次|公顷|户|股)')
_SERIES=re.compile(r'^\d+\.\d+\s+'+SCALED+sources35._END_UNIT)
_CONDITION=re.compile(
    r'(?:其他|其它|其余|保持|控制|给定).{0,12}(?:不变|相同|恒定|固定|为常量)|'
    r'(?:必要|充分|充要|前置|初始|适用|边界|限制|基本|前提|成立|约束|独立性|假设)条件(?:[:为是有]|\s)|'
    r'^(?:条件|前提|假设|约束|限制|除外情形|例外|设定)\s*[:(]|'
    r'不放回|有放回|(?:样本|观测|变量|事件|误差|随机量|总体).{0,12}(?:独立|正态|同分布|相关|相等|随机)|'
    r'其他条件|控制变量|给定条件|保持不变|在此条件下|(?:不|未|无)(?:计入|包括|考虑|包含|允许|纳入|改变|重复|可忽略)|'
    r'\b(?:ceteris paribus|all else equal|without replacement|assuming|provided that)\b',re.I)

def observe_risk(p,line):
    sources35.observe_risk(p,line)
    if _CONDITION.search(unicodedata.normalize('NFKC',line).strip()):
        p['risks']=sorted(set(p['risks'])|{'teaching-claim'})

def stop_heading(line,stop,current):
    if stop and current and current.get('_raw') and _SERIES.match(unicodedata.normalize('NFKC',line).strip()):
        return None
    # Parallel measurements with an unfamiliar unit are still a continuation
    # candidate. Require the same bounded token twice, not just a digit in a title.
    if stop and current and current.get('_raw'):
        text=unicodedata.normalize('NFKC',line).strip()
        if re.match(r'^\d+\.\d+\s+([A-Za-z\u4e00-\u9fff/]{1,9})\s*(?:[、,;]|\s)\s*[+-]?\d+(?:\.\d+)?\s*\1'+sources35._END_UNIT,text):
            return None
    return sources35.stop_heading(line,stop,current)


def columns(page,body):
    # A repeated narrow gap at the same column may be an OCR gutter.
    # Keep the original reading order until layoutReview resolves it.
    if page['columnBreaks']:
        return
    gaps={}
    for row,line in enumerate(body.splitlines(),1):
        for gap in re.finditer(r'(?<=\S) {2,3}(?=\S)',line):
            if gap.start()<3 or len(line)-gap.end()<3:
                continue
            gaps.setdefault(gap.start(),[]).append([row,gap.start()+1,gap.end()+1])
    for column,positions in gaps.items():
        if len(positions)>1:
            page['columnBreaks'].extend(positions)
    if page['columnBreaks']:
        page['columnBreaks'].sort()
        page['layoutWarnings'].append('多行在同列留出窄间隔，核对跨栏阅读顺序或表格对应关系')


# Keep physical offsets stable by blanking only text that will be applied to
# named leaves. First/last refer to the pair as *printed*, not page order.
_EXCEPT=re.compile(r'除(?:了)?\s*$')
_REST=re.compile(r'\s*(?:以|之)?外\s*[,，]?\s*(?:其余|其他|其它|剩下的?)?'
                 r'(?:的)?(?:各|每一?|所有|全部)?(?:小?问)?\s*([^。；;？！!?\n]*)')
_REFERENCE=re.compile(r'\s*[，,；;。]\s*(?:其中|而|至于|但)?(?P<which>前者|后者)\s*(?P<task>[^，,。；;？！!?\n]*)')
_UNRESOLVED=re.compile(r'(?:^|[，,。；;])\s*(?:其中)?(?:前者|后者)\s*(?:另|还|必须|应|须|需|请|说明|注明|写出)')
_AMBIGUOUS=re.compile(r'任选|任意|任一|中选|(?:前者|后者)|(?:及|或)其他|(?:除|只)外')


def split_targets(text):
    masked,commands=sources35.split_targets(text)
    chars=list(masked)
    out=[]
    for cmd in commands:
        match,children,body=cmd
        # The final member may be a range or an address with a second parent.
        end=match.end()
        for marker,_,child in children[1:]:
            start=max(end,marker.start('child'))
            end=text.index(child,start)+len(child)
            end+=re.match(r'\s*(?:小?问)?',text[end:]).end()
        special=_EXCEPT.search(text[:match.start()])
        if special:
            tail=_REST.match(text,end)
            if not tail or not tail[1].strip():
                out.append(('unclear',cmd,()))
                continue
            chars[special.start():tail.end()]=' '*(tail.end()-special.start())
            out.append(('rest',(match,children,tail[1]),()))
            continue
        end+=len(body)
        refs=[]
        first=re.fullmatch(r'[,，:：]?\s*(前者|后者)\s*(.+)',body)
        if first:
            refs.append(first.groups())
            cmd=match,children,'指定'
        while True:
            ref=_REFERENCE.match(text,end)
            if not ref:
                break
            refs.append((ref['which'],ref['task']))
            chars[end:ref.end()]=' '*(ref.end()-end)
            end=ref.end()
        if refs and re.match(r'[,，]\s*(?:并|另|还|需|要|须|同时|且|及|以及|再)',text[end:]):
            # Do not silently send a trailing instruction to the final sibling.
            out.append(('unclear',None,()))
            continue
        out.append(('local',cmd,refs))
    masked=''.join(chars)
    if _UNRESOLVED.search(masked) or (out and re.search('其余各?小?问',masked)):
        out.append(('unclear',None,()))
    return masked,out


def directed(text,positions,clauses,number,marker_number):
    result={}
    for kind,cmd,refs in clauses:
        if kind=='unclear' or _AMBIGUOUS.search(cmd[2]):
            raise ValueError('题尾指代、豁免或可选范围不明，须核对原题')
        block=sources35.directed(text,positions,[cmd],number,marker_number)
        if kind=='rest':
            # An exception removes only the new demand. A direct body demand
            # or a prior local instruction remains intact.
            if (len({p['group'] for p in positions})>1 or '分别' in cmd[2]
                    or sources34._TARGET.search(cmd[2]) or len(block)==len(positions)):
                raise ValueError('例外的适用组别不明确，须核对原题')
            block={i:[cmd[2]] for i in range(len(positions)) if i not in block}
        for name,task in refs:
            if len(block)!=2 or not task.strip() or _AMBIGUOUS.search(task) or sources34._TARGET.search(task):
                raise ValueError('前者、后者必须唯一指向已列出的两个小问')
            target=list(block)[0 if name=='前者' else 1]
            block[target].append(task)
        for index,tasks in block.items():
            result.setdefault(index,[]).extend(tasks)
    return result


# Separate parallel *final* values before considering the last equality in
# each derivation. Scientific exponents, intervals and ± remain in a value.
_EQUAL=r'(?:(?<![<>])=|≈|\\approx\b|(?:结果|答案)(?:为|是))'
_OUTPUT=re.compile(r'(?:[,;、。\n]|(?:同时|以及|并且|和|与)|(?<=\d)\s+|\\q(?:quad|uad))\s*'
                   r'(?=(?:\\(?:quad|qquad|,|;|!)\s*)*(?:[a-zA-ZΑ-ω\u4e00-\u9fff\\][^,;、。=≈\n]{0,35}?\s*(?:为|是|'+_EQUAL+r')))')


def format_issue(quote,spec,conclusion=''):
    if 'decimalPlaces' not in spec and 'significantFigures' not in spec:
        return None
    for value in dict.fromkeys([quote,conclusion]):
        if not value:
            continue
        text=unicodedata.normalize('NFKC',value)
        targets=[s.strip() for s in _OUTPUT.split(text) if s.strip()]
        if value!=quote and len(targets)==1 and not (sources35._PM.search(text) or sources35._INTERVAL.search(text)):
            continue
        for target in targets:
            if value!=quote and not sources34._FORMAT.search(target):
                continue
            error=sources35.format_issue(target,spec)
            if error:
                return error
    return None
