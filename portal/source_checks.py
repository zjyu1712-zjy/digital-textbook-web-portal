"""Connect the pinned reader's page scan and evidence bindings to web jobs."""
import copy
import json


def _require(condition, message):
    if not condition:
        raise ValueError(message)


def scan_sources(pipeline, root, manifest, sources, pages):
    """Capture observations before any authoring request, including empty PDF pages."""
    files = {row['id']: row for row in manifest['files']}
    observations = []
    for source in sources:
        sid = source['id']
        texts = [p['text'] for p in pages if p['sourceId'] == sid]
        _require(texts, source['title'] + ' 缺少可核查原页。')
        if manifest['learningTask'] == 'targeted-review':
            # Same canonical selection bytes as prepare_review_sources, not the whole backup.
            original = json.dumps(texts, ensure_ascii=False, sort_keys=True, allow_nan=False).encode()
        else:
            original = (root / files[sid]['path']).read_bytes()
        # Only extraction boundaries are pages. The scanner consumes one final separator.
        raw = ('\f'.join(text.replace('\f', '\n') for text in texts) + '\f').encode()
        scan = pipeline.source_integrity.scan_pages(sid,raw,original,count=len(texts),
            numbered=source['role'] in ('question_bank', 'exam', 'past_exam'))
        _require(scan['sha256'] == source['sha256'] and len(scan['pages']) == len(texts),
                 source['title'] + ' 原件摘要或分页数目不符。')
        observations.append(scan)
    return observations


def scan_index(scans, pages):
    """Never send a whole private scan or other sources' contents with a single page."""
    by_id = {}
    for scan in scans:
        local = [p for p in pages if p['sourceId'] == scan['sourceId']]
        for p, info in zip(local,scan['pages']):
            by_id[p['id']] = [copy.deepcopy(c) for c in scan['candidates'] if c['page'] == info['page']]
    return by_id


def attach_pages(scans, pages, audits, plan):
    """Resolve the frozen observations against the independent inventory, before generation."""
    decisions = {p['pageId']:p for p in audits}
    excluded = {item['itemId']:item['reason'] for item in plan.get('excluded',[])}
    reference = {r['sourceId'] for r in plan['taskContract']['sourceUses'] if r['usage']=='reference'}
    unit = {iid:u['id'] for ch in plan['chapters'] for u in ch['units'] for iid in u['itemIds']}
    for scan in scans:
        sid = scan['sourceId']
        local = [p for p in pages if p['sourceId']==sid]
        for i,(p,info) in enumerate(zip(local,scan['pages'])):
            audit = decisions[p['id']]
            info['itemIds'] = [r['id'] for r in audit['items'] if r['id'] not in excluded]
            if not info['itemIds'] and audit['items']:
                info['checkedReason'] = '本页在约定范围外。' + '；'.join(excluded[r['id']] for r in audit['items'])
            elif not info['itemIds'] or info['state'] != 'readable':
                _require(str(audit.get('reason') or '').strip() and
                         (info['state']=='readable' or p['image'] or not p['text'].strip()),
                         p['locator']+' 缺少可辨认原文或原页核查依据。')
                info['checkedReason'] = audit['reason']
            for row in audit['items']:
                if row['id'] in excluded or sid in reference:
                    continue
                if row['kind'] in ('example','exercise'):
                    _require(row['expectedParts'],p['locator']+' 原题缺少小问清单。')
                if row.get('continuesOnNext') or row.get('continuesFromPrevious'):
                    for flag,delta,other in (('continuesOnNext',1,'continuesFromPrevious'),
                                             ('continuesFromPrevious',-1,'continuesOnNext')):
                        if not row.get(flag):
                            continue
                        j = i + delta
                        _require(0<=j<len(local) and any(r.get(other) and unit.get(r['id'])==unit[row['id']]
                            for r in decisions[local[j]['id']]['items']),p['locator']+' 跨页条目没有在同一单元完整接续。')
        for c in scan['candidates']:
            p = local[c['page']-1]
            label = p['locator'] + ' ' + c['label']
            audit = decisions[p['id']]
            if sid in reference:
                c['excludedReason'] = '本资料已由使用者指定为仅作对照。'
                continue
            matches = [r for r in audit['items'] if r['kind'] in ('example','exercise') and
                       (r.get('candidateLine') == c['line'] or
                        (r.get('candidateLine') is None and r['label'].strip() == c['label']))]
            if not matches:
                # Only non-question observations can be rejected. Require an explicit reason
                # and present it again to the independent global reviewer.
                dismissed = [r for r in audit.get('nonQuestionLines',[]) if isinstance(r,dict)
                             and r.get('line')==c['line'] and isinstance(r.get('reason'),str) and r['reason'].strip()]
                _require(len(dismissed)==1 and (audit['pageKind']!='teaching' or
                         any(r['kind'] not in ('example','exercise') and r.get('candidateLine')==c['line']
                             for r in audit['items'])),label+' 在原页出现但清单未对应到原题。')
                c['excludedReason'] = dismissed[0]['reason']
                continue
            _require(len(matches)==1,label+' 题号匹配不唯一。')
            item = matches[0]
            if item['id'] in excluded:
                c['excludedReason'] = excluded[item['id']]
                continue
            _require(len(c['parts']) <= len(item['expectedParts']),label+' 小问数量少于原页。')
            if c['warnings']:
                reason = item.get('checkedReason')
                _require(isinstance(reason,str) and reason.strip(),label+' 需核对编号跳跃和小问顺序。')
                c['checkedReason'] = reason
            c['sourceItemId'] = item['id']
            for n in range(c['page'],c['lastPage']):
                later = decisions[local[n]['id']]
                continuation = [r for r in later['items'] if r.get('continuesFromPrevious') and
                                unit.get(r['id']) == unit[item['id']] and r['label'] == item['label']]
                _require(len(continuation)==1 and item.get('continuesOnNext'),label+' 跨页小问没有归入同一题。')
                _require(set(continuation[0]['expectedParts'])==set(item['expectedParts']),
                         label+' 跨页小问列表不一致。')
                c.setdefault('continuationItemIds',[]).append(continuation[0]['id'])
                scan['pages'][n]['itemIds'].append(item['id'])


