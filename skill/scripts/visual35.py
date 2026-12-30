"""Bind table assertions to a row or column *before* checking values.

Only digests and normalized numeric selectors enter a source scan. Explicit
locations in the visual receipt refer to the checked, transcribed grid.
"""
import re
import visual34 as earlier

_SELECTOR=re.compile(r'第\s*([0-9０-９]{1,4}|[一二三四五六七八九十两]{1,3})\s*(?:次|轮)(?:(?:测量|观测|测试|记录)(?!值))?|'
                     r'([12１２][0-9０-９]{3})\s*年(?:度)?')
_FIELDS=(('reading','readings34',earlier._SINGLE),('extreme','extremes34',earlier._LIMIT),
         ('series','sequences34',earlier._SERIES))


def _selector(match):
    if match[2]:return ['year',int(match[2])]
    n=match[1].replace('两','二')
    if n.isdigit():return ['round',int(n)]
    digits='〇一二三四五六七八九'
    left,ten,right=n.partition('十')
    if ten:
        if len(left)<=1 and len(right)<=1 and '十' not in right:
            return ['round',10*digits.index(left or '一')+digits.index(right or '〇')]
    elif len(n)==1:
        return ['round',digits.index(n)]
    return ['unknown',0]


def claims(text,h,*,compound=False, dated=False):
    # Use offsets in a working copy. A clause marker applies until the next
    # one or the sentence boundary. Keep entity names next to their nouns.
    selectors=[]
    fragments=[]
    pos=offset=0
    if compound:
        import visual36
    if dated:
        import visual37
        if visual37.uncertain(text) and (visual36._ASSERTION.search(text) or earlier._LIMIT.search(text)):
            h["uncertainTableScope"]=True
    ranges=visual37.ranges(text) if dated else visual36.ranges(text) if compound else (
        (m.start(),m.end(),[_selector(m)]) for m in _SELECTOR.finditer(text))
    for begin,end,scopes in ranges:
        prefix=text[pos:begin]
        after=text[end:end+12]
        if compound:
            prefix=prefix.removesuffix('在')
        inserted='：'
        if after.startswith(('的','中的')):
            prefix=prefix.removesuffix('在').removesuffix('的')
            inserted=''
        elif re.search(r'\w$',prefix):
            if re.match('(?:为|是|最)',after):
                inserted='的读数'
                prefix=prefix.removesuffix('的')
            elif re.match('(?:测量值|观测值|读数|数值|比例|频数)',after):
                inserted='的'
                prefix=prefix.removesuffix('的')
        fragments.append(prefix+inserted)
        offset+=len(prefix)
        selectors.extend((offset,scope) for scope in scopes)
        offset+=len(inserted)
        pos=end+int(after.startswith('中的'))
    if not selectors and not compound:return
    masked=''.join(fragments)+text[pos:]
    # Insert an omitted possessive before matching. Map each selector to the
    # edited working copy, so repeated measurements retain the same scope.
    insertions=list(re.finditer(r'(?<!的)(?<=\w)(?=(?:读数|测量值|观测值|数值|比例|频数)(?:为|是|最))',masked))
    if insertions:
        from bisect import bisect_left
        offsets=[m.start() for m in insertions]
        selectors=[(i+bisect_left(offsets,i),scope) for i,scope in selectors]
        masked='的'.join(masked[a:b] for a,b in zip([0,*offsets],[*offsets,len(masked)]))
    extra={}
    earlier.claims(masked,extra)
    if compound:
        timeline=visual36.locations(masked,selectors,dated=dated)
    if compound and visual36.incomplete(masked,extra):
        h['uncertainTableScope']=True
    for kind,key,regex in _FIELDS:
        rows=extra.get(key,[])
        if len(rows)<len(h.get(key,[])):
            h['uncertainTableScope']=True
            continue
        if not rows:continue
        if compound:
            scopes=timeline.get(kind,[])
            if len(rows)!=len(scopes):
                h['uncertainTableScope']=True
            else:
                h[key]=rows
                h.setdefault('locations36',{})[kind]=scopes
            continue
        scopes=[]
        cursor=0
        recent=None
        for m in regex.finditer(masked):
            while cursor<len(selectors) and selectors[cursor][0]<m.end():
                recent=selectors[cursor]
                cursor+=1
            if recent and not re.search(r'[。；;\n]',masked[recent[0]:m.end()]):
                scopes.append(recent[1])
            else:
                scopes.append(None)
        if len(rows)!=len(scopes):
            h['uncertainTableScope']=True
        else:
            h[key]=rows
            h.setdefault('locations35',{})[kind]=scopes


