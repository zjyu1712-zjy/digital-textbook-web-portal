"""Validate optional, source-bound explanations without changing exercise versions."""
import hashlib
import json
import re
from unicodedata import normalize
from decimal import Decimal,InvalidOperation
from graphlib import TopologicalSorter, CycleError


LAYERS = ('intuition', 'motivation', 'definition', 'condition', 'reason', 'apply', 'contrast', 'check')
LINKS = ('requires', 'application', 'contrast', 'cause', 'related')
LINKED_WIDGETS = ('basis', 'ledger', 'evidence', 'multiplier', 'sample', 'ratio', 'weighted', 'market')


def _rows(v):
    return v if isinstance(v, list) else []


def _obj(v):
    return v if isinstance(v, dict) else {}


def _text(v):
    return isinstance(v, str) and bool(v.strip())


def _sections(course):
    return {s['id']:s for c in course.get('chapters',[]) for s in c.get('sections',[])}


def fingerprints(course):
    """Bind instructions and connections to current source-backed sections, never user records."""
    guides = _obj(course.get('deepReading'))
    if not guides:
        return {}
    sections = _sections(course)
    sources = {s['id']:s for s in course.get('sources',[])}
    questions = {q['id']: q for q in _rows(course.get('questions')) if _text(_obj(q).get('id'))}
    result = {}
    for sid, entry in guides.items():
        guide = {k:v for k,v in _obj(entry).items() if k!='review'}
        related = [_obj(row).get('sectionId') for row in _rows(guide.get('links'))]
        selected = [sections[key] for key in [sid,*related] if _text(key) and key in sections]
        used = {_obj(r).get('sourceId') for s in selected for r in _rows(s.get('sourceRefs'))
                if _text(_obj(r).get('sourceId'))}
        inputs = {'guide':guide, 'sections':selected, 'sources':[sources.get(k) for k in sorted(used)]}
        practice = _obj(guide.get('coach')).get('practiceId')
        if _text(practice):
            inputs['practice'] = questions.get(practice)
        follow=_obj(guide.get('changeCase')).get('practiceId')
        if _text(follow):
            inputs['changePractice']=questions.get(follow)
        if 'whySteps' in guide:
            ids={_obj(_obj(t).get('match')).get('questionId') for t in _rows(guide['whySteps'])
                 if _text(_obj(_obj(t).get('match')).get('questionId'))}
            inputs['whyQuestions']=[questions.get(key) for key in sorted(ids)]
        result[sid] = hashlib.sha256(json.dumps(inputs, ensure_ascii=False, sort_keys=True,
                separators=(',',':')).encode('utf-8')).hexdigest()
    return result


def _demo_value(section, guide, value):
    """Display units for coordinates, deltas for shifts, zero-based case indices."""
    if type(value) is not int:
        return False
    explore = _obj(guide.get('explore')).get('kind')
    if explore == 'missingMean':
        return value in (0, 1)
    if explore != 'linked':
        return False
    teaching = _obj(section.get('teaching'))
    widget = _obj(teaching.get('experiment') or teaching.get('lab'))
    kind = widget.get('kind')
    if kind == 'ledger':
        return 0 <= value < len(_rows(widget.get('cases')))
    if kind == 'evidence':
        return 0 <= value < len(_rows(widget.get('fragments')))
    if kind == 'multiplier':
        base = widget.get('investment')
        return type(base) is int and -100 <= value <= 100 and base + value >= 0
    if kind == 'sample':
        lo, hi = widget.get('min'), widget.get('max')
        return type(lo) is int and type(hi) is int and lo <= value <= hi
    for name, (lo, hi) in {'basis':(-6, 6), 'ratio':(0, 100), 'weighted':(1, 10),
                           'market':(-20, 20)}.items():
        if kind == name:
            return lo <= value <= hi
    return False


def _why_match(sid,m,questions):
    # Restrict recommendations to a reviewed, known-wrong input for an objective field.
    if set(m)!={'questionId','fieldId','value'} or not all(map(_text,m.values())):
        return False
    q=questions.get(m['questionId'],{})
    if sid not in _rows(q.get('knowledgeIds')):
        return False
    field=m['fieldId']
    g=_obj(q.get('grading'))
    if g.get('kind')=='mixed':
        parts=[_obj(p).get('id') for p in _rows(q.get('parts')) if any(
            _obj(f).get('id')==field for f in _rows(_obj(p).get('fields')))]
        specs=[x for x in _rows(g.get('parts')) if _obj(x).get('partId') in parts]
        if len(parts)!=1 or len(specs)!=1:
            return False
        g=_obj(specs[0])
    rules=[x for x in _rows(g.get('rules')) if _obj(x).get('fieldId')==field]
    if len(rules)!=1:
        return False
    rule=rules[0]
    if g.get('kind')=='choice':
        return rule.get('expected')!=m['value'] and any(
            _obj(opt).get('value')==m['value'] for part in _rows(q.get('parts'))
            for f in _rows(_obj(part).get('fields')) if _obj(f).get('id')==field and f.get('kind')=='choice'
            for opt in _rows(f.get('options')))
    if g.get('kind')!='numeric' or not re.fullmatch(r'[+-]?[0-9]{1,14}(?:[.][0-9]{1,12})?',m['value']):
        return False
    try:
        return abs(Decimal(m['value'])-Decimal(str(rule['expected'])))>Decimal(str(rule.get('tolerance',0)))
    except (KeyError,InvalidOperation):
        return False


