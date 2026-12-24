"""Validate optional, reviewed training without changing a single source question."""
import hashlib
import json
import math
import re
from collections import Counter

SAFE_ID = re.compile(r'[A-Za-z0-9][\w.:-]{0,180}', re.ASCII)
KINDS = ('number', 'condition', 'reverse', 'context', 'combined')
def _safe(s):
    return isinstance(s,str) and SAFE_ID.fullmatch(s) and s not in ('constructor','prototype','__proto__')

def _digest(x):
    return hashlib.sha256(json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()

def _context(course):
    sections={s['id']:s for c in course['chapters'] for s in c['sections']}
    questions={q['id']:q for q in course['questions']}
    points={}
    for sid,s in sections.items():
        study=course.get('studyPoints')
        children=s.get('knowledgePoints',study.get(sid,[]) if isinstance(study,dict) else [])
        for p in children if isinstance(children,list) else []:
            if not isinstance(p,dict) or not isinstance(p.get('id'),str):continue
            points[p['id']]=p['questionIds'] if 'questionIds' in p else []
    return {'sections':sections,'questions':questions},points

def _content(item):
    # A pure ID rename is migratable. A changed prompt or solution is not.
    return {k:v for k,v in item.items() if k not in ('id','chapterIds','knowledgeIds','sourceRefs')}

def fingerprint(obj,group,key,targets):
    unit={k:v for k,v in obj.items() if k!='review'}
    linked={v['questionId']: _content(targets['questions'][v['questionId']])
            for v in unit.get('variants',[]) if isinstance(v,dict) and isinstance(v.get('questionId'),str)
            and v['questionId'] in targets['questions']}
    return _digest([group,_content(targets[group][key]),unit,linked])

def bindings(course):
    targets,_=_context(course)
    return {key:fingerprint(unit,group,key,targets)
            for group,items in course.get('active',{}).items() for key,unit in items.items()}

def for_chapter(d,c):
    a=d.get('active',{})
    return {'sections':{s['id']:a['sections'][s['id']] for s in c['sections'] if s['id'] in a.get('sections',{})},
            'questions':{q['id']:a['questions'][q['id']] for q in d['questions']
                         if c['id'] in q['chapterIds'] and q['id'] in a.get('questions',{})}}

def _texts(x):
    if isinstance(x,dict):
        for k,v in x.items():
            if k!='review':yield from _texts(v)
    elif isinstance(x,list):
        for v in x:yield from _texts(v)
    elif isinstance(x,str):yield x

def formulas(course):
    for text in _texts(course.get('active')):
        yield from re.findall(r'\$([^$\n]+)\$',text)

def validate(course):
    if 'active' not in course:return []
    errors=[]
    def error(msg):errors.append('active '+msg+': '+label)
    def fields(obj,names):
        if not isinstance(obj,dict) or set(obj)-set(names.split()):error('fields')
    def text(value):
        if not isinstance(value,str) or not value.strip() or len(value)>12000 or '$' in re.sub(r'\$([^$\n]+)\$','',value or ''):
            error('text')
    def hints(obj):
        if 'hints' not in obj:return
        h=obj['hints']
        if not isinstance(h,list) or not h or len(h)>4 or len(set(map(str,h)))!=len(h):error('hints');return
        for v in h:text(v)
    label='active'
    try:
        targets,points=_context(course)
        a=course['active']
        fields(a,'questions sections')
        if not isinstance(a,dict) or not any(a.values()):return ['invalid active configuration']
        for group in ('sections','questions'):
            items=a.get(group,{})
            if not isinstance(items,dict):error('fields');continue
            for key,obj in items.items():
                label=str(key)
                if not _safe(key) or key not in targets[group]:error('target');continue
                if not isinstance(obj,dict):error('fields');continue
                current=targets[group][key]
                if not _safe(obj.get('version')):error('version')
                if group=='sections':
                    fields(obj,'version review recall predict')
                    if not any(k in obj for k in ('recall','predict')):error('empty')
                    for kind in ('recall','predict'):
                        if kind not in obj:continue
                        v=obj[kind]
                        fields(v,'prompt reason hints' if kind=='recall' else 'prompt reason choices correct')
                        text(v.get('prompt'));text(v.get('reason'));hints(v)
                        if v.get('prompt')==v.get('reason'):error('answer exposed')
                        if 'choices' in v or 'correct' in v:
                            choices,index=v.get('choices'),v.get('correct')
                            if (not isinstance(choices,list) or len(choices)<2 or len(choices)>8 or type(index)!=int
                                or not 0<=index<len(choices) or len({str(c).strip() for c in choices})!=len(choices)):
                                error('choices')
                            else:
                                for choice in choices:text(choice)
                else:
                    fields(obj,'version review hints steps variants parts')
                    if not any(obj.get(k) for k in ('hints','steps','variants','parts')):error('empty')
                    hints(obj)
                    for pid,point in obj.get('parts',{}).items():
                        if pid not in {p['id'] for p in current['parts']} or key not in points.get(point,[]):error('part')
                    for group2 in ('steps','variants'):
                        ids=set()
                        units=obj.get(group2,[])
                        if not isinstance(units,list):error('fields');continue
                        for unit in units:
                            fields(unit,'id prompt reason expected pointId hints'+(' kind change method questionId' if group2=='variants' else ''))
                            name=unit.get('id')
                            if not _safe(name) or name in ids:error('duplicate or unsafe id')
                            ids.add(name)
                            if 'pointId' in unit and key not in points.get(unit['pointId'],[]):error('point')
                            if group2=='variants':
                                if unit.get('kind') not in KINDS:error('variant type')
                                text(unit.get('change'));text(unit.get('method'))
                                if 'questionId' in unit:
                                    ref=unit['questionId']
                                    if (ref==key or ref not in targets[group] or
                                            set(unit)&{'expected','prompt','reason','hints'}):error('link')
                                    continue
                            text(unit.get('prompt'));text(unit.get('reason'));hints(unit)
                            value=unit.get('expected')
                            if 'expected' in unit and (type(value) not in (float,int) or abs(value)>2**53-1 or not math.isfinite(value)):
                                error('number')
                rev=obj.get('review',{})
                if (not isinstance(rev,dict) or set(rev)!={'reviewer','evidence','fingerprint'} or
                    not all(isinstance(rev.get(k),str) and rev[k].strip() for k in ('reviewer','evidence')) or
                    rev.get('fingerprint')!=fingerprint(obj,group,key,targets)):error('review missing or stale')
    except (TypeError,KeyError,ValueError,AttributeError,OverflowError):
        error('fields invalid')
    return errors

def prepare(d):
    """Runtime versions live outside question snapshots and coverage maps."""
    targets,_=_context(d)
    a=d.get('active',{})
    report=Counter()
    versions={}
    for group,rows in targets.items():
        for key,row in rows.items():
            obj=a.get(group,{}).get(key)
            if obj:
                obj['version']=obj['version']+':'+obj['review']['fingerprint'][:32]
                versions[key]=obj['version']
                for k in ('predict','recall'):report[k]+=int(k in obj)
                report['steps']+=len(obj.get('steps',[]))
                report['hints']+=len(obj.get('hints',[]))
                for v in obj.get('variants',[]):report['linked' if 'questionId' in v else 'aiVariants']+=1
            else:versions[key]=_digest(_content(row))[:32]
    d['activeVersions']=versions
    return dict(report)
