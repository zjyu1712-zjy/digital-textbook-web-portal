"""Connect the pinned reader's page scan and evidence bindings to web jobs."""
import copy
import json
import hashlib


def _require(condition, message):
    if not condition:
        raise ValueError(message)


def review_text(text):
    """One selected record per line, without altering the original selection's SHA or book ID."""
    return json.dumps(json.loads(text),ensure_ascii=False,separators=(',',':'),allow_nan=False)


def _scan_text(pipeline, text, targeted):
    if targeted:
        # Keep the digest of the full selected record. The teaching material is
        # the saved prompt, never the JSON keys, attachment metadata or a score.
        prompt = json.loads(text)['questionSnapshot']['prompt']
        text = '\n'.join(pipeline.source_integrity.coverage29.flatten(b) for b in prompt)
        _require(text.strip(), '没有可核对的原题文字或图表说明。')
    return text.replace('\f', '\n').replace('\r\n','\n').replace('\r','\n')


def sentence_texts(pipeline, scans, sources, pages, targeted):
    """Join original page text to observations privately. Never store strings in scans."""
    result = {}
    core = pipeline.source_integrity
    for scan, source in zip(scans, sources):
        sid = scan['sourceId']
        numbered = source['role'] in ('question_bank', 'exam', 'past_exam') and not targeted
        observed = iter(scan['paragraphs'])
        for n, page in enumerate((page for page in pages if page['sourceId']==sid),1):
            text = _scan_text(pipeline,page['text'],targeted)
            if n==1:
                text = text.removeprefix('\ufeff')
            for line, column, original in core._segments(text,4,numbered):
                p = next(observed,None)
                _require(p and (p['page'],p['line'],p['column'])==(n,line,column)
                         and hashlib.sha256(original.encode()).hexdigest()==p['sha256'],
                         '原句定位与原件内容不一致。')
                if 'sourceItemId' in p:
                    result[_paragraph_key(p)] = core.coverage29.sentences(original)
        _require(next(observed,None) is None,'原句定位缺少对应原文。')
    return result


def scan_sources(pipeline, root, manifest, sources, pages):
    """Capture observations before any authoring request, including empty PDF pages."""
    files = {row['id']: row for row in manifest['files']}
    observations = []
    for source in sources:
        sid = source['id']
        texts = [p['text'] for p in pages if p['sourceId'] == sid]
        _require(texts, source['title'] + ' 缺少可核查原页。')
        targeted = manifest['learningTask'] == 'targeted-review'
        if targeted:
            # Same canonical selection bytes as prepare_review_sources, not the whole backup.
            original = json.dumps(texts, ensure_ascii=False, sort_keys=True, allow_nan=False).encode()
        else:
            original = (root / files[sid]['path']).read_bytes()
        # Only extraction boundaries are pages. The scanner consumes one final separator.
        raw = ('\f'.join(_scan_text(pipeline,text,targeted) for text in texts) + '\f').encode()
        core = pipeline.source_integrity
        if targeted:
            # Each snapshot already has its own question and part IDs. Never
            # attach a following selected question's parts to the preceding one.
            scan = None
            for n,body in enumerate(raw[:-1].split(b'\f'),1):
                entry = core.scan_pages(sid,body+b'\f',original,first=n,count=1,version=4)
                if scan is None:
                    scan = entry
                else:
                    for key in ('pages','candidates','fragments','paragraphs'):
                        scan[key].extend(entry[key])
            scan['count'] = len(texts)
            scan['scanDigest'] = core._scan_digest(scan)
        else:
            scan = core.scan_pages(sid,raw,original,count=len(texts),version=4,
                numbered=source['role'] in ('question_bank', 'exam', 'past_exam'))
        _require(scan['sha256'] == source['sha256'] and len(scan['pages']) == len(texts),
                 source['title'] + ' 原件摘要或分页数目不符。')
        observations.append(scan)
    return observations


