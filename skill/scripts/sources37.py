"""v12 scan. Keep coordinates and digests, not excerpts or answer keys."""
import hashlib
import re
import unicodedata

import sources34
import sources35
import sources36

_CONDITION = re.compile(
    r'(?:总体|样本|参数|母体|方差|均值|标准差|σ|概率|分布|误差|容量|显著性水平|置信水平|利率|价格|税率|变量|系数)'
    r'.{0,14}(?:已知|未知|给定|固定|不变|相同|恒定|为常数|服从|取值)|'
    r'(?:已知|未知|固定|已给出|给定|已给定|假定|设定|设|假设)\s*(?:总体|母体|样本|参数|方差|标准差|均值|变量|系数|σ|概率|分布|误差|容量)|'
    r'(?:计量|金额|价格|数量|表中|时间|长度|数据|统计)?单位\s*[:(为是用]|'
    r'(?:按|以|折合|换算成|换算为|一律用|均用).{1,12}(?:为单位|计价|计量|计算|统计|表示|计[。;，,\s]|计$)|'
    r'(?:权重|频率|百分比|概率)(?:之和|总计|总和|合计)(?:为|等于|是|=)|'
    r'^[^，,。;:]{0,18}(?:单位|单价|金额|价格|产量|人数|样本量|长度|总额|质量|重量|时长|时间|数值|数量|数据|读数)'
    r'\s*(?:统一|均|一律|全部|都|各自)?(?:采用|使用|折算为|换算成|按|以|为|是|用|记作|记为|\s*[:(])|'
    r'(?:所有|以下|各项|本章|结果|计算|数值).{0,12}(?:取整|舍入|保留到|保留至)|'
    r'按(?:可比|不变|现行|当年|基期|实际|名义)(?:价|口径)|不(?:计|含)税|含税价|'
    r'四舍五入|精确至|精确到|(?:保留|取|舍入至|小数点后).{0,9}(?:位小数|位有效|小数点后|位)|'
    r'(?:除非?|除去).{1,24}(?:以外|之外|另有|另作|特别说明|特殊说明)|'
    r'\b(?:round(?:ed)? to|expressed in|units? of|variance is (?:un)?known)\b', re.I)
_JOIN=r'(?:以及|或者|和|与|及|或|同|、|[,，;；])'
_LINKED=r'(?=\s*'+_JOIN+r'\s*[+−-]?(?:\d|\.\d))'
# Two numbers separated by a conjunction need not share an adjacent delimiter.
# A bounded unit pattern prevents e.g. a heading with "货币与4种分类" from merging.
_UNIT=r'(?:'+sources36.SCALED+'|'+sources35._PHYSICAL+r'|[百千万亿]?元|天|月|年|次|个|件|人|例|%|‰)'
_LINKED_SERIES=re.compile(r'^\d+\.\d+\s+'+_UNIT+_LINKED,re.I)
_SHARED_UNIT=re.compile(r'^\d+\.\d+\s+'+_JOIN+r'\s*[+−-]?\d+(?:\.\d+)?\s*'+_UNIT+sources35._END_UNIT,re.I)
_WRAPPED=re.compile(r'^\d+\.\d+\s+'+_UNIT+r'\s*'+_JOIN+r'\s*$',re.I)
_SAME_SERIES=re.compile(r'^\d+\.\d+\s+([A-Za-z\u4e00-\u9fff/]{1,12})\s*'+_JOIN+
                        r'\s*[+−-]?\d+(?:\.\d+)?\s*\1(?=$|[\s,;。:、）)\]/]|'+_LINKED+')')

def observe_risk(p,line):
    sources36.observe_risk(p,line)
    text=unicodedata.normalize('NFKC',line).strip()
    if _CONDITION.search(text) or sources34._ROUND.search(text) or sources34._SIG.search(text):
        p['risks']=sorted(set(p['risks'])|{'teaching-claim'})

def stop_heading(line,stop,current):
    if stop and current and current.get('_raw'):
        text=unicodedata.normalize('NFKC',line).strip()
        if any(pattern.match(text) for pattern in (_LINKED_SERIES,_SAME_SERIES,_SHARED_UNIT,_WRAPPED)):
            return None
    return sources36.stop_heading(line,stop,current)


# Attach further task clauses to the last explicitly addressed children, not
# the final printed child. Replace only the separator, preserving all offsets.
_MORE_TASK=re.compile(
    r'[、，,]\s*(?=(?:(?:计算|最终|各项)?结果|答案|数值)?\s*(?:请|须|需|应|要|均|均须|均需|还须|另须|必须|无需|不用|不必|不要求|无须)?'
    r'(?:保留|精确到|精确至|取\s*[0-9一二三四五六七八九十]+位|注明|写明|说明|列出|写出|核实|计算过程|'
    r'代回|代入|回代|验算|画出|作图|分析|推导|证明|比较|解释|举例|给出|标出|标明))')