def _sibling_disclosure(q, part, step):
    """Reject direct assignments to sibling results. Paraphrases still need review."""
    spec = _obj(q.get('grading'))
    if spec.get('kind') == 'mixed':
        spec = next((_obj(r) for r in _rows(spec.get('parts'))
                     if _obj(r).get('partId') == part.get('id')), {})
    if spec.get('kind') != 'numeric':
        return False
    fields = _rows(part.get('fields'))
    if len(fields) < 2:
        return False
    def compact(text):
        return re.sub(r'\s+', '', normalize('NFKC', str(text)).replace('−', '-'))
    texts = [step.get('question', ''), *step['feedback'].values()]
    labels = [re.sub(r'\([^()]*\)$', '', compact(_obj(f).get('label', ''))) for f in fields]
    for f, label in zip(fields, labels):
        key = _obj(f).get('id')
        if not label or labels.count(label) > 1 or key == step['match'].get('fieldId'):
            continue
        expected = next((_obj(r).get('expected') for r in _rows(spec.get('rules'))
                         if _obj(r).get('fieldId') == key), None)
        if type(expected) not in (int, float):
            continue
        assignment = re.compile(re.escape(label) + r'(?:\([^()]*\))?(?:应为|等于|为|是|=)([+-]?\d+(?:\.\d+)?)(?![.\d+*/÷×-])')
        for text in texts:
            for value in assignment.findall(compact(text)):
                if Decimal(value) == Decimal(str(expected)):
                    return True
    return False


def _feedback(course, guide, step, questions):
    """Only a known-wrong objective input can open advice for its own part."""
    m = _obj(step.get('match'))
    feedback = _obj(step.get('feedback'))
    required = {'partId','reason','check'}
    if not required <= set(feedback) <= required | {'exampleTitle','selfCheck'}:
        return False
    if not all(_text(t) for t in feedback.values()):
        return False
    if ('exampleTitle' in feedback and
            _obj(guide.get('explore')).get('kind') not in ('linked','missingMean')):
        return False
    if (feedback['reason'].strip() == feedback['check'].strip() or
            any(len(re.sub(r'[\W_]', '', feedback[k])) < 5 for k in ('reason','check'))):
        return False
    if 'selfCheck' in feedback:
        cue = feedback['selfCheck'].strip()
        if len(re.sub(r'[\W_]', '', cue)) < 5 or cue in (feedback['reason'].strip(), feedback['check'].strip()):
            return False
    qid = m.get('questionId')
    if not _text(qid):
        return False
    q = questions.get(qid, {})
    parts = [p for p in _rows(q.get('parts')) if any(
        _obj(f).get('id') == m.get('fieldId') for f in _rows(_obj(p).get('fields')))]
    pid = feedback['partId']
    if len(parts) != 1 or parts[0].get('id') != pid:
        return False
    if (_obj(course.get('sourceIntegrity')).get('profile') == '3.7' and
            _sibling_disclosure(q, parts[0], step)):
        return False
    answer = _obj(q.get('answer'))
    sol = _obj(_obj(_obj(course.get('partSolutions')).get(qid)).get(pid))
    ref = _obj(sol.get('conclusion'))
    i = ref.get('block')
    blocks = _rows(answer.get('blocks'))
    if (answer.get('status') != 'ready' or sol.get('status') != 'ready'
            or type(i) is not int or i not in _rows(sol.get('blocks')) or not 0 <= i < len(blocks)):
        return False
    block = _obj(blocks[i])
    if 'quote' not in ref:
        return block.get('type') == 'math' and _text(block.get('tex'))
    text = block.get('text') or ''.join(str(_obj(v).get('tex') or _obj(v).get('text') or '')
                                        for v in _rows(block.get('runs')))
    return _text(ref['quote']) and _text(text) and ref['quote'] in text