def scan_index(scans, pages, key='candidates'):
    """Never send a whole private scan or other sources' contents with a single page."""
    by_id = {}
    for scan in scans:
        local = [p for p in pages if p['sourceId'] == scan['sourceId']]
        by_page = {}
        for row in scan[key]:
            by_page.setdefault(row['page'],[]).append({k:v for k,v in row.items() if k not in ('sha256','sentences')})
        for p, info in zip(local,scan['pages']):
            by_id[p['id']] = copy.deepcopy(by_page.get(info['page'],[]))
    return by_id


def _bind_fragments(page, audit, fragments, excluded, reference):
    """Require explicit same-page decisions for every independent observation."""
    label = page['locator'] + ' 原页片段'
    if reference:
        for entry in fragments:
            entry['excludedReason'] = '本资料已由使用者指定为仅作对照。'
        return
    # Scan v4 may split several figures/notes on one line. Their legacy fragment
    # records have no column, so keep every observation under the line decision.
    by_line = {}
    for entry in fragments:
        by_line.setdefault(entry['line'],[]).append(entry)
    decided = set()
    for item in audit['items']:
        lines = item.get('fragmentLines', [])
        _require(isinstance(lines, list), label + '行号须为数组。')
        for line in lines:
            _require(type(line) is int and line in by_line and line not in decided,
                     label + '行号无效或有重复归属。')
            decided.add(line)
            for entry in by_line[line]:
                if item['id'] in excluded:
                    entry['excludedReason'] = excluded[item['id']]
                else:
                    entry['sourceItemId'] = item['id']
    for key, field in [('nonTeachingFragments','excludedReason'), ('sharedFigures','sharedReason')]:
        for decision in audit.get(key, []):
            line, reason = decision.get('line'), decision.get('reason')
            _require(type(line) is int and line in by_line and isinstance(reason,str) and reason.strip(),
                     label + '缺少已识别的行号或具体理由。')
            entries = by_line[line]
            if field == 'sharedReason':
                _require(len(entries)==1 and entries[0]['kind'] in ('图','表','图表')
                         and entries[0].get('sourceItemId') and field not in entries[0],
                         label + '共享图表须先核对归属。')
            else:
                _require(line not in decided, label + '不能同时排除和收录同一行。')
                decided.add(line)
            for entry in entries:
                entry[field] = reason
    for line, entries in by_line.items():
        _require(line in decided, label + f"第 {line} 行的{entries[0]['kind']}没有对应同页条目或明确排除依据。")


def _bind_paragraphs(page, audit, paragraphs, excluded, reference):
    """Freeze one inventory decision per physical position, before seeing any authored blocks."""
    label = page['locator'] + ' 原段'
    if reference:
        for p in paragraphs:
            p.update(classification='out-of-scope',excludedReason='本资料已由使用者指定为仅作对照。')
        return
    pending = {(p['line'],p['column']):p for p in paragraphs}
    def take(ref):
        _require(isinstance(ref,dict) and type(ref.get('line')) is int and type(ref.get('column')) is int,
                 label+'需要整数行列号。')
        key = ref['line'],ref['column']
        _require(key in pending, label+f'第 {key[0]} 行第 {key[1]} 列不存在或重复归属。')
        return pending.pop(key)
    for item in audit['items']:
        refs = item.get('paragraphRefs',[])
        _require(isinstance(refs,list),label+'归属应为数组。')
        for ref in refs:
            p = take(ref)
            if item['id'] in excluded:
                p.update(classification='out-of-scope',excludedReason=excluded[item['id']])
            else:
                p['sourceItemId'] = item['id']
    for decision in audit.get('excludedParagraphs',[]):
        p = take(decision)
        kind, reason = decision.get('classification'), decision.get('reason')
        _require(kind in ('heading','header','footer','metadata','layout','out-of-scope')
                 and isinstance(reason,str) and reason.strip(), label+'排除缺少有效分类或具体依据。')
        p.update(classification=kind,excludedReason=reason)
    if pending:
        line,column = next(iter(pending))
        raise ValueError(label+f'第 {line} 行第 {column} 列缺少同页归属或排除依据。')


