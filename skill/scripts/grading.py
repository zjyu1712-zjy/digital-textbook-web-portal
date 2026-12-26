"""Validate declared automatic rules; never infer grading for subjective answers."""
import math
import re


def _finite(value):
    try:
        return (type(value) in (int, float) and math.isfinite(value)
                and not (value == math.trunc(value) and abs(value) > 9007199254740991))
    except OverflowError:
        return False


def _fraction(value):
    if not isinstance(value, str) or len(value) > 450:
        return False
    value=value.translate(str.maketrans("０１２３４５６７８９＋－／−","0123456789+-/-"))
    match=re.fullmatch(r"([+-]?[0-9]{1,200}) */ *([+-]?[0-9]{1,200})",value.strip())
    return bool(match and int(match[2]))


def validate_grading(question, part_solutions=None):
    """Require complete, typed rules so malformed data cannot produce a pass."""
    if not isinstance(question, dict):
        return ['grading: question must be an object']
    label = str(question.get('id', 'question')) + ': grading '
    grading = question.get('grading', {'kind': 'self'})
    if not isinstance(grading, dict):
        return [label + 'must be an object']
    kind = grading.get('kind')
    if kind == 'self':
        return []
    if kind not in ('numeric', 'choice', 'mixed'):
        return [label + 'unsupported kind; use self assessment']
    errors = []
    if not isinstance(question.get('answer'), dict) or question['answer'].get('status') != 'ready':
        errors.append(label + 'requires a ready reference answer')
    if not isinstance(grading.get('rationale'), str) or not grading['rationale'].strip():
        errors.append(label + 'requires a rationale')
    fields = {}
    parts = question.get('parts')
    if not isinstance(parts, list):
        return errors + [label + 'requires fields']
    for part in parts:
        if not isinstance(part, dict) or not isinstance(part.get('fields'), list):
            errors.append(label + 'invalid fields')
            continue
        for field in part['fields']:
            if not isinstance(field, dict) or not isinstance(field.get('id'), str) or not field['id']:
                errors.append(label + 'invalid field ID')
                continue
            if field['id'] in fields:
                errors.append(label + 'duplicate field ID ' + field['id'])
            fields[field['id']] = field
    if kind == 'mixed':
        specs = grading.get('parts')
        if ('rules' in grading or not isinstance(specs, list) or not specs
                or len(specs) != len(parts)):
            return errors + [label + 'one declaration required per part']
        by_id = {}
        for spec in specs:
            if (not isinstance(spec, dict) or not isinstance(spec.get('partId'), str)
                    or not spec['partId'] or spec['partId'] in by_id
                    or spec.get('kind') not in ('numeric','choice','self')
                    or spec.get('provenance') not in ('original','teacher','ai','unconfirmed')
                    or spec['kind']=='self' and 'rules' in spec):
                return errors + [label + 'invalid mixed declaration']
            by_id[spec['partId']] = spec
        qid = question.get('id')
        solutions = part_solutions.get(qid) if isinstance(part_solutions,dict) and isinstance(qid,str) else None
        for part in parts:
            key = part.get('id') if isinstance(part, dict) else None
            spec = by_id.pop(key,None) if isinstance(key,str) else None
            if not spec:
                errors.append(label + 'unknown or duplicate part')
                continue
            if part_solutions is not None:
                src = solutions.get(key) if isinstance(solutions,dict) else None
                if (not isinstance(src,dict) or src.get('status')!='ready'
                        or src.get('provenance') != spec['provenance']):
                    errors.append(label + 'missing or inconsistent part provenance ' + key)
            local = {**spec,'rationale':grading['rationale'] if 'rationale' in grading else None}
            errors.extend(validate_grading({**question,'parts':[part],'grading':local}))
        return list(dict.fromkeys(errors))
    rules = grading.get('rules')
    if not isinstance(rules, list) or not rules:
        return errors + [label + 'requires nonempty rules']
    seen = set()
    for rule in rules:
        if not isinstance(rule, dict) or not isinstance(rule.get('fieldId'), str):
            errors.append(label + 'invalid rule')
            continue
        field_id = rule['fieldId']
        if field_id in seen:
            errors.append(label + 'duplicate rule for ' + field_id)
        seen.add(field_id)
        field = fields.get(field_id)
        if field is None:
            errors.append(label + 'unknown field ' + field_id)
            continue
        units=rule.get('units')
        if ('units' in rule or 'allowPercent' in rule) and (
                kind!='numeric' or type(rule.get('allowPercent',False)) is not bool or
                'units' in rule and (not isinstance(units,dict) or not units or
                any(not isinstance(k,str) or not re.fullmatch(r'[A-Za-z\u4e00-\u9fffμ°²³]{1,12}',k)
                    or not _finite(v) or v<=0 for k,v in units.items()))):
            errors.append(label + 'invalid unit or percent rule for '+field_id)
        if kind == 'numeric':
            if field.get('kind') not in ('number', 'fill'):
                errors.append(label + 'numeric requires number/fill field ' + field_id)
            if type(rule.get('allowFraction',False)) is not bool:
                errors.append(label + 'allowFraction must be boolean')
            if not _finite(rule.get('expected')) and not (rule.get('allowFraction') is True and _fraction(rule.get('expected'))):
                errors.append(label + 'expected must be finite with integers inside the safe range for ' + field_id)
            if 'tolerance' in rule and (not _finite(rule['tolerance']) or rule['tolerance'] < 0):
                errors.append(label + 'tolerance must be finite, nonnegative and within the safe integer range for ' + field_id)
        else:
            if 'allowFraction' in rule:
                errors.append(label + 'allowFraction only applies to numbers')
            if field.get('kind') not in ('choice', 'multiple'):
                errors.append(label + 'choice requires choice/multiple field ' + field_id)
                continue
            options = field.get('options')
            if not isinstance(options, list) or not options:
                errors.append(label + 'choice options missing for ' + field_id)
                continue
            values = [o.get('value') if isinstance(o, dict) else str(i) if isinstance(o, str) else None
                      for i, o in enumerate(options)]
            if any(not isinstance(v, str) or not v for v in values) or len(set(v for v in values if isinstance(v, str))) != len(values):
                errors.append(label + 'choice option values must be unique strings for ' + field_id)
                continue
            expected = rule.get('expected')
            if field['kind'] == 'choice':
                if not isinstance(expected, str) or expected not in values:
                    errors.append(label + 'expected must name an option for ' + field_id)
            elif (not isinstance(expected, list) or not expected
                  or any(not isinstance(v, str) or v not in values for v in expected)
                  or len(set(v for v in expected if isinstance(v, str))) != len(expected)):
                errors.append(label + 'expected must contain unique options for ' + field_id)
    if not fields or set(fields) != seen:
        errors.append(label + 'must cover every answer field exactly once; use self for mixed subjective answers')
    return list(dict.fromkeys(errors))
