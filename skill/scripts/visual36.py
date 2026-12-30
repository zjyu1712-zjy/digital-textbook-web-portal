"""Scan-v11 table claims. Keep selectors, never the source paragraph."""
import re
import visual34
import visual35

SELECTOR=re.compile(visual35._SELECTOR.pattern+
    r'|第?\s*([1-4１-４一二三四])\s*季度|[Qq]([1-4])\b')
_ALIASES=re.compile(r'测量结果|测量数值|实测(?:结果|数据|数值|值)|测得值|观测(?:结果|数值|数据)|检测(?:结果|值)|测试(?:结果|值)|记录值|(?<=的)结果(?=[为是：:])')
_STAT=r'读数|测量值|观测值|数值|比例|频数'
_ASSERTION=re.compile(r'(?:'+_STAT+r')\s*(?:分别|依次)?(?:是|为|约|达到|有|等于|接近|[:：])'
                      r'[^。；;，,\n]{0,16}\d')
_BAD_SUFFIX=re.compile(r'^(?:\d|[.][0-9]|[a-zA-Z%％]|[一-鿿]{1,4}(?:[。，、；,;\s]|$)|至|到|~|～|±|[-−])')
_SAFE_SUFFIX=re.compile(r'^(?:[。；;，,、\s]|[)）]|$|和|与|及|并|而|且|不|比|时)')


def selector(match):
    if match[3] or match[4]:
        value=match[3] or match[4]
        return ['quarter',int(value) if value.isdigit() else '〇一二三四'.index(value)]
    return visual35._selector(match)


def ranges(text):
    """Adjacent year, quarter and round form a single modifier of the noun."""
    anchor=last=0
    labels=[]
    for m in SELECTOR.finditer(text):
        if labels and text[last:m.start()].strip():
            yield anchor,last,labels
            labels=[]
        if not labels:
            anchor=m.start()
        last=m.end()
        labels.append(selector(m))
    if labels:
        yield anchor,last,labels


def normalize(text,hints):
    """Handle synonymous measurement words before both old and new scanners."""
    line=_ALIASES.sub('测量值',text)
    line=re.sub(r'(?:测量值|读数|观测值)等于','读数为',line)
    line=re.sub(r'(?<=\w)实测为|(?<=\w)测得为?', '的读数为',line)
    # A bare ordered list without an owner can still bind to a unique
    # complete column. Keep singular named assertions out of this rule.
    line=re.sub(r'(^|[。；，,:：;\s])('+_STAT+r')(?=\s*[为是：:]\s*'+visual34._SEQ+r')',
                r'\1\2依次',line)
    # Detect qualifiers, ranges or unknown units that a scalar regex can
    # otherwise silently consume as a bare number. Do not persist raw text.
    for match in _ASSERTION.finditer(line):
        scope=line[match.start():]
        hit=visual34._SERIES.match(scope) or re.match(
            r'(?:'+_STAT+r')\s*(?:为|是|[:：])\s*'+visual34._TOKEN,scope)
        if not hit:
            hints['uncertainTableScope']=True
            break
        tail=scope[hit.end():].lstrip()
        if (not _SAFE_SUFFIX.match(tail) and _BAD_SUFFIX.match(tail)
                or re.match(r'(?:、|，|,|和|与|及)\s*[+−-]?\d',tail) and not SELECTOR.match(tail[1:].lstrip())):
            hints['uncertainTableScope']=True
            break
    return line


def incomplete(text,extra):
    # An unbound numerical assertion must not disappear just because the
    # source omitted a name, used a new label, or lost layout in extraction.
    seen=len(extra.get('readings34',[]))+len(extra.get('sequences34',[]))
    return sum(1 for _ in _ASSERTION.finditer(text))>seen


def locations(text,selectors,*,dated=False):
    """One scope per measurement, with composable labels such as year + round."""
    scope={}
    cursor=last=0
    result={}
    events=sorted((m.end(),kind) for kind,_,regex in visual35._FIELDS for m in regex.finditer(text))
    for end,kind_of_claim in events:
        changed=set()
        while cursor<len(selectors) and selectors[cursor][0]<end:
            pos,(kind,n)=selectors[cursor]
            if re.search('[。；;\n]',text[last:pos]):
                scope={}
                changed.clear()
            if kind=='year' and 'year' in scope and n!=scope[kind] and kind not in changed:
                scope={}
            if dated and kind not in changed:
                from visual37 import _RANK
                # A new month does not inherit the previous day/measurement.
                scope={k:v for k,v in scope.items()
                       if k in changed or _RANK.get(k,-1)<=_RANK.get(kind,-1)}
            if kind in changed and n!=scope[kind]:
                scope['unknown']=0
            scope[kind]=n
            changed.add(kind)
            last=pos
            cursor+=1
        if re.search('[。；;\n]',text[last:end]):
            scope={}
        result.setdefault(kind_of_claim,[]).append(dict(scope))
        last=end
    return result


def compatible(header,qualifier,ref):
    """A binding disambiguates a missing label but cannot override a conflict."""
    if not qualifier:
        return True
    if not isinstance(qualifier,dict) or set(qualifier)-{'year','round','quarter'}:
        return False
    actual={}
    for m in SELECTOR.finditer(header):
        key,n=selector(m)
        if key=='unknown' or key in actual and actual[key]!=n:
            return False
        actual[key]=n
    return all(actual[key]==n if key in actual else bool(ref) for key,n in qualifier.items())