def attach_pages(scans, pages, audits, plan):
    """Resolve the frozen observations against the independent inventory, before generation."""
    decisions = {p['pageId']:p for p in audits}
    excluded = {item['itemId']:item['reason'] for item in plan.get('excluded',[])}
    reference = {r['sourceId'] for r in plan['taskContract']['sourceUses'] if r['usage']=='reference'}
    unit = {iid:u['id'] for ch in plan['chapters'] for u in ch['units'] for iid in u['itemIds']}
    for scan in scans:
        sid = scan['sourceId']
        local = [p for p in pages if p['sourceId']==sid]
        _require(scan.get('scanVersion') == 4 and len(local) == len(scan['pages']), '原页观察版本或分页不符。')
        fragments = {}
        for fragment in scan['fragments']:
            fragments.setdefault(fragment['page'], []).append(fragment)
        for i,(p,info) in enumerate(zip(local,scan['pages'])):
            audit = decisions[p['id']]
            _bind_fragments(p,audit,fragments.get(info['page'],[]),excluded,sid in reference)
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
                        linked = [r for r in decisions[local[j]['id']]['items']
                                  if r.get(other) and r['label']==row['label'] and r['kind']==row['kind']
                                  and r.get('expectedParts')==row.get('expectedParts')
                                  and unit.get(r['id'])==unit[row['id']]] if 0<=j<len(local) else []
                        _require(len(linked)==1,p['locator']+' 跨页条目须使用相同标签、类型及小问，并在同一单元唯一接续。')
                        if row['kind'] in ('example','exercise') and delta==1:
                            row['continuedBy'] = linked[0]['id']
        def same_position(row,c):
            return (row.get('candidateLine') == c['line'] and
                    row.get('candidateColumn',c['column']) == c['column'])

        seen_questions = set()
        positions = {}
        for c in scan['candidates']:
            positions[c['page'],c['line']] = positions.get((c['page'],c['line']),0)+1
        for c in scan['candidates']:
            p = local[c['page']-1]
            label = p['locator'] + ' ' + c['label']
            audit = decisions[p['id']]
            if sid in reference:
                c['excludedReason'] = '本资料已由使用者指定为仅作对照。'
                continue
            matches = [r for r in audit['items'] if r['kind'] in ('example','exercise') and
                       (same_position(r,c) or
                        (r.get('candidateLine') is None and r['label'].strip() == c['label']))]
            if not matches:
                # Only non-question observations can be rejected. Require an explicit reason
                # and present it again to the independent global reviewer.
                dismissed = [r for r in audit.get('nonQuestionLines',[]) if isinstance(r,dict)
                             and r.get('line')==c['line'] and
                             r.get('column',c['column'] if positions[c['page'],c['line']]==1 else None)==c['column']
                             and isinstance(r.get('reason'),str) and r['reason'].strip()]
                _require(len(dismissed)==1 and (audit['pageKind']!='teaching' or
                         any(r['kind'] not in ('example','exercise') and same_position(r,c)
                             for r in audit['items'])),label+' 在原页出现但清单未对应到原题。')
                c['excludedReason'] = dismissed[0]['reason']
                continue
            _require(len(matches)==1,label+' 题号匹配不唯一。')
            item = matches[0]
            _require(item['id'] not in seen_questions,label+' 不同原题不能合并为同一清单条目。')
            seen_questions.add(item['id'])
            if item['id'] in excluded:
                c['excludedReason'] = excluded[item['id']]
                continue
            _require(len(c['parts']) <= len(item['expectedParts']),label+' 小问数量少于原页。')
            if c['warnings']:
                reason = item.get('checkedReason')
                _require(isinstance(reason,str) and reason.strip(),label+' 需核对编号跳跃和小问顺序。')
                c['checkedReason'] = reason
            c['sourceItemId'] = item['id']
            prior = item
            for n in range(c['page'],c['lastPage']):
                later = decisions[local[n]['id']]
                continuation = [r for r in later['items'] if r['id']==prior.get('continuedBy')]
                _require(len(continuation)==1,label+' 跨页小问没有归入同一题。')
                prior = continuation[0]
                c.setdefault('continuationItemIds',[]).append(prior['id'])
                if item['id'] not in scan['pages'][n]['itemIds']:
                    scan['pages'][n]['itemIds'].append(item['id'])
        by_page = {}
        for p in scan['paragraphs']:
            by_page.setdefault(p['page'],[]).append(p)
        for page,info in zip(local,scan['pages']):
            _bind_paragraphs(page,decisions[page['id']],by_page.get(info['page'],[]),excluded,sid in reference)
        owner = {(p['page'],p['line'],p['column']):p.get('sourceItemId') for p in scan['paragraphs']}
        for c in scan['candidates']:
            if 'sourceItemId' in c:
                _require(owner[c['page'],c['line'],c['column']]==c['sourceItemId'],
                         c['label']+' 原段须归属对应原题，不能排除或挪至其他条目。')


