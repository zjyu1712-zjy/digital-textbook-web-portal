"""Time dimensions for scan v12. Only normalized selectors leave the scanner."""
import calendar
import re
import visual36

_DATE=re.compile(r'(?<!\d)([12]\d{3})([-/]|\.(?=\d{1,2}\.\d))([0-9]{1,2})(?:\2(\d{1,2}))?(?!\d)')
_DAY=r'[0-9]{1,2}|[零〇一二三四五六七八九十两]{1,3}'
_SELECT=re.compile(visual36.SELECTOR.pattern+r'|(?<!\d)('+_DAY+r')\s*(月|日|号)(?!均|率|前|后|内|间|份数|产量)|(同比|环比|定基|现价|不变价|名义值|实际值)')
_RANGE=re.compile(r'(?:[年月日号]|季度|[0-9])\s*(?:至|到|[-–—~～])\s*(?:[12]\d{3}年|(?:'+_DAY+r')\s*[月日号])')
_RANK={'year':0,'quarter':1,'month':2,'day':3,'round':4,'basis':4,'price':4}
_BASIS={'同比':('basis',1),'环比':('basis',2),'定基':('basis',3),
        '现价':('price',1),'不变价':('price',2),'名义值':('price',3),'实际值':('price',4)}


def normalize(text):
    def date(m):
        return m[1]+'年'+m[3]+'月'+(m[4]+'日' if m[4] else '')
    return _DATE.sub(date,text)


def _number(text):
    if text.isdecimal():
        return int(text)
    s=text.replace('两','二').replace('零','〇')
    digits='〇一二三四五六七八九'
    if '十' in s:
        l,_,r=s.partition('十')
        if len(l)>1 or len(r)>1 or '十' in r:
            return 0
        return 10*digits.index(l or '一')+digits.index(r or '〇')
    return int(''.join(str(digits.index(k)) for k in s))


def _selector(m):
    if m[7]:
        return _BASIS[m[7]]
    if not m[5]:
        return visual36.selector(m)
    return ['month' if m[6]=='月' else 'day',_number(m[5])]


def ranges(text):
    anchor=last=0
    labels=[]
    for m in _SELECT.finditer(text):
        if labels and text[last:m.start()].strip():
            yield anchor,last,labels
            labels=[]
        if not labels:
            anchor=m.start()
        last=m.end()
        labels.append(_selector(m))
        if m[6]=='月' and text[last:last+1]=='份':
            last+=1
    if labels:
        yield anchor,last,labels


def _valid(scope):
    if not isinstance(scope,dict) or scope.keys()-_RANK.keys() or any(type(n)!=int or n<1 for n in scope.values()):
        return False
    month,day,quarter=(scope.get(k) for k in ('month','day','quarter'))
    if month and (month>12 or quarter and quarter!=(month-1)//3+1):
        return False
    if day and day>(calendar.monthrange(scope.get('year',2000),month)[1] if month else 31):
        return False
    return not quarter or quarter<=4


def compatible(header,qualifier,ref):
    # A manual position may select an unlabeled measurement round, as in
    # v11. Never let a binding create a calendar date absent from the grid.
    header=normalize(header)
    if _RANGE.search(header):
        return False
    actual={}
    for m in _SELECT.finditer(header):
        k,n=_selector(m)
        if k in actual and n!=actual[k]:
            return False
        actual[k]=n
    if not _valid(actual) or not _valid(qualifier):
        return False
    return all(actual[k]==n if k in actual else bool(ref and k=='round')
               for k,n in qualifier.items())


def uncertain(text):
    return bool(_RANGE.search(text))
