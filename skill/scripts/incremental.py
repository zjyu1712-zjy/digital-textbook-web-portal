"""Scoped 2.9 review inputs. Hashing never grants review approval."""
import hashlib,json
from collections import defaultdict
from pathlib import Path

def current(d):
    return isinstance(d.get('sourceIntegrity'),dict) and d['sourceIntegrity'].get('profile') in ('2.9','3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7')

def digest(x):
    return hashlib.sha256(json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':')).encode()).hexdigest()

def evidence(inv, ids=None, targets=None):
    # Ignore only wording of non-instructional presentation notes. A changed
    # classification or blank reason still requires reconciliation/validation.
    result=[]
    for raw in inv.get('pageEvidence',[]):
        item=dict(raw)
        for key in ('paragraphs','fragments','candidates'):
            entries=[]
            for part in item.get(key,[]):
                if ids is not None and part.get('sourceItemId') and part.get('sourceItemId') not in ids and part.get('targetId') not in targets:
                    continue
                if part.get('classification') in {'metadata','header','footer','layout'} and str(part.get('excludedReason') or '').strip():
                    part={**part,'excludedReason':True}
                entries.append(part)
            if key in item:item[key]=entries
        result.append(item)
    return result

def manifest(inv):
    # Sampling depends on the population, not on a paragraph's destination.
    return {**inv,'pageEvidence':[{k:v for k,v in ev.items() if k not in
        ('paragraphs','fragments','candidates')} for ev in inv.get('pageEvidence',[])]}

def local_inputs(d, targets):
    data={key:{t:v for t,v in d.get(key,{}).items() if t in targets}
            for key in ('gradeProofs','deepReading','transferKinds') if isinstance(d.get(key),dict)}

    if (d.get('sourceIntegrity') or {}).get('profile') in ('3.4','3.5','3.6','3.7'):
        # Untagged receipts cannot safely be assigned to a single chapter.
        reviews=d.get('calculationReviews',{})
        if isinstance(reviews,dict):
            data['calculationReviews']={k:digest(r) for k,r in reviews.items()
                if not isinstance(r,dict) or not isinstance(r.get('targetId'),str)
                or not r.get('targetId') or r['targetId'] in targets}
    return data

def review_checkpoint(d,inv):
    from review_audit import review_fingerprint,_context
    from active_learning import bindings
    sources,items,chapters,targets,locations=_context(d,inv)
    # Preserve changes of a prerequisite, shared stem or a cross-chapter rule.
    dependencies=defaultdict(set)
    for sid,guide in d.get('deepReading',{}).items():
        for link in guide.get('links',[]):dependencies[sid].add(link['sectionId'])
        practice=guide.get('coach',{}).get('practiceId')
        case=guide.get('changeCase',{}).get('practiceId')
        if case:dependencies[sid].add(case)
        if practice:dependencies[sid].add(practice)
        for step in guide.get('whySteps',[]):
            if step.get('match'):dependencies[sid].add(step['match']['questionId'])
    for q in d['questions']:
        dependencies[q['id']].update(q.get('knowledgeIds',[]))
    rule_ids=defaultdict(list)
    def linked(obj):
        if isinstance(obj,dict):
            if 'targetId' in obj:yield obj['targetId']
            for value in obj.values():yield from linked(value)
        elif isinstance(obj,list):
            for value in obj:yield from linked(value)
    for rule in d.get('disciplineChecks',[]):
        ids=set(linked(rule))
        for tid in ids:
            rule_ids[tid].append(rule)
            dependencies[tid].update(ids-{tid})
    active=bindings(d)
    local,locinv=scope_inputs(d,inv)
    targets_meta={tid:digest([review_fingerprint(local,locinv,[tid]),rule_ids[tid],active.get(tid),
                 d.get('studyPoints',{}).get(tid),[r for r in d.get('recallItems',[]) if r.get('sectionId')==tid]])
                 for tid in targets}
    # Rule-only edits require rerunning verification, not reauthoring the textbook.
    rules={p.name:digest(p.read_text(encoding='utf-8')) for p in Path(__file__).parent.glob('*.py')
           if p.name not in ('doctor.py','package_skill.py')}
    return dict(rules=rules,**changes_by_source(d,inv),format='review-checkpoint-1',book=d['id'],targets=targets_meta,locations=locations,
                dependencies={k:sorted(v) for k,v in dependencies.items()},
                chapterConfig={cid:digest({k:v for k,v in ch.items() if k!='sections'}|{'order':[s['id'] for s in ch['sections']]}) for cid,ch in chapters.items()},
                sources=digest([sources,manifest(inv),d.get('scope'),d.get('taskContract'),d.get('organization')]),
                globalSettings=digest([d.get(k) for k in ('disciplines','pointLocations','preparation','migrations','preferencesVersion')]),
                renderer=__import__('chapter_status').renderer_fingerprint())