def _groups(block):
    rows=block['rows']
    headers=block.get('columns') or ['']*len(rows[0])
    names=[earlier._name(str(row[0])) for row in rows]
    for j,header in enumerate(headers):
        cells=[earlier._cell(row[j],header) for row in rows]
        yield 'column',j,str(header),names,cells
    names=[earlier._name(str(k)) for k in headers]
    for i,row in enumerate(rows):
        cells=[earlier._cell(x,h) for x,h in zip(row,headers)]
        start=int(cells[0] is None)
        yield 'row',i,str(row[0]),names[start:],cells[start:]


def _binding_index(bindings):
    if not isinstance(bindings,list):
        raise ValueError('表格定位 tableBindings 须逐项登记')
    out={}
    for row in bindings:
        if (not isinstance(row,dict) or set(row)!={'origin','kind','index','axis','position','header'}
                or row['origin'] not in ('source','caption') or row['kind'] not in ('reading','extreme','series')
                or row['axis'] not in ('row','column') or not isinstance(row['header'],str) or not row['header'].strip()
                or any(type(row[k]) is not int or row[k]<0 for k in ('index','position'))):
            raise ValueError('表格行列定位格式无效')
        key=row['origin'],row['kind'],row['index']
        if key in out:raise ValueError('重复的行列定位')
        out[key]=row
    return out


def table(block,claims_by_origin,bindings,*,compound=False, dated=False):
    if compound:
        import visual36
    if dated:
        import visual37
    refs=_binding_index(bindings)
    groups=list(_groups(block))
    for origin,h in claims_by_origin:
        if h.get('uncertainTableScope'):
            raise ValueError('无法识别日期、测次或年份列的归属，请分列核对')
        for kind,key,_ in _FIELDS:
            rows=h.get(key,[])
            qualifiers=h.get('locations36' if compound else 'locations35',{}).get(kind,[None]*len(rows))
            if len(qualifiers)!=len(rows):
                raise ValueError('图注测次与读数数量不符')
            for i,(claim,qualifier) in enumerate(zip(rows,qualifiers)):
                ref=refs.pop((origin,kind,i),None)
                choices=[]
                for axis,pos,header,names,cells in groups:
                    if ref and (axis,pos,header)!=(ref['axis'],ref['position'],ref['header']):
                        continue
                    if dated:
                        if not visual37.compatible(header,qualifier or {},ref):
                            continue
                    elif compound:
                        if not visual36.compatible(header,qualifier,ref):
                            continue
                    elif qualifier is not None:
                        ids=[_selector(m) for m in _SELECTOR.finditer(header)]
                        if qualifier[0]=='unknown' or (not ids and not ref):
                            continue
                        if ids and (len(ids)!=1 or qualifier!=ids[0]):
                            continue
                    if kind=='series':
                        labels,values=claim
                        if (not labels or labels==names) and len(cells)==len(values) and all(cells):
                            choices.append((cells,None))
                    else:
                        for n,name in enumerate(names):
                            if name==claim[0] and cells[n]:
                                choices.append((cells,n))
                if len(choices)!=1:
                    raise ValueError(f'{origin}/{kind}/{i} 无法唯一定位原表的行列、测次或年份，须回查日期并绑定表头')
                cells,n=choices[0]
                if kind=='series':
                    if not all(c[int(u)]==x for c,(x,u) in zip(cells,values)):
                        raise ValueError('指定行列的原表对象、顺序、读数或单位换算不一致')
                elif kind=='reading':
                    if cells[n][int(claim[2])]!=claim[1]:
                        raise ValueError('图注中指定行列的读数或单位与原表不符')
                else:
                    if not all(c and c[2]==cells[n][2] for c in cells):
                        raise ValueError('极值比较存在缺失数据或量纲不符')
                    if cells[n][3]!=(max if claim[1] else min)(c[3] for c in cells):
                        raise ValueError('指定行列的极值与原表不符')
    if refs:raise ValueError('表格行列定位与实际读数不对应')
