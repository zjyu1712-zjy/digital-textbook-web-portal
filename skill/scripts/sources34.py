"""Physical-page scan v9. Keep only structured observations, never page prose."""
import re
import unicodedata

import sources33


# Repetition and position are layout clues. They do not nullify a condition.
_CLAIM = re.compile(
    r'当且仅|仅当|只有|只(?:能|在|适用)|仅(?:限|适用|在)|适用于|不适用|除非|(?:成立|适用)条件'
    r'|例外[，。:：]|特殊情况[，。:：]|反例[，。:：]|(?:必须|不得|不能|切勿).{1,30}(?:[。；]|$)'
    r'|唯一标准|定义为|称(?:为|作)|是指|(?:若|假设).{1,48}(?:则|时|成立)'
    r'|[\u4e00-\u9fff]{2,}是[^否，。；]{2,}[。；]|(?:定理|定义|推论|性质|注释?|引理)\s*[\d.一二三四五六七八九十]*[：:]'
    r'|\b(?:if and only if|only if|valid only|provided that|must not)\b', re.I)
_HELP = re.compile(r'待核|未核|尚未|之后再|未确认|有疑问|存疑|待补|有误')


def observe_risk(p,line):
    if _CLAIM.search(line):
        p['risks']=sorted(set(p['risks'])|{'teaching-claim'})


def exclusion_issue(p):
    issue=sources33.exclusion_issue(p)
    if issue or 'teaching-claim' not in p.get('risks',()):
        return issue
    if p.get('classification')!='out-of-scope':
        return '含教学定义、条件或例外，核对原文并映射实际讲解，不能按排版信息舍弃'
    note=p.get('scopeReview')
    if (not isinstance(note,str) or len(re.sub(r'[\W_]','',note))<12 or _HELP.search(note)
            or note.strip() in (p.get('excludedReason','').strip(),p.get('exclusionReview','').strip())):
        return '疑似教学内容，须另写范围依据 scopeReview，逐项核对约定与原页'
    return None


def stop_heading(line,stop,current):
    """A proof task may start after the givens. Distinguish a marked proof solution."""
    if not stop or not current or not current.get('_raw'):
        return stop
    text=unicodedata.normalize('NFKC',line).strip()
    if re.match(r'^\d+\.\d+\s+(?:[+−-]?\d|[.]\d)',text):
        return None   # continuation of a row of measurements
    if text.startswith('证明'):
        body=text[2:].lstrip(' :')
        if re.match(r'(?:由|因为|由于|根据|显然|不妨|设|注意到|首先|事实上|已知|假设|解得)',body):
            return stop
        if re.match(r'(?:[（(][0-9一二三四五六七八九十a-zA-Z]+[）)]|[①-⑳]|以下|下列)',body):
            return None
        if not any(sources33._ACTION.search(s[3]) for s in current['_raw']):
            return None
    return stop


def parent_task(raw,action):
    if not action:
        return False
    # A distributive adverb in the next imperative cannot cancel this one.
    first=re.split(r'[，,。；;：:\n]|(?:然后|接着|再(?:分别|依次)?(?=求|计算|算|说明))',raw[action.start():],maxsplit=1)[0]
    if re.search(r'分别|依次|逐一',raw[max(0,action.start()-3):action.start()]):
        return False
    if re.search(r'(?:下列|以下|如下|各小?问|各项|分别|上述各|每小?问|依次|逐一)',first):
        return False
    return not re.fullmatch(r'(?:求|计算|估计|说明|证明|填写|判断|分析|比较|讨论)(?:出)?\s*',first.strip())


# Keep selectors separate from body labels. Only a genuinely addressed command
# creates obligations. A reference used in a calculation is not a new question.
_DIGITS=sources33._NUM
_GROUP=r'(?:[甲乙丙丁戊己庚辛壬癸A-D]|第'+_DIGITS+r')组'
_CHILD=r'(?:[（(]\s*[A-Za-z0-9一二三四五六七八九十]{1,4}\s*[）)])'
_TARGET=re.compile(
    r'(?P<dependency>根据|依据|利用|由|代入|参照|参考|沿用|结合|依照|按照)?'
    r'(?:仅要求|只要求|仅|只|其中|请|对于)?(?:(?P<group>'+_GROUP+r')[ \t]*)?'
    r'第\s*[（(]?\s*(?P<parent>'+_DIGITS+r')\s*[)）]?\s*小?问\s*'
    r'(?:中)?(?:的)?\s*(?:第\s*)?(?P<child>'+_CHILD+r')\s*(?:小?问)?')
_COMMAND=re.compile(r'[^，,。；;？！!?\n]*(?:[，,]\s*(?:同时|并|且|以及|还要|还须|还需)(?!第)[^，,。；;？！!?\n]*)*')
_DEPENDENCY=re.compile(r'(?:的(?:结果|答案)?$|所得|所求|得到|给定|中所)')


def split_targets(text):
    """Mask in place so physical marker offsets still refer to the source."""
    chars=list(text)
    clauses=[]
    for m in _TARGET.finditer(text):
        stop=m.end()
        tail=_COMMAND.match(text,stop)[0]
        if not tail and text[stop:stop+1] in ('，',','):
            tail=text[stop]+_COMMAND.match(text,stop+1)[0]
        if not m['dependency'] and not _DEPENDENCY.match(tail):
            clauses.append((m,tail))
            stop+=len(tail)
        chars[m.start():stop]=' '*(stop-m.start())
    return ''.join(chars),clauses