def has_private_evidence(value):
    """Do not allow model-authored copies of private review records in reader data."""
    if isinstance(value, dict):
        if set(value) & {'gradeProofs','passageReviews','passageRequests','paragraphBindings',
                         'pageEvidence','pageParagraphs','paragraphRefs','gradeChecks'}:
            return True
        return any(has_private_evidence(x) for x in value.values())
    return isinstance(value,list) and any(has_private_evidence(x) for x in value)


def _paragraph_key(row):
    return row['sourceItemId'],row['line'],row['column']


def check_paragraphs(pipeline, unit, paragraphs):
    """Only validate author choices here. No digest is issued before independent review."""
    if set(unit) & {'passageReviews','passageRequests','pageEvidence','passages','gradeChecks'}:
        return ['生成阶段不能自行填写逐句核查记录或判分结果。']
    expected = {_paragraph_key(p):p for p in paragraphs}
    bindings = unit.get('paragraphBindings',[])
    if not isinstance(bindings,list):
        return ['原段映射 paragraphBindings 须为数组。']
    content = {s['id']:s['blocks'] for s in unit['sections']}
    questions = {q['id']:q['prompt']+q['answer']['blocks'] for q in unit['questions']}
    content.update(questions)
    coverage = {r['sourceItemId']:r['targets'] for r in unit['coverage'] if r.get('status')=='covered'}
    errors = []
    for row in bindings:
        if (not isinstance(row,dict) or set(row)!={'sourceItemId','line','column','targetId','blocks'}
                or type(row['line']) is not int or type(row['column']) is not int
                or _paragraph_key(row) not in expected):
            errors.append('原段映射重复、行列归属或字段错误。')
            continue
        iid,line,column = key = _paragraph_key(row)
        original = expected.pop(key)
        target, indices = row['targetId'],row['blocks']
        blocks = content.get(target,[])
        if original.get('questionStart') and target not in questions:
            errors.append(f'{iid} 第 {line} 行第 {column} 列题首原段必须指向原题。')
        if (target not in coverage.get(iid,[]) or not isinstance(indices,list) or not indices
                or not all(type(i) is int and 0<=i<len(blocks) and pipeline.source_integrity._content(blocks[i])
                           for i in indices) or len(set(indices))!=len(indices)):
            errors.append(f'{iid} 第 {line} 行第 {column} 列原段须指向本条目覆盖的实质内容块。')
    if expected:
        errors.append('缺少原段映射 paragraphBindings：'+str(sorted(expected)[:5]))
    return errors


def _passage_inputs(pipeline, chapter, unit, paragraphs):
    """Prepare exact-match suggestions in the same order as the frozen source."""
    api = pipeline.source_integrity.coverage29
    book = {'chapters':[dict(title=chapter['title'],sections=unit['sections'])], 'questions':unit['questions']}
    verifier = api.Verifier(book)
    content = {s['id']:s['blocks'] for s in unit['sections']}
    content.update({q['id']:q['prompt']+q['answer']['blocks'] for q in unit['questions']})
    bindings = {_paragraph_key(row):row for row in unit.get('paragraphBindings',[])}
    proposals, requests = [], []
    for p in paragraphs:
        binding = bindings[_paragraph_key(p)]
        target = binding['targetId']
        observed = dict(binding, sentences=p['sentences'])
        claims = api.propose(observed,content[target])
        for i,claim in enumerate(claims):
            if not claim['refs']:
                requests.append(dict(id=len(requests)+1, sourceItemId=p['sourceItemId'],
                     line=p['line'],column=p['column'],sentence=i+1,targetId=target,blocks=binding['blocks']))
        proposals.append((binding,observed,claims))
    return api,verifier,content,proposals,requests


