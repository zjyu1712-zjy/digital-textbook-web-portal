"""Source-v9 visual claims. Keep raw readings and quotations out of the scan."""
from fractions import Fraction
import math
import re

from steps32 import UNIT_PATTERN, UNITS
from visual30 import _digest, _label, _NAME, _distance
from visual33 import _straight, _cross, _UNIT

_NUMBER=r'[+−-]?\d{1,36}(?:\.\d{1,36})?'
_TOKEN=rf'({_NUMBER})\s*({UNIT_PATTERN})?'
_VALUE=re.compile(_TOKEN)
_SEQ=rf'(?:{_NUMBER}\s*(?:{UNIT_PATTERN})?\s*[,，、和及与]\s*)+{_NUMBER}\s*(?:{UNIT_PATTERN})?'
_SERIES=re.compile(r'(?:测量值|观测值|数据|读数|数值|频数|比例)(?:依次|分别)(?:是|为|[:：])\s*('+_SEQ+r')|'
                   r'(?:分别|依次)(?:测得|记录为|得到|测量为)\s*('+_SEQ+r')')
_KEY=r'[\w]{1,24}'
_ITEM=r'[^\W和与]{1,24}'
_LABELS=re.compile(r'('+_ITEM+r'(?:\s*[,、，和与]\s*'+_ITEM+r')+?)\s*的?$')
_SINGLE=re.compile(r'(?:^|[，,；;。:：\s])('+_KEY+r')的(?:读数|测量值|观测值|数值|频数|比例)\s*(?:为|是|[:：])\s*'+_TOKEN)
_LIMIT=re.compile(r'(?:^|[，,；;。:：\s])('+_KEY+r')的(?:读数|测量值|观测值|数值|频数|比例)(?:为)?最([高低大小])')
_PAIR=r'('+_NAME+r')\s*(?:、|与|和|及|跟)\s*('+_NAME+r')\s*(?:的)?'
_SLOPE=re.compile(_PAIR+r'斜率\s*(相同|相等|不同|不等|不相同|不相等|一致)')
_MEET=re.compile(_PAIR+r'(?:交于|相交于|交点(?:为|是))\s*(?:[A-Za-z]\s*)?\(\s*('+_NUMBER+r')\s*,\s*('+_NUMBER+r')\s*\)')

def number(text):
    return Fraction(text.replace('−','-'))

def _keys(value,unit):
    dim,scale=UNITS[unit] if unit else ('',1)
    return _digest([dim,str(number(value)*scale)])

def _name(v):
    return _digest(re.sub(r'^表\d+\s*','',v.strip()))

def claims(text,h):
    norm=_label(text)
    for m in _SLOPE.finditer(norm):
        h.setdefault('slopePairs',[]).append([m[1],m[2],m[3] in ('相同','相等','一致')])
    for m in _MEET.finditer(norm):
        h.setdefault('intersections',[]).append([m[1],m[2],float(number(m[3])),float(number(m[4]))])
    rest=_MEET.sub('',norm)
    if h.get('intersections') and not re.search('交于|交点|平行|垂直|相交|正交|交叉|更靠[左右上下]|沿.{1,12}曲线移动',rest):
        h.pop('ambiguousGeometry',None)
    if '斜率' in _SLOPE.sub('',norm) and re.search('相同|不同|相等|不等|一致|大于|小于|斜率为',_SLOPE.sub('',norm)):
        h['ambiguousGeometry']=True
    spans=[]
    for m in _SERIES.finditer(text):
        values=_VALUE.findall(m[1] or m[2])
        names=_LABELS.search(text[max(0,m.start()-300):m.start()])
        labels=[] if not names else [_name(k) for k in re.split('[、,，和与]',names[1].removesuffix("的"))]
        tokens=[[_keys(x,u or values[-1][1]),bool(u or values[-1][1])] for x,u in values]
        h.setdefault('sequences34',[]).append([labels,tokens])
        spans.append(m.span())
    if spans:
        # Replace only those sequence assertions which are now checked with a
        # dimension and scale. Retain all unrelated v5/v7 numeric observations.
        from visual30 import _SEQUENCE,_NUMBER as raw
        h.pop('ordered',None)
        h.pop('data',None)
        h.pop('series',None)
        for m in _SEQUENCE.finditer(text):
            if not any(a<=m.start()<b for a,b in spans):
                seq=[_digest(x) for x in re.findall(raw,m[1])]
                h.setdefault('data',[]).extend(seq)
                if '依次' in m[0] or '分别' in m[0]:h.setdefault('ordered',[]).append(seq)
    for m in _SINGLE.finditer(text):
        h.setdefault('readings34',[]).append([_name(m[1]),_keys(m[2],m[3]),bool(m[3])])
    for m in _LIMIT.finditer(text):
        h.setdefault('extremes34',[]).append([_name(m[1]),m[2] in '高大'])

