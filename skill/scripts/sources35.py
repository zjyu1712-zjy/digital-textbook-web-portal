"""Physical scan v10. Work on ephemeral text; preserve printed labels and offsets."""
import re
import unicodedata

import sources33
import sources34


_CONDITION=re.compile(
    r'(?:并?不(?:为|等于|大于|小于|超过|低于|高于|少于|足|含|包括|计入|成立|可取|取|适用|满足)'
    r'|非零|非负|非正|至少|至多|不得|最[大小]为|大于|小于|等于|高于|低于|不少于|限于|前提是|例外为|仅当|只有|才(?:可以|可|能|满足|成立|有效|适用)'
    r'|(?:须(?:先|要|将|把|在|用|按|对|经|为|确保|[\u4e00-\u9fff]{2,})|务必|应当|请先|应先|应将|应按|需先|注意(?:先|要|应|在|将|别|不要|不可|[：:])|(?:之前|之后|前|后|时)\s*(?:应|先|需|要))'
    r'|[≠≦≧≥≤<>]|\\(?:ne(?:q)?|ge(?:q)?|le(?:q)?|gt|lt)(?![A-Za-z])'
    r'|\b(?:at least|at most|nonzero|nonnegative|no more than|not equal to)\b)', re.I)
# A section heading may itself start with a unit, e.g. "3.14 米制单位的发展".
# Only a complete unit token followed by a delimiter may keep a question open.
_PHYSICAL=(
    r'(?:(?:平方|立方)?(?:[千毫微厘纳分公]?米|公里)(?:\^?[23²³])?|[千毫微]?克|吨|[毫微纳]?秒|分钟|小时|[毫]?升|公斤|摄氏度|°C|℃|'
    r'(?:kg|kWh|k?W|m?mol|[kcmnuμµ]?m|[mμµ]?g|m?l|[mμµn]?s|min|h|k?pa|hz|mph|km/h|m/s)(?:\^?[23²³])?)')
_END_UNIT=r'(?=$|[\s,;。:、，；）)\]/])'
_MEASUREMENT=re.compile(r'^\d+\.\d+\s+(?:'+_PHYSICAL+r'|[百千万亿]?元|美元|天|月|年|次|个|件|人|例|百分点|%|‰)'+_END_UNIT,re.I)
# A field may ask for interpretation or an anomaly check without using “含义” or “验算”.
EXTRA={'interpretation':r'(?:解释|解读)\s*(?:样本|算术|该组|这组数据的)?(?:均值|平均(?:值|数|耗时|时间|长度)|中位数|极差|方差|标准差)',
       'check':r'(?:检查|核查|排查)\s*(?:数据中?|读数中?)?(?:有无|是否(?:存在|有))?异常(?:值|数据|读数)?'}
_TASK_WAIVER=re.compile(r'(?:不需要|不必|无需|不用|无须|不要求|可省略|可不)\s*('+'|'.join(EXTRA.values())+')')


def observe_risk(p,line):
    sources34.observe_risk(p,line)
    if _CONDITION.search(unicodedata.normalize('NFKC',line)):
        p['risks']=sorted(set(p['risks'])|{'teaching-claim'})


def stop_heading(line, stop, current):
    if stop and current and current.get('_raw') and _MEASUREMENT.match(unicodedata.normalize('NFKC',line).strip()):
        return None
    return sources34.stop_heading(line,stop,current)


# The original match retains group, parent and address so repeated numbers can
# never silently inherit an instruction from a neighbouring group.
_MORE=re.compile(r'\s*(?P<join>以及|和|与|及|、|，|,|到|至|[-—~～])\s*')
_SIBLING=re.compile(r'(?:第\s*)?(?P<child>'+sources34._CHILD+r')\s*(?:小?问)?')
_COMMAND=re.compile(r'[^，,。；;？！!?\n]*(?:[，,]\s*(?:同时|并|且|以及|还要|还须|还需|但|仍|另|而|则|注明|标明|说明理由|写出|列出|验算|举例)(?!第)[^，,。；;？！!?\n]*)*')
_RANGE=re.compile(r'到|至|[-—~～]')
_NEGATIVE=re.compile(r'(?<![是可需应])不(?:再)?需要(?=\s*(?:说明|写[出明]|证明|给出|注明|标[出明]|列出|代回|验算|作图|举例|推导|解释|保留|精确到))')
_WAIVER=re.compile(r'(?:不必|无需|不用|无须|不要求|可省略|可不)\s*((?:保留|精确到)\s*'
                   +sources34._DIGITS+r'\s*位(?:有效数字|小数))')


def normalize_waivers(text):
    text=_NEGATIVE.sub('无需',text)
    text=re.sub(r'写出结果(?=[。；，、\s]|$)','给出结果',text)
    text=re.sub(r'(不必|无需|不用|无须|不要求|可省略|可不)\s*(?:列出|写出)(过程|步骤)',r'\1写出计算\2',text)
    return re.sub(r'(?:写明|标明)(?=(?:结果的?)?单位)','注明',text)