def passage_requests(pipeline,chapter,unit,paragraphs):
    return _passage_inputs(pipeline,chapter,unit,paragraphs)[-1]


def review_passages(pipeline, chapter, unit, paragraphs, review):
    """Accept only the independent reader's exact quotes, never a model-generated stamp."""
    api, verifier, content, proposals, requests = _passage_inputs(pipeline, chapter, unit, paragraphs)
    records = review.get('passageReviews',[])
    if (not isinstance(records,list) or len(records)!=len(requests)
            or not all(isinstance(r,dict) and type(r.get('id')) is int and
                       set(r)<={'id','refs','review','differences','sharedReason'} for r in records)
            or {r['id'] for r in records}!=set(range(1,len(requests)+1))):
        return ['逐句核查缺项、重复或含未获准的证据字段。']
    by_id = {r['id']:r for r in records}
    metrics = dict(sentences=0,locatedSentences=0,reviewedParaphrases=0)
    index = 0
    errors = []
    for binding,observed,claims in proposals:
        target = binding['targetId']
        blocks = content[target]
        label = f"{binding['sourceItemId']} 第{binding['line']}行第{binding['column']}列"
        for observation,claim in zip(observed['sentences'],claims):
            if claim['refs']:
                continue
            index += 1
            rec = by_id[index]
            refs = rec.get('refs')
            if not isinstance(refs,list) or not refs:
                return [label+' 缺少成品逐句定位。']
            for ref in refs:
                if (not isinstance(ref,dict) or set(ref)-{'block','quote','start'} or
                        not isinstance(ref.get('quote'),str) or not ref['quote'].strip() or
                        ('start' in ref and type(ref['start']) is not int)):
                    return [label+' 成品逐句定位字段无效。']
                key = ref.get('block')
                if type(key) is int and key in binding['blocks']:
                    text = api.flatten(blocks[key])
                elif isinstance(key,str) and key in verifier.extra[target]:
                    text = verifier.extra[target][key]
                else:
                    return [label+' 逐句定位超出该段对应的教学内容。']
                try:
                    claim['refs'].append(api.anchor(key,text,ref['quote'],ref.get('start')))
                except ValueError:
                    return [label+' 逐句引用须准确唯一，重复时须提供准确起点。']
            claim.update({k:v for k,v in rec.items() if k not in ('id','refs')})
            claim['audited'] = api.reviewed_stamp(observation,claim)
        errors.extend(label+msg for msg in verifier.verify(dict(observed,passages=claims),blocks,metrics))
        binding['passages'] = claims
    return errors


def bind_reviewed(pipeline, scans, course, receipts, aliases):
    """Use only verified receipts, after the deterministic public-ID rewrite."""
    bindings = {_paragraph_key(row):row for receipt in receipts
                for row in receipt['content'].get('paragraphBindings',[])}
    content = {s['id']:s['blocks'] for c in course['chapters'] for s in c['sections']}
    for q in course['questions']:
        content[q['id']] = q['prompt'] + q['answer']['blocks']
        for part in q['parts']:
            row = course['partSolutions'][q['id']][part['id']]
            _require(row.get('reviewNote') and 'reviewedDigest' not in row, '逐问复核记录缺失或重复绑定。')
            row['reviewedDigest'] = pipeline.source_integrity.part_fingerprint(q,part,row)
    for scan in scans:
        for p in scan['paragraphs']:
            if 'sourceItemId' not in p:
                continue
            row = bindings.pop(_paragraph_key(p),None)
            _require(row is not None,'原段缺少独立复核记录。')
            p.update(targetId=aliases[row['targetId']],blocks=row['blocks'],passages=row['passages'])
            p['binding'] = pipeline.source_integrity.paragraph_fingerprint(p,content[p['targetId']])
    _require(not bindings,'存在未对应原段的复核记录。')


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


