"""Source-to-output checks for numbered and uncaptioned visuals. No OCR or image inference."""
import hashlib
import json
import re
import math
import unicodedata
from collections import Counter
from coverage29 import explanation


def _digest(value):
    data=json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':'))
    return hashlib.sha256(data.encode()).hexdigest()


_NUMBER=r'[+−-]?\d+(?:\.\d+)?%?'
_SEQUENCE=re.compile(r'(?:测量值|观测值|数据|读数)(?:依次|分别)?[是为：:]\s*('
                     +_NUMBER+r'(?:[\s,，、和及与]+'+_NUMBER+r')+)')
_SLOPE={'向右下':'down','向右上':'up','向左下':'up','向左上':'down'}


_SHIFT=re.compile(r'(?:从|由)\s*([a-zA-Z][a-zA-Z0-9_]*)\s*(?:向|往)?([左右上下])(?:平)?移(?:动)?(?:至|到)\s*([a-zA-Z][a-zA-Z0-9_]*)')
def _moves(line):
    return [list(m.groups()) for m in _SHIFT.finditer(unicodedata.normalize('NFKC',line))]


# v7 extraction is deliberately separate from the v6 digest format.
_NAME=r'[A-Za-z][A-Za-z0-9_]{0,30}'
_MOTION=r'(?:向|往|朝)?\s*([左右上下])(?:方|侧)?\s*(?:平)?移(?:动)?'
_TRAVEL=re.compile(r'('+_NAME+r')\s*(?:曲线)?\s*'+_MOTION+r'\s*(?:后)?\s*(?:变为|成为|至|到|为|成|→)\s*('+_NAME+r')')
_RELATIVE=re.compile(r'('+_NAME+r')\s*(?:位于|在)\s*('+_NAME+r')\s*的?\s*([左右上下])(?:侧|方|边)')
_TILT=re.compile(r'('+_NAME+r')\s*(?:曲线)?\s*(向[左右][上下])(?:方)?(?:倾斜|延伸|斜|走势)')
_INCOMPLETE=re.compile(_MOTION+r'|(?:曲线|直线).{0,12}(?:平移|移动|位移)|(?:位于|在)\s*'+_NAME+r'\s*的?\s*[左右上下](?:侧|方|边)')
def _label(t):
    return re.sub(r'_(?=[0-9])','',unicodedata.normalize('NFKC',t))

def _relations(line):
    line=_label(line)
    claims={}
    moves=[list(m.groups()) for m in _TRAVEL.finditer(line)]
    moves.extend([[m[2],m[3],m[1]] for m in _RELATIVE.finditer(line)])
    if moves:
        claims['moves']=moves
    slopes=[[m[1],_SLOPE[m[2]]] for m in _TILT.finditer(line)]
    if slopes:
        claims['slopes']=slopes
    remainder=_RELATIVE.sub(' ',_TRAVEL.sub(' ',line))
    if _INCOMPLETE.search(remainder):
        claims['ambiguousMotion']=True
    return claims


def _order(block,hints,precise=False):
    # An explicitly ordered series has to occur along a row or column, not
    # scattered through unrelated cells. Ignore the nonnumeric row headings.
    rows=block['rows']
    for src in [hints,hint(block.get('caption',''),semantic=True,precise=precise)]:
        for seq in src.get('ordered',[]):
            def series(row):
                return [_digest(x) for cell in row for x in re.findall(_NUMBER,str(cell))]
            if not any(seq==series(row) for row in [*rows,*zip(*rows)]):
                raise ValueError('原表或图注的有序数据未在同一行或列逐项对应')


def _relation_review(v,hints,block,extended=False,precise=False):
    more=[_relations(block.get(k,'')) for k in ('caption','alt')]
    if extended:
        for k,c in zip(('caption','alt'),more):
            _claims33(block.get(k,''),c)
            if precise:
                import visual34
                visual34.claims(block.get(k,''),c)
    if any(c.get('ambiguousMotion') or c.get('ambiguousGeometry') for c in [hints,*more]):
        obs=v.get('relationReview')
        if not explanation(obs) or obs==v['evidence'] or len(re.sub(r'[\W_]','',obs))<12:
            raise ValueError('图文位移没有明确起点、方向或终点，须另记原图对读依据')
    return more


def _claims33(line,hints):
    import visual33
    visual33.claims(line,hints)