def _cell(cell,header):
    match=_VALUE.fullmatch(str(cell).strip())
    if not match:return None
    unit=_UNIT.search(str(header))
    u=match[2] or (unit[1] if unit else '')
    dim,scale=UNITS[u] if u else ('',1)
    return (_keys(match[1],''),_keys(match[1],u),dim,number(match[1])*scale)

def _columns(rows,headers):
    cols=list(zip(*rows))
    for col,h in zip(cols,headers):
        yield [_name(str(k)) for k in cols[0]],[_cell(x,h) for x in col]
    for row in rows:
        cells=[_cell(x,h) for x,h in zip(row,headers)]
        yield [_name(str(k)) for k in headers],cells
        if cells[0] is None:yield [_name(str(k)) for k in headers[1:]],cells[1:]

def _specific(review):
    return (isinstance(review,str) and len(re.sub(r'[\W_]','',review))>=12
            and not re.search('存疑|待核|未核|不确定|未确认|不一致',review))

def table(block,h,note):
    if not any(h.get(k) for k in ('sequences34','readings34','extremes34')):return
    rows=block['rows']
    groups=list(_columns(rows,block.get('columns') or ['']*len(rows[0])))
    for labels,values in h.get('sequences34',[]):
        if not any((not labels or labels==names) and len(cells)==len(values)
                   and all(c and c[int(u)]==x for c,(x,u) in zip(cells,values))
                   for names,cells in groups):
            raise ValueError('原表对象、顺序、读数或单位换算不一致')
    def find(name):
        result=[(i,cells) for names,cells in groups for i,k in enumerate(names)
                if name==k and cells[i] is not None]
        if not result:raise ValueError('图注提到的对象未找到可核对的读数')
        if len(result)>1 and not _specific(note):
            raise ValueError('存在多列同名读数，须另行对照原表并标明列与单位')
        return result
    for name,value,unit in h.get('readings34',[]):
        if not any(cells[i][int(unit)]==value for i,cells in find(name)):
            raise ValueError('分句中对象的读数或单位与原表不符')
    for name,high in h.get('extremes34',[]):
        if not any(all(c and c[2]==cells[i][2] for c in cells)
                   and cells[i][3]==(max if high else min)(c[3] for c in cells)
                   for i,cells in find(name)):
            raise ValueError('原表极值、所指对象或量纲不符')

def geometry(lines,index,h,spec,note):
    for x,y,same in h.get('slopePairs',[]):
        u,v=_straight(lines[index(x)]),_straight(lines[index(y)])
        if not u[0] or not v[0]:
            raise ValueError('竖直线斜率未定义，须核对原图表述')
        if same!=(abs(_cross(u,v))<1e-7):
            raise ValueError('图中两条直线的斜率关系与文字不符')
    for x,y,a,b in h.get('intersections',[]):
        first,second=lines[index(x)],lines[index(y)]
        axes=spec.get('axes')
        if not axes:
            if not _specific(note):raise ValueError('交点须对照原图坐标系和刻度，需标定或另外对读')
            from visual33 import geometry as check
            check(lines,index,dict(geometry=[[x,y,'相交']]))
            continue
        ox,oy=axes['origin'];dx,dy=axes['step']
        if not all(type(z) in (int,float) and math.isfinite(z) for z in (ox,oy,dx,dy,a,b)) or min(dx,dy)<=0:
            raise ValueError('交点所需坐标标定无效')
        point=[ox+a*dx,oy-b*dy]
        if not all(math.isfinite(z) for z in point) or any(_distance(point,line)>1e-6 for line in (first,second)):
            raise ValueError('交点坐标不同时落在指定的两条曲线上')
