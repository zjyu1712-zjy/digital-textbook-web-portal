"""Validate optional, source-bound explanations without changing exercise versions."""
import hashlib
import json
import re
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
    result = {}
    for sid, entry in guides.items():
        guide = {k:v for k,v in _obj(entry).items() if k!='review'}
        related = [_obj(row).get('sectionId') for row in _rows(guide.get('links'))]
        selected = [sections[key] for key in [sid,*related] if _text(key) and key in sections]
        used = {_obj(r).get('sourceId') for s in selected for r in _rows(s.get('sourceRefs'))
                if _text(_obj(r).get('sourceId'))}
        inputs = {'guide':guide, 'sections':selected, 'sources':[sources.get(k) for k in sorted(used)]}
        result[sid] = hashlib.sha256(json.dumps(inputs, ensure_ascii=False, sort_keys=True,
                separators=(',',':')).encode('utf-8')).hexdigest()
    return result


def validate(course):
    if 'deepReading' not in course:
        return []
    guides = _obj(course.get('deepReading'))
    if not guides:
        return ['deepReading: nonempty section map required']
    sections = _sections(course)
    digests = fingerprints(course)
    errors = []
    dependencies = TopologicalSorter()
    for sid, raw in guides.items():
        path = 'deepReading.'+str(sid)
        s, g = sections.get(sid), _obj(raw)
        if not s:
            errors.append(path+': unknown section')
            continue
        if set(g)-{'origin','title','sourceRefs','layers','links','explore','review'} or (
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
        for layer in _rows(_obj(g).get('layers')):
            if _text(_obj(layer).get('tex')):
                yield layer['tex']