def hint(line, *, spatial=False, semantic=False, extended=False, precise=False, bound=False, compound=False, dated=False):
    """A small set of explicit caption claims, never a guess from a subject name."""
    hints={}
    if dated:
        import visual37
        line=visual37.normalize(line)
    if compound:
        import visual36
        line=visual36.normalize(line,hints)
    series=_SEQUENCE.search(line)
    if series:
        hints['data']=[_digest(x) for x in re.findall(_NUMBER,series[1])]
    slopes={v for k,v in _SLOPE.items() if k in line}
    if slopes:
        hints['directions']=sorted(slopes)
    if spatial and _moves(line):
        hints['moves']=_moves(line)
    if semantic:
        hints.update(_relations(line))
        ordered=[[_digest(x) for x in re.findall(_NUMBER,m[1])] for m in _SEQUENCE.finditer(line)
                 if '依次' in m[0] or '分别' in m[0]]
        if ordered:
            hints['ordered']=ordered
    if extended:
        _claims33(line,hints)
    if precise:
        import visual34
        visual34.claims(line,hints)
        if bound:
            import visual35
            visual35.claims(line,hints,compound=compound,dated=dated)
    return hints


def stamp(ev,frag,block):
    """Only after separate transcription and inspection. Replacing an image expires the receipt."""
    v=frag['visual']
    page=ev['pages'][frag['page']-ev['first']]
    return _digest([ev['sourceId'],page['sha256'],frag['sourceItemId'],frag['kind'],frag['page'],
                    frag.get('line'),frag.get('column'),frag.get('hint'),frag.get('sharedReason'),
                    {k:x for k,x in v.items() if k!='binding'},block])


def _resolve(blocks,path):
    if not isinstance(path,list) or not path:
        raise ValueError('缺少图表位置')
    for n,i in enumerate(path):
        if type(i) is not int or i<0 or i>=len(blocks):
            raise ValueError('图表位置不存在')
        b=blocks[i]
        if n<len(path)-1:
            if b.get('type')!='details':
                raise ValueError('图表只能位于实际正文、题目或其折叠块')
            blocks=b['blocks']
    return b


def _grid(spec,block,hints):
    data=block['rows']
    if (not data or not data[0] or any(len(row)!=len(data[0]) for row in data)
        or data!=spec['rows'] or not any(str(x).strip() for row in data for x in row if x is not None)):
        raise ValueError('行列、原数据或矩阵位置不符')
    if block['type']=='table' and (spec['columns']!=block['columns'] or len(block['columns'])!=len(data[0])):
        raise ValueError('表头、单位或列数不符')
    values=Counter(_digest(x) for row in data for cell in row for x in re.findall(_NUMBER,str(cell)))
    if Counter(hints.get('data',[]))-values:
        raise ValueError('原表标题给出的数值或出现次数不符')


def _direction(points):
    # Positive visual slope points upwards in the 640 x 360 drawing space.
    dx=[b[0]-a[0] for a,b in zip(points,points[1:])]
    dy=[a[1]-b[1] for a,b in zip(points,points[1:])]
    if not any(dx):
        return 'vertical'
    if not any(dy):
        return 'horizontal'
    if all(x*y>0 for x,y in zip(dx,dy)):
        return 'up'
    if all(x*y<0 for x,y in zip(dx,dy)):
        return 'down'
    return 'compound'


def _diagram(spec,block,hints):
    labels=[r['text'] for r in block.get('labels',[])]
    if not labels or spec['labels']!=labels:
        raise ValueError('变量、坐标、图例或单位标签不符')
    lines=[row['points'] for row in block['lines']]
    directions=[_direction(line) for line in lines]
    if directions!=spec['directions'] or set(hints.get('directions',[]))-set(directions):
        raise ValueError('图中线段数量或变化方向不符')
    if ('points' in spec or 'compound' in directions) and spec.get('points')!=lines:
        raise ValueError('原图折点、极值或分段形状需要逐点核对')


def _point(p):
    return (isinstance(p,list) and len(p)==2 and
            all(type(x) in (float,int) and 0<=x<=limit and math.isfinite(x)
                for x,limit in zip(p,(640,360))))