def directed(text,positions,clauses,number,marker_number):
    """Only uniquely addressed children may receive a directed instruction."""
    result={}
    for match,command in clauses:
        parent=number(match['parent'])
        child=next(marker_number(match['child']),None)
        possible=[]
        for k,p in enumerate(positions):
            if p['path']!=[parent,child]:
                continue
            if match['group']:
                group=text[p['groupStart']:p['offset']].strip()
                if not group.startswith(match['group']):
                    continue
            possible.append(k)
        if len(possible)!=1 or not command.strip():
            raise ValueError('题末引用的组别、父问、子问或命令不唯一，须核对原页')
        result.setdefault(possible[0],[]).append(command)
    return result


def prompt_cues(text):
    # Normalize only the working copy. A stated rounding stage with a specific
    # number of digits is never silently substituted for the final precision.
    def nearest(unit):
        n={'十分位':1,'百分位':2,'千分位':3,'万分位':4,'个位':0}.get(unit)
        return '保留'+str(n if n is not None else len(unit)-2)+'位小数'
    def distributed(m):
        labels=re.split(r'\s*[、，,和与及]\s*',m[1])
        return '分别保留'+'、'.join(nearest(label)[2:] for label in labels)
    unit=r'(?:十分位|百分位|千分位|万分位|个位|0\.0{0,12}1(?!\d|[%％]))'
    text=re.sub(r'分别精确到\s*('+unit+r'(?:\s*[、，,和与及]\s*'+unit+r')+)',distributed,text)
    text=re.sub(r'精确到\s*('+unit+r')',lambda m:nearest(m[1]),text)
    text=re.sub(r'(?:取|保留至|保留到|精确到)\s*(?='+_DIGITS+r'\s*位(?:有效数字|小数))','保留',text)
    text=re.sub(r'(?<![无不])(?:只要求|仅要求)(?=第)','仅',text)
    return text


def obligation_cues(text):
    # Only mask the interrogative modal, keeping a subsequent actual demand.
    return re.sub(r'((?:是否|可否|有无必要|需不|要不|能否)\s*)(?:必须|务必|需要|须)',r'\1',text)


def method_cues(text):
    # Questions about whether a method is appropriate do not prescribe its use.
    return re.sub(r'(?:是否|能否|可否|需不需要|要不要)\s*(?:需要|可以|应当|应该|必须|须|要|应)?\s*(?:使用|采用|运用|利用|用|通过|根据|按照|按)',
                  '是否选取',text)


EXTRA={'method':r'(?:使用|采用|运用|利用|用|通过|根据|按照|按)[^，。；\n]{1,18}(?:(?<!办)法|公式|定理|模型)\s*(?:求|计算|解|证明|分析|估计|验证|完成|填写|列出|作答|[，。；])',
       'material':r'(?:结合|联系|依据|根据)(?:题中|上述|所给|以上|本题|下列)?(?:案例|原文|材料|实际背景)',
       'interpretation':r'(?:解释|说明|解读)[^，。；\n]{0,24}(?:含义|实际背景|意义|结果)',
       'precision':r'保留(?:至|到)?\s*'+_DIGITS+r'\s*位(?:有效数字|小数)|精确到'}
_SIG=re.compile(r'(?:保留|取|精确到)(?:到|至)?\s*('+_DIGITS+r')\s*位\s*有效数字')
_ROUND=re.compile(r'(?:保留(?:到|至)?(?:小数点后)?|小数点后(?:保留)?|精确到小数点后)\s*('+_DIGITS+r')\s*位(?!\s*有效数字)')
_FORMAT=re.compile(r'(?<![\d.])([0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:\s*(?:[Ee]|(?:\\times|\\cdot|×|·)\s*10\s*\^?)\s*\{?[+−-]?\d+\}?)?')


def precision(text,number):
    text=prompt_cues(text)
    sig={number(m[1]) for m in _SIG.finditer(text)}
    places={number(m[1]) for m in _ROUND.finditer(text)}
    if len(sig)+len(places)>1 or 0 in sig:
        raise ValueError('不同精度或中间舍入要求须分别定位并核对')
    if sig:
        return {'significantFigures':next(iter(sig))}
    if places:
        return {'decimalPlaces':next(iter(places))}
    return {}


def format_issue(quote,spec):
    """Check written precision of the bound value, never count exponent digits."""
    if not ('significantFigures' in spec or 'decimalPlaces' in spec):
        return None
    text=unicodedata.normalize('NFKC',quote)
    text=re.sub(r'\\(?:,|;|!|quad|thinspace| )', '',text)
    values=list(_FORMAT.finditer(text))
    if not values:
        return '缺少可核查精度的数值，请单独定位最终结果'
    token=values[-1][1]
    fraction=token.partition('.')[2]
    if 'significantFigures' in spec:
        count=len(token.replace('.','').lstrip('0'))
        if not count:
            count=len(fraction) or 1
        if count!=spec['significantFigures']:
            return '与要求的有效数字位数不符，核对首个非零位、末尾零与科学记数法'
    if 'decimalPlaces' in spec and len(fraction)!=spec['decimalPlaces']:
        return '须定位到按题设小数位数写出的最终值，核对舍入及末尾零'
    return None


def evidence_issue(name,text):
    if name in ('method','material','interpretation','reason','condition','proof','comparison','cases','calculation'):
        if re.fullmatch(r'(?:答案|结果|本问的数值|计算结果|数值|计算过程)?(?:为|是|[:：])?[+−-]?\d+(?:\.\d+)?(?:[%％]|元|万元|亿元|分钟|千克|毫米|厘米|小时|公斤|[张本台次个份件人条块套种笔项批箱袋册支辆名组分秒天年月日米吨克步页])?[。.]?', re.sub(r'\s+','',text)):
            return '须单独定位实际推理或说明，不能仅引用最终数值'
    return None