def bind_candidates(scans, course):
    questions = {q['id'] for q in course['questions']}
    coverage = {r['sourceItemId']:r['targets'] for r in course['coverage']}
    for scan in scans:
        for row in scan['candidates']:
            if row.get('sourceItemId'):
                ids = questions.intersection(coverage.get(row['sourceItemId'], []))
                _require(len(ids)==1,row['label']+' 必须映射到同一完整父题。')
                _require(all(questions.intersection(coverage.get(i,[]))==ids for i in row.get('continuationItemIds',[])),
                         row['label']+' 跨页题被拆成了不同的父题。')
                row['questionId'] = next(iter(ids))


def check_answers(pipeline, unit, sources, items):
    """Use the pinned block validator before spending a separate review request."""
    questions = {q['id']:q for q in unit['questions']}
    errors = []
    targets = {row['sourceItemId']:row['targets'] for row in unit['coverage']}
    source_pages = {s['id'] for s in sources if s.get('usage')!='reference'}
    for item in items:
        if item['kind'] not in ('example','exercise') or item['sourceId'] not in source_pages:
            continue
        linked = set(targets.get(item['id'],[])) & questions.keys()
        if len(linked)!=1:
            errors.append(item['label']+' 必须对应同一完整父题。')
            continue
        q = questions[next(iter(linked))]
        if ({p['id'] for p in q['parts']}!=set(item['expectedParts']) or
                not any(r['sourceId']==item['sourceId'] for r in q['sourceRefs'])):
            errors.append(item['label']+' 小问或来源与原题不一致。')
    pipeline.source_integrity._parts(unit.get('partSolutions',{}), questions,
        {s['id']:s for s in sources}, {'verifiedParts':0}, lambda msg,*_:errors.append(msg))
    return errors


def review_extras(unit, review, reviewer):
    """The author is not allowed to supply verification records."""
    proofs = review.get('partReviews',{})
    expected = {q['id']:{p['id'] for p in q['parts']} for q in unit['questions']}
    def complete(rows, keys):
        return isinstance(rows,dict) and set(rows)==set(keys) and all(
            isinstance(v,str) and v.strip() for v in rows.values())
    if not isinstance(proofs,dict) or set(proofs)!=set(expected) or any(
            not complete(proofs[qid],parts) for qid,parts in expected.items()):
        return ['独立核查缺少逐小问解答、条件或来源证据。']
    guides = unit.get('deepReading',{})
    texts = review.get('deepReviews',{})
    if not complete(texts,guides):
        return ['独立核查缺少分层讲解证据。']
    for sid,guide in guides.items():
        guide['review'] = dict(reviewer=reviewer,evidence=texts[sid])
    return []


def remap(course, aliases):
    for name in ('deepReading','partSolutions'):
        if name in course:
            course[name] = {aliases[k]:v for k,v in course[name].items()}
    for entry in course.get('deepReading',{}).values():
        for edge in entry.get('links',[]):
            edge['sectionId'] = aliases[edge['sectionId']]
    for rule in course.get('disciplineChecks',[]):
        for key in ('target','expected','other','result'):
            if isinstance(rule.get(key),dict):
                rule[key]['targetId'] = aliases[rule[key]['targetId']]