def check_figures(pipeline, unit, fragments):
    """Catch figure loss during unit repair, before the independent whole-book audit."""
    content = {s['id']:s['blocks'] for s in unit['sections']}
    content.update({q['id']:q.get('prompt',[])+q['answer']['blocks'] for q in unit['questions']})
    coverage = {r['sourceItemId']:r['targets'] for r in unit['coverage'] if r.get('status')=='covered'}
    eligible = {'图':{'diagram','image'},'表':{'table','image'},'图表':{'diagram','table','image'}}
    used, errors = set(), []
    for fragment in fragments:
        kind = fragment['kind']
        if kind not in eligible:
            continue
        sid = fragment['sourceId']
        targets = coverage.get(fragment['sourceItemId'],[])
        matches = [(sid,tid,i) for tid in targets
                   for i,b in enumerate(pipeline.source_integrity._walk(content.get(tid,[])))
                   if b.get('type') in eligible[kind] and pipeline.source_integrity._content(b)]
        fresh = next((key for key in matches if key not in used),None)
        if fresh is not None:
            used.add(fresh)
        elif not matches or not fragment.get('sharedReason'):
            missing = '图表数量不足' if matches else '缺少图形或表格内容'
            errors.append(f"{sid} 第{fragment['page']}页第{fragment['line']}行 {kind} {missing}，请逐项核对原图表。")
    return errors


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
        next_item = item.get('continuedBy')
        if next_item and set(targets.get(next_item,[])) & questions.keys() != linked:
            errors.append(item['label']+' 跨页条目必须归入同一完整父题。')
        if ([p['id'] for p in q['parts']]!=item['expectedParts'] or
                not any(r['sourceId']==item['sourceId'] for r in q['sourceRefs'])):
            errors.append(item['label']+' 小问或来源与原题不一致。')
    solutions = unit.get('partSolutions',{})
    # The complete 2.9 validator requires a signed review and stops counting
    # unreviewed answer blocks. Check provenance and coverage before review,
    # then apply 2.9 obligations and the full signed audit after review.
    pipeline.source_integrity._parts(solutions,questions,{s['id']:s for s in sources},
        dict(verifiedParts=0,profile='2.7'),lambda msg,*_:errors.append(msg),advanced=True)
    if errors:
        return errors
    for qid,q in questions.items():
        for pos,part in enumerate(q['parts'],1):
            row=solutions[qid][part['id']]
            prefix=qid+'/'+part['id']+' '
            if 'reviewNote' in row or 'reviewedDigest' in row:
                errors.append(prefix+'生成阶段不得自行填写逐问复核证据。')
                continue
            issues=pipeline.source_integrity._requirements(q,part,pos,row,q['answer']['blocks'],scoped=True)
            errors.extend(prefix+msg for msg in issues if msg!='题意、答案或证据变化，须重新逐问复核并记录依据')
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
    if not complete(review.get('pointReviews',{}),unit.get('pointLocations',{})):
        return ['独立核查缺少知识点原文位置或别名证据。']
    guides = unit.get('deepReading',{})
    texts = review.get('deepReviews',{})
    if not complete(texts,guides):
        return ['独立核查缺少分层讲解证据。']
    for qid,parts in proofs.items():
        for pid,note in parts.items():
            unit['partSolutions'][qid][pid]['reviewNote'] = note
    for sid,guide in guides.items():
        guide['review'] = dict(reviewer=reviewer,evidence=texts[sid])
    return []


def remap(course, aliases):
    for name in ('deepReading','partSolutions','gradeProofs'):
        if name in course:
            course[name] = {aliases[k]:v for k,v in course[name].items()}
    if 'pointLocations' in course:
        course['pointLocations'] = {aliases[pid]:dict(loc,sectionId=aliases[loc['sectionId']])
                                    for pid,loc in course['pointLocations'].items()}
    for entry in course.get('deepReading',{}).values():
        coach = entry.get('coach',{})
        if 'practiceId' in coach:
            coach['practiceId'] = aliases[coach['practiceId']]
        for edge in entry.get('links',[]):
            edge['sectionId'] = aliases[edge['sectionId']]
    for rule in course.get('disciplineChecks',[]):
        for key in ('target','expected','other','result'):
            if isinstance(rule.get(key),dict):
                rule[key]['targetId'] = aliases[rule[key]['targetId']]