def _distance(pos,line):
    """Distance to the nearest segment, including a zero-length segment."""
    x,y=pos
    def distance(a,b):
        dx,dy=b[0]-a[0],b[1]-a[1]
        t=((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy or 1)
        k=min(1,max(t,0))
        return math.hypot(x-a[0]-k*dx,y-a[1]-k*dy)
    return min(distance(a,b) for a,b in zip(line,line[1:]))


def _shift(a,b,direction,translation=False):
    """Piecewise linear order on the common domain. A crossing violates a shift."""
    axis=1 if direction in '左右' else 0
    def series(line):
        pairs=[(p[axis],p[1-axis]) for p in line]
        if pairs[0][0]>pairs[-1][0]:
            pairs.reverse()
        if any(u[0]>=v[0] for u,v in zip(pairs,pairs[1:])):
            raise ValueError('位移方向无法单值比较，须回看原图')
        return pairs
    def coord(s,t):
        for (x,y),(u,v) in zip(s,s[1:]):
            if x<=t<=u:
                return y+(t-x)*(v-y)/(u-x)
        raise ValueError('两条线没有可比区间')
    left,right=series(a),series(b)
    lo=max(left[0][0],right[0][0])
    hi=min(left[-1][0],right[-1][0])
    sign=1 if direction in '右下' else -1
    if lo>=hi or any(sign*(coord(right,t)-coord(left,t))<=1e-7
                     for t in {x for x,_ in left+right if lo<=x<=hi}):
        raise ValueError('曲线相交、重合、缺少可比区间或位移方向与图文不符')


    if translation:
        gaps=[coord(right,t)-coord(left,t) for t in {x for x,_ in left+right if lo<=x<=hi}]
        if max(gaps)-min(gaps)>1e-7:
            raise ValueError('平移须在可比区间保持位移量一致')


def _spatial(spec,block,hints,semantic=False,extra=(),extended=False,precise=False,note=None):
    lines=[row['points'] for row in block['lines']]
    positions=[[r['x'],r['y']] for r in block['labels']]
    if (not lines or spec.get('points')!=lines or any(len(line)<2 or
            not all(map(_point,line)) or len({tuple(p) for p in line})<2 for line in lines)):
        raise ValueError('须按原图核对全部线段坐标与有效范围')
    if positions!=spec.get('labelPositions') or not all(map(_point,positions)):
        raise ValueError('标签位置或顺序与原图不符')
    links=spec.get('labelLines')
    if not isinstance(links,list) or len(links)!=len(positions):
        raise ValueError('须标明每个标签所属线条，坐标轴与独立说明填 null')
    for loc,i in zip(positions,links):
        if i is None:
            continue
        if type(i)!=int or not 0<=i<len(lines):
            raise ValueError('标签没有对应的线条')
        dist=[_distance(loc,line) for line in lines]
        if dist[i]>48 or any(d<=dist[i]+1 for j,d in enumerate(dist) if j!=i):
            raise ValueError('标签远离目标线、靠近其他线或归属不清，须回看原图')
    norm=_label if semantic else lambda v:unicodedata.normalize('NFKC',v)
    names=[norm(v) for v in spec['labels']]
    def index(name):
        key=norm(name)
        if names.count(key)!=1 or links[names.index(key)] is None:
            raise ValueError('图文涉及的标签未绑定到唯一曲线')
        return links[names.index(key)]
    moves=spec.get('moves',[])
    if not isinstance(moves,list):
        raise ValueError('位移记录应为数组')
    if semantic:
        for claim in [hints,*extra]:
            for name,d in claim.get('slopes',[]):
                if _direction(lines[index(name)])!=d:
                    raise ValueError('图中指定曲线的斜率方向与文字不一致')
        more=[m for claim in extra for m in claim.get('moves',[])]
    else:
        more=_moves(block.get('caption','')+' '+block.get('alt',''))
    if extended:
        import visual33
        for claim in [hints,*extra]:
            visual33.geometry(lines,index,claim)
            if precise:
                import visual34
                visual34.geometry(lines,index,claim,spec,note)
            for old,direction,new in claim.get('translations',[]):
                _shift(lines[index(old)],lines[index(new)],direction,translation=True)
    for move in hints.get('moves',[])+moves+more:
        if not isinstance(move,list) or len(move)!=3 or move[1] not in ('左','右','上','下'):
            raise ValueError('位移说明不完整')
        old,direction,new=move
        _shift(lines[index(old)],lines[index(new)],direction)


def _verify(ev,frag,by_page,targets,content,seen,spatial=False,semantic=False,extended=False,precise=False,bound=False,compound=False, dated=False):
    iid=frag.get('sourceItemId')
    if iid not in by_page.get(frag['page'],set()):
        raise ValueError('图表缺少同页来源条目')
    v=frag.get('visual')
    if not isinstance(v,dict):
        raise ValueError('缺少原图表与成品的逐项核对')
    target=v.get('targetId')
    if target not in targets.get(iid,[]) or target not in content:
        raise ValueError('图表与原资料条目不对应')
    for k in ('locator','reviewer'):
        if not isinstance(v.get(k),str) or not v[k].strip():
            raise ValueError('缺少原页区域或图表核查者')
    if not explanation(v.get('evidence')):
        raise ValueError('须说明图表内容与原页核对依据')
    block=_resolve(content[target],v['path'])
    key=(target,tuple(v['path']))
    if key in seen and not explanation(frag.get('sharedReason')):
        raise ValueError('多张图表共用成品位置，须核实并说明合并或复用依据')
    kind=block['type']
    spec=v['source']
    if (spec['type']!=kind or (frag['kind']=='表' and kind=='diagram')
            or (frag['kind']=='图' and kind in ('table','matrix'))):
        raise ValueError('原图表类型与成品不符')
    hints=frag.get('hint',{})
    if kind in ('table','matrix'):
        _grid(spec,block,hints)
        if semantic:
            _order(block,hints,precise)
        if extended:
            import visual33
            caption=hint(block.get('caption',''),semantic=True,extended=True,precise=precise,bound=bound,compound=compound,dated=dated)
            for claim in [hints,caption]:
                visual33.table(block,claim)
                if precise and not bound:
                    import visual34
                    visual34.table(block,claim,v.get('relationReview'))
            if bound:
                import visual35
                visual35.table(block,[('source',hints),('caption',caption)],v.get('tableBindings',[]),compound=compound,dated=dated)
    elif kind=='diagram':
        _diagram(spec,block,hints)
        if spatial:
            extra=_relation_review(v,hints,block,extended,precise) if semantic else ()
            if semantic and any(set(hint(block.get(k,'')).get('directions',[]))-set(spec['directions'])
                                for k in ('caption','alt')):
                raise ValueError('成品图注或替代文字与图形方向不符')
            _spatial(spec,block,hints,semantic,extra,extended,precise,v.get("relationReview"))
    elif kind=='image':
        if (not re.fullmatch('[a-f0-9]{64}',spec['sha256']) or spec['sha256']!=block.get('sha256')
                or not block.get('path') or not block.get('alt')):
            raise ValueError('图像文件与对读依据不符')
    else:
        raise ValueError('没有有效的图表对象')
    if v.get('binding')!=stamp(ev,frag,block):
        raise ValueError('来源、位置或图表内容变化，须重新核对原页')
    seen.add(key)
    return kind=='image'


def check(ev,by_page,targets,content,seen,result,issue):
    sid=ev['sourceId']
    found=Counter()
    rows=[f for f in ev['fragments'] if f['kind'] in ('图','表','图表')]
    for page in ev['pages']:
        for f in page.get('unlabelled',[]):
            if f.get('page')!=page['page'] or f.get('kind') not in ('图','表','图表') or f.get('excludedReason'):
                issue(f"{sid} 第{page['page']}页 无标题图表类型或页码不符",source=sid)
                continue
            rows.append(f)
    for f in rows:
        label=f"{sid} 第{f['page']}页 第{f.get('line','未编号')}行 {f['kind']} "
        if 'excludedReason' in f:
            if ('sourceItemId' in f or 'visual' in f or not explanation(f.get('excludedReason'))
                    or f.get('classification') not in ('reference','layout','out-of-scope','metadata')):
                issue(label+'排除须说明非教学、引用或范围依据，不能同时绑定图表',source=sid)
            continue
        found[f['page']]+=1
        result['visuals']+=1
        try:
            profile=result.get("profile")
            manual=_verify(ev,f,by_page,targets,content,seen,profile in ("3.1","3.2","3.3","3.4","3.5","3.6","3.7"),
                           profile in ("3.2","3.3","3.4","3.5","3.6","3.7"),profile in ("3.3","3.4","3.5","3.6","3.7"),profile in ("3.4","3.5","3.6","3.7"),profile in ("3.5","3.6","3.7"),profile in ("3.6","3.7"),profile=="3.7")
        except ValueError as e:
            issue(label+str(e),source=sid)
        except (TypeError,KeyError,AttributeError,IndexError,OverflowError):
            issue(label+'图表核查缺少材料或格式无效',source=sid)
        else:
            result['verifiedVisuals']+=1
            result['manualVisuals']+=int(manual)
    for page in ev['pages']:
        if type(page.get('visualCount')) is not int or page['visualCount']!=found[page['page']]:
            issue(f"{sid} 第{page['page']}页 须对照原页登记图表数量，并补齐无标题图表",source=sid)
