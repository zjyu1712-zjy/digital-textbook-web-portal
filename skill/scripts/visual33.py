"""Explicit geometric claims on drawn segments and unit-bearing series. No OCR."""
import re
from visual30 import _NAME, _MOTION, _label, _digest, _NUMBER, _TRAVEL
from steps32 import UNITS, UNIT_PATTERN

_PAIR = re.compile(r'('+_NAME+r')\s*(?:与|和|、|跟|及)\s*('+_NAME+
                   r')\s*(?:两线|两条线|曲线)?\s*(?:互相|相互|彼此)?(不)?(平行|垂直|相交|交叉|正交)')
_SIDE = re.compile(r'('+_NAME+r')\s*(?:比|相较于)\s*('+_NAME+r')\s*(?:更|较)?(?:偏|靠|偏向|靠近|位于)\s*([左右上下])')
_UNRESOLVED = re.compile(r'相交|交于|交点|平行|垂直|正交|交叉|更靠[左右上下]|沿.{1,12}曲线移动')
_NUM = r'[+−-]?\d+(?:\.\d+)?'
_ITEM = _NUM + r'\s*(?:' + UNIT_PATTERN + r')?'
_SERIES = re.compile(r'(?:测量值|观测值|数据|读数|数值|频数|比例)(?:依次|分别)[是为：:]\s*('+
                     _ITEM + r'(?:\s*[,，、和及与]\s*'+_ITEM+r')+)')
_VALUE = re.compile('('+_NUM+r')\s*('+UNIT_PATTERN+r')?')
_UNIT = re.compile(r'[（(]\s*('+UNIT_PATTERN+r')\s*[）)]')
_NAMES = re.compile(r'([\w]{1,12}(?:[,、，][\w]{1,12})+)的$')


def claims(text, hints):
    line = _label(text)
    pairs = [[m[1], m[2], (m[3] or '') + m[4]] for m in _PAIR.finditer(line)]
    if pairs:
        hints['geometry'] = pairs
    for m in _SIDE.finditer(line):
        hints.setdefault('moves', []).append([m[2], m[3], m[1]])
    translations = [list(m.groups()) for m in _TRAVEL.finditer(line) if '平移' in m[0]]
    if translations:
        hints['translations'] = translations
    if _UNRESOLVED.search(_SIDE.sub('', _PAIR.sub('', line))):
        hints['ambiguousGeometry'] = True
    for m in _SERIES.finditer(text):
        values = _VALUE.findall(m[1])
        names = _NAMES.search(text[:m.start()])
        keys = re.split('[,、，]', names[1]) if names else []
        if keys:
            keys[0] = re.sub(r'^表\d+', '', keys[0])
        hints.setdefault('series', []).append({
            'numbers': [_digest(v.replace('−','-')) for v,u in values],
            'units': [u for v,u in values],
            'keys': [_digest(k) for k in keys] if len(keys)==len(values) else []})


def table(block, hints):
    rows = block['rows']
    columns = block.get('columns', [])
    for claim in hints.get('series', []):
        def matches(cells, headers, names):
            values = []
            for cell, header in zip(cells, headers):
                hits = _VALUE.findall(str(cell))
                if len(hits)!=1:
                    return False
                n, u = hits[0]
                label = _UNIT.search(str(header))
                values.append((_digest(n.replace('−','-')), u or (label[1] if label else '')))
            if claim['numbers'] != [v for v,u in values]:
                return False
            if claim['keys'] and claim['keys'] != [_digest(str(k)) for k in names]:
                return False
            for (_, actual), expected in zip(values, claim['units']):
                expected = expected or claim['units'][-1]
                if expected and (not actual or UNITS[expected] != UNITS[actual]):
                    return False
            return True
        cols = list(zip(*rows))
        if any(matches(col, [name]*len(rows), cols[0]) for col,name in
               zip(cols,columns or ['']*len(cols))):
            continue
        if any(matches(row[i:], (columns or ['']*len(row))[i:], columns[i:])
               for row in rows for i in (0,1) if i==0 or not _VALUE.search(str(row[0]))):
            continue
        raise ValueError('原表读数、顺序、对象或单位未与同一行列对应')


def _cross(u,v):
    return u[0]*v[1]-u[1]*v[0]


def _vec(a,b):
    return (b[0]-a[0], b[1]-a[1])


def _intersects(a,b,c,d):
    for k in (0,1):
        if max(min(a[k],b[k]),min(c[k],d[k])) > min(max(a[k],b[k]),max(c[k],d[k]))+1e-8:
            return False
    def side(p,q,r):
        return _cross(_vec(p,q),_vec(p,r))
    return side(a,b,c)*side(a,b,d)<=1e-8 and side(c,d,a)*side(c,d,b)<=1e-8


def _straight(line):
    v=_vec(line[0],line[-1])
    if not any(v) or any(abs(_cross(v,_vec(line[0],p)))>1e-7 for p in line[1:]):
        raise ValueError('折线不能作为单一直线核验平行或垂直')
    return v


def geometry(lines, index, hints):
    for x,y,relation in hints.get('geometry', []):
        a,b = lines[index(x)],lines[index(y)]
        kind = relation.lstrip('不')
        if kind in ('相交','交叉'):
            ok = any(_intersects(p,q,r,s) for p,q in zip(a,a[1:]) for r,s in zip(b,b[1:]))
        else:
            u,v = _straight(a),_straight(b)
            ok = (abs(_cross(u,v))<1e-7 and abs(_cross(u,_vec(a[0],b[0])))>1e-7
                  if kind=='平行' else abs(u[0]*v[0]+u[1]*v[1])<1e-7)
        if ok == relation.startswith('不'):
            raise ValueError('图中线段与交点、平行或垂直关系不符')