def remove_waived_precision(text):
    return _WAIVER.sub('',text)


def split_targets(text):
    """Mask the entire address chain once. Grouping decisions follow observation."""
    chars=list(text)
    clauses=[]
    end=0
    for m in sources34._TARGET.finditer(text):
        if m.start()<end:
            continue
        stop=m.end()
        children=[(m,'',m['child'])]
        parent=m
        while True:
            join=_MORE.match(text,stop)
            if not join:
                break
            nested=sources34._TARGET.match(text,join.end())
            if nested and not nested['dependency']:
                parent=nested
                nxt=nested
            else:
                nxt=_SIBLING.match(text,join.end())
            if not nxt:
                break
            children.append((parent,join['join'],nxt['child']))
            stop=nxt.end()
        tail=_COMMAND.match(text,stop)[0]
        if not tail and text[stop:stop+1] in (',','，') and not sources34._TARGET.match(text,stop+1):
            tail=text[stop]+_COMMAND.match(text,stop+1)[0]
        if not m['dependency'] and not sources34._DEPENDENCY.match(tail):
            clauses.append((m,children,tail))
            stop+=len(tail)
        chars[m.start():stop]=' '*(stop-m.start())
        end=stop
    return ''.join(chars),clauses


def directed(text,positions,clauses,number,marker_number):
    result={}
    for m,children,cmd in clauses:
        if (not cmd.strip() or sources34._TARGET.search(cmd)
                or re.search(r'(?:除外|以外|之外|任选|任意|任一|中选|^\s*或)',cmd)):
            raise ValueError('子问命令范围不明，须核对原题')
        selected=[]
        for selector,join,marker in children:
            parent=number(selector['parent'])
            group=selector['group']
            n=next(marker_number(marker),None)
            if n is None:
                raise ValueError('无法识别子问编号，须核对原题')
            if _RANGE.fullmatch(join):
                if selected[-1][:2]!=(group,parent) or not 0<n-selected[-1][2]<=len(positions):
                    raise ValueError('子问范围超界或顺序倒置')
                selected.extend((group,parent,v) for v in range(selected[-1][2]+1,n+1))
            else:
                selected.append((group,parent,n))
        if len(set(selected))!=len(selected):
            raise ValueError('重复指定子问，须核对原题')
        distributed=len(selected)>1 and '分别' in cmd
        if distributed and not sources33._PRECISION.search(cmd) and re.search('和|与|、|及|或',cmd):
            raise ValueError('分别要求与子问对应不明确，须逐项核对')
        for j,(group,parent,n) in enumerate(selected,1):
            indices=[]
            for k,p in enumerate(positions):
                if p['path']!=[parent,n]:
                    continue
                if group and not text[p['groupStart']:p['offset']].strip().startswith(group):
                    continue
                indices.append(k)
            if len(indices)!=1:
                raise ValueError('指向的组别或子问不唯一，须核对原题')
            clause=sources33.common(cmd,j,len(selected),number) if distributed else cmd
            result.setdefault(indices[0],[]).append(clause)
    return result


_PM=re.compile(r'±|\\pm(?![A-Za-z])|\+\s*/\s*-')
_INTERVAL=re.compile(r'[\[(]\s*(.+?)\s*[,，]\s*(.+?)\s*[\])]')
_LABEL=re.compile(r'^\s*(?:[（(][a-zA-Z0-9一二三四五六七八九十]+[）)]|[①-⑳])\s*')


def format_issue(quote,spec,conclusion=''):
    """Do not take the last number of an arbitrary passage as the result."""
    if not ('significantFigures' in spec or 'decimalPlaces' in spec):
        return None
    if conclusion and quote!=conclusion and (_PM.search(conclusion) or _INTERVAL.search(conclusion)):
        issue=format_issue(conclusion,spec)
        if issue:
            return issue
    text=unicodedata.normalize('NFKC',_LABEL.sub('',quote))
    text=re.sub(r'\\(?:,|;|!|quad|thinspace| )','',text)
    text=re.split(r'(?<![<>])=|≈|\\approx\b|(?:结果|答案)(?:为|是)',text)[-1]
    split=_PM.split(text)
    if len(split)>2:
        return '多组误差须分别定位中心值及误差'
    interval=_INTERVAL.search(text)
    if interval and len(split)==1:
        if sources34._FORMAT.search(text[:interval.start()]+text[interval.end():]):
            return '区间之外还有数值，须分别定位精度'
        split=list(interval.groups())
    for piece in split:
        values=list(sources34._FORMAT.finditer(piece))
        if len(values)!=1:
            return '精度须单独定位中心值、误差或区间端点'
        error=sources34.format_issue(values[0][0],spec)
        if error:
            return error
    return None