def review_delta(a,b):
    if a and (a['book']!=b['book'] or a['format']!=b['format']):raise ValueError('检查点属于不同教材或格式')
    def changed(key):
        x,y=a.get(key,{}),b.get(key,{})
        return {i for i in set(x)|set(y) if x.get(i)!=y.get(i)}
    dirty=changed('targets')|changed('dependencies')|changed('locations')
    chapters=changed('chapterConfig')
    reverse=defaultdict(set)
    for data in (a,b):
        for target,origins in data.get('dependencies',{}).items():
            for origin in origins:reverse[origin].add(target)
    queue=list(dirty)
    while queue:
        for dst in reverse[queue.pop()]-dirty:
            dirty.add(dst)
            queue.append(dst)
    for data in (a,b):
        for t in dirty:chapters.update(data.get('locations',{}).get(t,[]))
    global_change=a.get('globalSettings')!=b['globalSettings']
    if global_change:chapters.update(b['chapterConfig'])
    changes=changed('sourceDigests')
    unresolved=changes-changed('sourceParts')
    return dict(changedRules=sorted(changed('rules')),changedPages=sorted(changed('pageDigests')),unresolvedSources=sorted(unresolved),
                targets=sorted(dirty),chapters=sorted(chapters),reconcileSources=a.get('sources')!=b['sources'],
                sharedSettingsChanged=global_change,retestRenderer=a.get('renderer')!=b['renderer'],
                note='仅用于安排重审。仍需全局对账、严格校验与实际成品回归。')


def scope_inputs(d,inv):
    """Local scheduling only. The authoritative full review still binds the original bytes."""
    if d.get('sourceIntegrity',{}).get('profile') not in ('3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7'):
        return d,inv
    # Do not use aggregate file/page digests to assign unrelated academic work.
    # Reconciliation and the full audit below separately retain those digests.
    def drop(obj,*fields):
        return {k:v for k,v in obj.items() if k not in fields}
    local={**d,'sources':[drop(x,'sha256') for x in d.get('sources',[])]}
    local['deepReading']={sid:drop(g,'review') for sid,g in d.get('deepReading',{}).items()}
    scans=[]
    for ev in inv.get('pageEvidence',[]):
        if ev.get('scanVersion') not in (5,6,7,8,9,10,11,12):
            scans.append(ev)
            continue
        # Only mapped textual content can be scoped to individual targets.
        # Figures, ambiguous pages and new/missing observations stay conservative.
        scans.append({**drop(ev,'sha256','scanDigest','pages'),
                      'pages':[drop(p,'sha256','itemIds') if p.get('state')=='readable' and
                               p.get('visualCount')==0 else p for p in ev['pages']]})
    return local,{**inv,'pageEvidence':scans}


def changes_by_source(d,inv):
    out={'pageDigests':{},'sourceDigests':{},'sourceParts':{}}
    if d.get('sourceIntegrity',{}).get('profile') not in ('3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7'):return out
    for row in d.get('sources',[]):
        out['sourceDigests'][row['id']]=row.get('sha256')
    for ev in inv.get('pageEvidence',[]):
        sid=ev['sourceId']
        out['sourceParts'][sid]=digest([ev.get('paragraphs'),ev.get('fragments'),ev.get('candidates')])
        for page in ev['pages']:
            out['pageDigests'][sid+'/'+str(page['page'])]=digest(page)
    return out