def split_targets(text):
    first=sources34._TARGET.search(text)
    if first:
        text=text[:first.end()]+_MORE_TASK.sub(lambda m:'且'.ljust(len(m[0])),text[first.end():])
    return sources36.split_targets(text)

directed=sources36.directed

_OPTION=re.compile(r'任选|选做|选答|选择其中|任意选|任择|(?:小?问|题|项)中选')
_COUNT=r'[0-9一二三四五六七八九十百两]+'
_SELECT=re.compile(r'(?:任选|选做|选答|选择其中|任意选|任择|(?:小?问|题|项)中选)\s*('+_COUNT+
                   r')\s*(?:个|道)?\s*(?:小?问|题|项)?\s*(?:作答|回答|完成|解答)?(?=$|[。；;？！!?，,\n])')
_TOTAL=re.compile(r'('+_COUNT+r')\s*个?\s*(?:小?问|题|项)中\s*$')

def selection(c,raw,number):
    text=unicodedata.normalize('NFKC',raw)
    hits=list(_OPTION.finditer(text))
    if not hits:
        return
    previous=c.get('instructionRisk')
    c['instructionRisk']=True
    c['warnings'].append('选做范围、选答数量和全部备选问须对照原题')
    if previous or len(hits)!=1:
        return
    match=_SELECT.match(text,hits[0].start())
    leaves=c['leaves']
    # A command with a named parent/group or exceptions requires separate
    # reading. Only a single whole-question pool has a deterministic count.
    if not match or not leaves or any(m['group']!=1 for m in leaves):
        return
    prefix=text[:match.start()]
    total=_TOTAL.search(prefix)
    if total:
        if number(total[1])!=len(leaves):
            return
        prefix=prefix[:total.start()]
    if re.search(r'第.{0,12}问|除|其中|每组|各组',re.split(r'[。；;\n]',prefix)[-1]):
        return
    count=number(match[1])
    if 0<count<=len(leaves):
        c['chooseCount']=count

def checked_selection(c,number,prompt):
    count=c.get('chooseCount')
    note=c.get('checkedReason','')
    if not count or not isinstance(note,str) or len(re.sub(r'[\W_]','',note))<10 or sources34._HELP.search(note):
        return False
    visible=unicodedata.normalize('NFKC',prompt)
    selected=list(_SELECT.finditer(visible))
    if len(selected)!=1 or number(selected[0][1])!=count:
        return False
    matches=re.findall(r'(?:任选|选答|选做|作答|选择)\s*('+_COUNT+r')',note)
    return bool(matches and all(number(value)==count for value in matches)
                and re.search(r'(?:全部|所有|均|都|逐[项一问])',note))


# Identify explicit, parallel terminal outputs. Do not match "求 x 与 y 的和",
# "计算 A 和 B 的乘积" or a general reference to givens. Greek and indexed
# variables remain case-sensitive. Keep the scan free of original strings.
_VARIABLE=r'(?:[A-Za-zΑ-ω](?:_?\d{1,3}|_\{\d{1,3}\})?)(?![A-Za-z0-9_])'
_METRIC=(r'(?:变异系数|标准差|标准误差?|协方差|方差|均值|平均值|平均数|中位数|众数|极差|'
         r'相关系数|置信下限|置信上限|增长率|增长量|增长速度|发展速度|斜率|截距|概率|期望|利润|收入|成本)')
_ITEM=r'(?:'+_VARIABLE+'|'+_METRIC+')'
_NAMES=re.compile(_ITEM)
_LIST=re.compile(r'(?:求(?:出|解)?|算出|计算|估计|填写|写出|给出|确定|求得|解出|算|估算|求取|'
                 r'\b(?:find|calculate|determine)\b)\s*(?:[^。；;？！!?\n=，,]{0,24}?(?:的|分量|结果|坐标|变量|指标|参数|分别|数值|统计量|样本|总体|:))?'
                 r'\s*(?P<items>'+_ITEM+r'(?:\s*(?:、|,|和|与|及|以及|\band\b)\s*'+_ITEM+r'){1,30})'
                 r'\s*(?=(?:的)?(?:值|大小|各自|分别|结果|数值)|[。，,；;？！!?\n:]|$)')
_ASSIGN=re.compile(r'(?<![A-Za-z0-9_])(?P<name>'+_ITEM+r')\s*(?:应为|约为|为|是|等于|=|≈|\\approx\b)\s*')
_CUE=r'(?:[A-Za-zΑ-ω](?:_?\d{1,3})?)'
_TUPLE=re.compile(r'\(\s*('+_CUE+r'(?:\s*[,、]\s*'+_CUE+r')+)\s*\)\s*=\s*\(([^()]*)\)')
_BATCH=re.compile(r'('+_ITEM+r'(?:\s*(?:、|,|和|与|及|以及)\s*'+_ITEM+r'){1,30})\s*(?:分别|依次)(?:是|为|等于)'
                  r'\s*([^。；;\n]+)')
