"""Source-to-output checks for numbered and uncaptioned visuals. No OCR or image inference."""
import hashlib
import json
import re
from collections import Counter
from coverage29 import explanation


def _digest(value):
    data=json.dumps(value,ensure_ascii=False,sort_keys=True,separators=(',',':'))
    return hashlib.sha256(data.encode()).hexdigest()


_NUMBER=r'[+−-]?\d+(?:\.\d+)?%?'
_SEQUENCE=re.compile(r'(?:测量值|观测值|数据|读数)(?:依次|分别)?[是为：:]\s*('
                     +_NUMBER+r'(?:[\s,，、和及与]+'+_NUMBER+r')+)')
_SLOPE={'向右下':'down','向右上':'up','向左下':'up','向左上':'down'}


def hint(line):
    """A small set of explicit caption claims, never a guess from a subject name."""
    hints={}
    series=_SEQUENCE.search(line)
    if series:
        hints['data']=[_digest(x) for x in re.findall(_NUMBER,series[1])]
    slopes={v for k,v in _SLOPE.items() if k in line}
    if slopes:
        hints['directions']=sorted(slopes)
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


def _verify(ev,frag,by_page,targets,content,seen):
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
    elif kind=='diagram':
        _diagram(spec,block,hints)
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
            manual=_verify(ev,f,by_page,targets,content,seen)
        except ValueError as e:
            issue(label+str(e),source=sid)
        except (TypeError,KeyError,AttributeError,IndexError):
            issue(label+'图表核查缺少材料或格式无效',source=sid)
        else:
            result['verifiedVisuals']+=1
            result['manualVisuals']+=int(manual)
    for page in ev['pages']:
        if type(page.get('visualCount')) is not int or page['visualCount']!=found[page['page']]:
            issue(f"{sid} 第{page['page']}页 须对照原页登记图表数量，并补齐无标题图表",source=sid)
