"""Bind each source-first observation to an exact visible location.

Check structural evidence, not reviewer independence or the truth of a paraphrase.
"""
import re
import unicodedata

ORIGIN = re.compile(r'来源|出处|原解|原书答案|答案来自|未(?:给出|附|提供)答案|答案由|无答案|provenance|answer source',re.I)
FIELD = {'text','tex','caption','alt','title','reason','check','prompt','task','solution','concept','example','pitfall','label','question','why','explanation'}
LISTS = {'items','rows','columns','values','cells'}
EXCLUDE = {'id','version','sourceRefs','review','grading','data','sha256','path','match','provenance','binding','expected','reviewedDigest','knowledgeIds','chapterIds'}

def norm(text):
    return re.sub(r'[\W_]','',unicodedata.normalize('NFKC',text)).casefold() if isinstance(text,str) else ''

def visible_paths(target, guide=None):
    """Exact paths include nested lists, formulas and table cells. Never follow arbitrary keys."""
    def walk(value,path):
        if isinstance(value,dict):
            for key,child in value.items():
                if key in EXCLUDE:continue
                if isinstance(child,str) and key in FIELD:
                    yield path+(key,),child
                elif isinstance(child,(list,dict)):
                    yield from walk(child,path+(key,))
        elif isinstance(value,list):
            for i,child in enumerate(value):
                if isinstance(child,str) and any(k in LISTS for k in path):
                    yield path+(i,),child
                elif isinstance(child,(list,dict)):
                    yield from walk(child,path+(i,))
    for label,obj in [('target',target),('guide',guide)]:
        if not isinstance(obj,dict):continue
        for k in (('blocks','prompt','parts','answer') if label=='target' else ('whySteps','support','changeCase','layers','coach','links','bridge')):
            if k in obj:yield from walk(obj[k],(label,k))

def useful(text):
    n=norm(text)
    return len(n)>=8 and len(set(n))>=5 and not re.fullmatch(r'(?:已|经|均|全部|原文|核对|核实|校验|确认|复核|通过|无误|一致|完毕|同上|不适用|checked|verified|pass)+',n)

def observation_issue(obs):
    points=obs['expectedPoints']
    if any(not norm(x) for x in points) or len(set(map(norm,points)))!=len(points):
        return '原件观察要点为空或重复'
    kinds=obs.get('pointKinds',['content']*len(points))
    if not isinstance(kinds,list) or len(kinds)!=len(points) or any(x not in ('content','origin') for x in kinds):
        return '要点类型必须与原件要点逐一对应'
    if 'content' not in kinds:return '来源声明不能替代正文核查'
def problem(sample,record,obs,targets,course):
    pairs=record.get('comparisons')
    if not isinstance(pairs,list) or not pairs:return '缺少逐项对照'
    issue=observation_issue(obs)
    if issue:return issue
    points=obs['expectedPoints']
    kinds=obs.get('pointKinds',['content']*len(points))
    maps,used,notes,covered={},{},set(),set()
    for pair in pairs:
        if not isinstance(pair,dict):return '对照项格式错误'
        tid,idx=pair.get('targetId'),pair.get('point')
        if (not isinstance(tid,str) or tid not in sample['targetIds'] or tid not in targets or
            type(idx) is not int or not 0<=idx<len(points)):return '目标或要点编号未对应本样本'
        target=targets[tid]
        point=points[idx]
        label=f'要点 {idx+1}（{tid}）'
        if kinds[idx]=='origin':
            if (not ORIGIN.search(point) or set(pair)!={'point','targetId','provenance'} or
                not norm(pair.get('provenance')) or pair['provenance']!=(target.get('answer') or {}).get('provenance')):
                return label+' 需独立核对实际答案出处'
            if idx in covered:return label+' 重复来源'
            covered.add(idx)
            continue
        if 'provenance' in pair:return label+' 仅有答案来源，缺正文或解答依据'
        quote,path=pair.get('quote'),pair.get('path')
        source,link=pair.get('sourceKey'),pair.get('why')
        if not isinstance(path,list) or not path or any(type(k) not in (str,int) for k in path):
            return label+' 缺少具体的成品路径 path'
        if tid not in maps:maps[tid]=dict(visible_paths(target,course.get('deepReading',{}).get(tid)))
        value=maps[tid].get(tuple(path))
        if not value or not norm(quote) or len(quote)>320 or quote not in value:
            return label+' 引文不在指定的可读位置'
        if not norm(source) or source not in point or len(norm(source))<2:
            return label+' sourceKey 应取自对应的原件观察要点'
        if not useful(link) or source not in link or norm(link) in notes or norm(link) in (norm(quote),norm(point)):
            return label+' 逐项写明原件要点与引文的联系，不得重复套用'
        notes.add(norm(link))
        anchor=pair.get('quoteKey')
        if not norm(anchor) or anchor not in quote or anchor not in link:
            return label+' quoteKey 应定位到引文和复核说明的共同依据'
        compact=norm(quote)
        if len(compact)<4 and not (re.search(r'\d',quote) and len(compact)>=2):
            return label+' 引文太短，请连同条件或结论定位'
        if len(norm(anchor))<2 and not re.fullmatch(r'[+−-]?\d',anchor):
            return label+' 引文关键依据过短'
        if path[:3]==['target','answer','blocks']:
            part=pair.get('partId')
            rows=course.get('partSolutions',{}).get(tid,{})
            if not isinstance(part,str) or part not in rows or len(path)<5 or path[3] not in rows[part].get('blocks',[]):
                return label+' 解析摘录需要定位到所属小问和解答块'
            # A block shared by several answers can contain several distinct conclusions.
            owners=set()
            for pid,row in rows.items():
                end=row.get('conclusion') or {}
                segment=end.get('quote')
                if segment and path[3]==end.get('block') and (quote in segment or segment in quote):
                    owners.add(pid)
            if owners and part not in owners:return label+' 引用的结论属于另一小问'
        elif 'partId' in pair:
            return label+' partId 只用于解答块'
        key=(tid,norm(quote))
        if key in used:
            prior,other=used[key]
            if idx in prior or norm(anchor) in other or not useful(pair.get('sharedReason')):
                return label+' 重复引文，需分别定位不同依据并解释共用原因'
        seen,anchors=used.setdefault(key,(set(),set()))
        seen.add(idx);anchors.add(norm(anchor))
        covered.add(idx)
    missing=set(range(len(points)))-covered
    if missing:return '漏核原件要点 '+','.join(str(i+1) for i in sorted(missing))