def validate(course):
    if 'deepReading' not in course:
        return []
    guides = _obj(course.get('deepReading'))
    if not guides:
        return ['deepReading: nonempty section map required']
    sections = _sections(course)
    digests = fingerprints(course)
    errors = []
    questions = {q['id']: q for q in _rows(course.get('questions')) if _text(_obj(q).get('id'))}
    dependencies = TopologicalSorter()
    precise = _obj(course.get('sourceIntegrity')).get('profile') in ('3.6','3.7')
    triggers, field_checks = set(), {}
    for sid, raw in guides.items():
        path = 'deepReading.'+str(sid)
        s, g = sections.get(sid), _obj(raw)
        if not s:
            errors.append(path+': unknown section')
            continue
        if set(g)-{'origin','title','sourceRefs','layers','links','explore','review','coach','bridge','whySteps','changeCase','support'} or (
                g.get('origin') not in ('adapted','ai') or not _text(g.get('title'))):
            errors.append(path+': invalid fields or origin')
        refs = _rows(g.get('sourceRefs'))
        if not refs or any(not _text(_obj(r).get('sourceId')) or not _text(_obj(r).get('locator'))
                           or r not in _rows(s.get('sourceRefs')) for r in refs):
            errors.append(path+': sourceRefs must refer to this lesson')
        seen = set()
        if not _rows(g.get('layers')):
            errors.append(path+': provide a teaching layer')
        for layer in _rows(g.get('layers')):
            row = _obj(layer)
            if not (set(row)<={'kind','text','tex'} and row.get('kind') in LAYERS
                    and row['kind'] not in seen and _text(row.get('text'))
                    and ('tex' not in row or _text(row['tex']))):
                errors.append(path+': invalid or duplicate layer')
            else:
                seen.add(row['kind'])
        if 'bridge' in g:
            bridge=_obj(g['bridge'])
            wanted={'question','intuition','reason','contrast','check'}
            if (set(bridge)!=wanted or any(not _text(t) or len(re.sub(r'[\W_]','',t))<5 for t in bridge.values())
                    or len({t.strip() for t in bridge.values()})!=len(wanted)
                    or any(t.strip() in {_obj(layer).get('text','') for layer in _rows(g.get('layers')) if _text(_obj(layer).get('text'))}
                           for t in bridge.values())):
                errors.append(path+': bridge needs a distinct question, intuition, reasoning, contrast and check')
        if 'support' in g:
            support=_obj(g['support'])
            texts={'concept','example','pitfall','task','solution'}
            step=support.get('step')
            if (set(support)!=texts|{'step'} or type(step)!=int or
                not 0<=step<len(_rows(g.get('whySteps'))) or
                any(not _text(support[k]) or len(support[k].strip())<6 or
                    re.match(r'^(待补|略|同上|暂无|参见上文)',support[k].strip()) for k in texts) or
                len({support[k].strip() for k in texts})!=len(texts)):
                errors.append(path+': support requires a valid step, concept, example, pitfall, task and distinct solution')
        if 'changeCase' in g:
            case=_obj(g['changeCase'])
            required={'prompt','fixed','change','reason','boundary'}
            prior={_obj(layer).get('text','').strip() for layer in _rows(g.get('layers'))
                   if _text(_obj(layer).get('text'))}
            prior.update(x.strip() for x in _obj(g.get('bridge')).values() if _text(x))
            if (not required<=set(case) or set(case)-required-{'practiceId'}
                    or any(not _text(case[k]) or len(re.sub(r'[\W_]','',case[k]))<6 or
                           case[k].strip() in prior or re.fullmatch(r'(待补|略|见上文|参考答案|同上|暂无).*',case[k].strip())
                           for k in required)
                    or len({case[k].strip() for k in required})!=len(required)):
                errors.append(path+': changeCase needs a distinct prediction, fixed conditions, change, reason and boundary')
            if 'practiceId' in case and (not _text(case['practiceId']) or
                    sid not in _rows(questions.get(case['practiceId'],{}).get('knowledgeIds'))):
                errors.append(path+': changeCase unrelated practice')
        if 'whySteps' in g:
            rows=_rows(g['whySteps'])
            if not rows or len({_obj(row).get('question','').strip() for row in rows
                                if _text(_obj(row).get('question'))})!=len(rows):
                errors.append(path+': whySteps need distinct questions')
            for raw_step in rows:
                step=_obj(raw_step)
                required={'question','reason','check'}
                if (not required<=set(step) or set(step)-required-{'match','tex','feedback'}
                    or not all(_text(step[k]) for k in set(step)-{'match','feedback'})
                    or ('feedback' in step and not _feedback(course,g,step,questions))
                    or len({step[k].strip() for k in required})!=3
                    or ('match' in step and not _why_match(sid,_obj(step['match']),questions))):
                    errors.append(path+': invalid whySteps explanation or answer link')
                elif precise and 'match' in step:
                    m = step['match']
                    key = (m['questionId'],m['fieldId'])
                    field = next(f for part in questions[key[0]]['parts'] for f in part['fields'] if f['id']==key[1])
                    token = Decimal(m['value']) if field['kind']=='number' else m['value']
                    if (key,token) in triggers:
                        errors.append(path+': whySteps duplicate trigger for this field')
                    triggers.add((key,token))
                    hint = step.get('feedback',{}).get('selfCheck')
                    if hint and field_checks.setdefault(key,hint)!=hint:
                        errors.append(path+': whySteps conflicting selfCheck for this field')
        if 'links' in g and not _rows(g['links']):
            errors.append(path+': expected a nonempty links array')
        seen = set()
        for edge in _rows(g.get('links')):
            e = _obj(edge)
            other = e.get('sectionId')
            if (set(e)!={'kind','sectionId','why'} or e['kind'] not in LINKS
                 or not _text(other) or not _text(e['why']) or other==sid
                 or other not in sections or other in seen):
                errors.append(path+': unknown, duplicate or invalid link')
                continue
            seen.add(other)
            if e['kind']=='requires':
                dependencies.add(sid,other)
        if 'explore' in g:
            demo = _obj(g['explore'])
            t = _obj(s.get('teaching'))
            widget = _obj(t.get('experiment') or t.get('lab'))
            if demo=={'kind':'linked'}:
                if widget.get('kind') not in LINKED_WIDGETS:
                    errors.append(path+': missing linked experiment or lab')
            elif demo.get('kind')=='missingMean':
                xs = _rows(demo.get('values'))
                if (set(demo)!={'kind','values','unit'} or widget or not 1<=len(xs)<=12
                     or any(type(x) is not int or not 0<=x<=999999 for x in xs)
                     or not _text(demo.get('unit')) or not re.fullmatch(r'[A-Za-z一-鿿]{1,6}',demo['unit'])):
                    errors.append(path+': invalid missingMean inputs or competing widget')
            else:
                errors.append(path+': unknown exploration')
        if 'coach' in g:
            c = _obj(g.get('coach'))
            if (set(c)-{'prompt','choices','steps','boundary','practiceId','demoValue'}
                or not _text(c.get('prompt')) or not _text(c.get('boundary'))):
                errors.append(path+': coach needs a concrete question and boundary')
            if 'demoValue' in c and not _demo_value(s, g, c['demoValue']):
                errors.append(path+': coach.demoValue requires a reachable value in this exploration')
            choices = _rows(c.get('choices'))
            if (not 2 <= len(choices) <= 4 or sum(_obj(x).get('fits') is True for x in choices)!=1
                or any(set(_obj(x))!={'label','why','fits'} or type(x.get('fits'))!=bool or
                       not _text(x.get('label')) or not _text(x.get('why')) for x in choices)
                or any(len({x[field].strip() for x in choices})!=len(choices) for field in ('label','why'))):
                errors.append(path+': coach needs distinct options, reasons and exactly one valid case')
            steps = _rows(c.get('steps'))
            if (not 2<=len(steps)<=6 or not all(map(_text,steps))
                or len({x.strip() for x in steps})!=len(steps)):
                errors.append(path+': coach needs distinct reasoning steps')
            if 'practiceId' in c:
                qid = c['practiceId']
                if not _text(qid) or sid not in _rows(questions.get(qid,{}).get('knowledgeIds')):
                    errors.append(path+': coach cannot link to an unrelated question')
        review = _obj(g.get('review'))
        if (set(review)!={'reviewer','evidence','fingerprint'} or not _text(review.get('reviewer'))
            or not _text(review.get('evidence')) or review.get('fingerprint')!=digests[sid]):
            errors.append(path+': missing or stale review')
    try:
        dependencies.prepare()
    except CycleError:
        errors.append('deepReading: prerequisite cycle')
    return errors


def formulas(course):
    for g in _obj(course.get('deepReading')).values():
        for layer in _rows(_obj(g).get('layers'))+_rows(_obj(g).get('whySteps')):
            if _text(_obj(layer).get('tex')):
                yield layer['tex']


def validate_transfer(course):
    """Classify only existing authored variants. Never award a transfer grade."""
    kinds={'number':'numbers','reverse':'method','condition':'conditions',
           'combined':'combined','context':'conditions'}
    supplied=course.get('transferKinds',{})
    if not isinstance(supplied,dict):
        return ['transferKinds: expected question map']
    questions=_obj(_obj(course.get('active')).get('questions'))
    errors=[]
    for qid,labels in supplied.items():
        variants={v['id']:v for v in _rows(_obj(questions.get(qid)).get('variants'))
                  if isinstance(v,dict) and _text(v.get('id')) and not v.get('questionId')}
        if not isinstance(labels,dict) or not labels:
            errors.append('transferKinds: invalid variant map '+qid)
            continue
        for vid,label in labels.items():
            v=variants.get(vid,{})
            if not _text(label) or not _text(v.get('kind')) or label!=kinds.get(v.get('kind')):
                errors.append('transferKinds: unknown or misclassified training '+qid+'/'+vid)
    return errors