_GAP=re.compile(r'^[,;、。]|^(?:略|未知|待核|待定|同上|见上|待补|省略|暂无|未作答|未给出|未填写)')
_EQUIV={'平均值':'均值','平均数':'均值'}
def _key(name):
    compact=re.sub('[{}_]','',name)
    return hashlib.sha256(_EQUIV.get(compact,compact).encode()).hexdigest()

def outputs(scope):
    keys=[]
    for target in _LIST.finditer(unicodedata.normalize('NFKC',scope)):
        for name in _NAMES.findall(target['items']):
            key=_key(name)
            if key not in keys:
                keys.append(key)
    return keys

def _expand(match):
    labels=re.split(r'\s*[,、]\s*',match[1])
    values=re.split(r'\s*[,、]\s*',match[2])
    return ','.join(k+'='+v for k,v in zip(labels,values)) if len(labels)==len(values) else match[0]

def _normalized(value):
    text=unicodedata.normalize('NFKC',value)
    text=_TUPLE.sub(_expand,re.sub(r'\\(?:left|right)\b','',text))
    def listed(match):
        labels=_NAMES.findall(match[1])
        values=re.split(r'\s*(?:、|,|和|与|以及|及)\s*',match[2])
        if len(labels)!=len(values) or not all(values):
            return match[0]
        return ','.join(k+'='+v for k,v in zip(labels,values))
    return _BATCH.sub(listed,text)

_UNIT_PRESENT=re.compile(r'(?:\d|\}|\))\s*(?:\\(?:text|mathrm)\s*\{\s*)?(?:'+_UNIT+
                         r'|秒|分|次|天|个|克|元|吨|件|名|岁|辆|台|支|箱|册|张|只|份|百分点|度|°)',re.I)

def result_issue(keys,conclusion,spec,*,units=False):
    if not keys:
        return None
    text=_normalized(conclusion)
    found=set()
    matches=list(_ASSIGN.finditer(text))
    for index,m in enumerate(matches):
        key=_key(m['name'])
        if key not in keys:
            continue
        end=matches[index+1].start() if index+1<len(matches) else len(text)
        value=re.split(r'[。；;\n]',text[m.end():end])[0].strip(' ,，、及与和')
        if not value or _GAP.search(value) or not re.search(r'\w|∞|∅',value):
            continue
        if units and not _UNIT_PRESENT.search(value):
            return '原题要求注明单位，须逐项定位各结果的单位'
        if sources35.format_issue(value,spec):
            return '原题各项结果的终值、单位与精度须分别定位并核对'
        found.add(key)
    if found!=set(keys):
        return f'原题要求的并列结果仅定位到 {len(found)}/{len(keys)} 项，逐项补核本问变量、指标与结论'
    return None

def format_issue(quote,spec,conclusion=''):
    def prepare(value):
        return re.sub(r'及(?=\s*'+_ITEM+r'\s*(?:=|≈|是|为|\\approx\b))',',',_normalized(value))
    return sources36.format_issue(prepare(quote),spec,prepare(conclusion))

_PROCESS=re.compile(r'(?<=[0-9A-Za-z)}])\s*(?:[+−*/÷×-]|\\(?:times|div|cdot))|'
                    r'\\(?:d?frac|sqrt|sum)|加上|减去|乘以|除以|代入|取.*(?:平均|中间)|'
                    r'相加|相减|相乘|相除|之和|之差|之积|之商|求和|排序')

def process_issue(keys,evidence):
    """A required derivation may share a block, but not omit one calculation."""
    if not keys:
        return None
    text=_normalized(evidence)
    explained=set()
    matches=list(_ASSIGN.finditer(text))
    for i,m in enumerate(matches):
        key=_key(m['name'])
        if key not in keys:
            continue
        stop=matches[i+1].start() if i+1<len(matches) else len(text)
        segment=text[m.end():stop]
        if _PROCESS.search(segment):
            explained.add(key)
    if not set(keys)<=explained:
        return '计算过程未逐项定位到各结果的算式或运算依据，补核共同推导及各终值'
    return None

def field_keys(fields):
    """A second check for explicit variable or measure labels in numeric parts."""
    keys=[]
    for field in fields:
        if field.get('kind')!='number':
            continue
        label=unicodedata.normalize('NFKC',field.get('label','')).partition('(')[0].strip()
        if _NAMES.fullmatch(label):
            keys.append(_key(label))
    return keys if len(set(keys))>1 else []
