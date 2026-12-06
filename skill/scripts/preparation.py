"""Validate optional preparation paths. Counts do not prove teaching quality.

Python 3.9+ standard library; never changes course data or learner records.
"""
import argparse
import json
import math
from pathlib import Path
import re
import sys


def report_preparation(course):
    result = {'status': 'not-configured', 'errors': [], 'warnings': [],
              'counts': {}, 'schedule': [], 'budgetFeasible': None}
    if 'preparation' not in course:
        return result
    errors, warnings = result['errors'], result['warnings']
    p = course['preparation']
    if not isinstance(p, dict):
        result.update(status='invalid', errors=['preparation: expected an object'])
        return result
    def text(x):
        return isinstance(x, str) and bool(x.strip())
    def rows(value, label):
        if not isinstance(value, list):
            errors.append(label + ': expected an array'); return []
        if any(not isinstance(v, dict) for v in value):
            errors.append(label + ': expected objects')
        return [v for v in value if isinstance(v, dict)]
    def ids(value, label, allowed=None, required=True):
        if not isinstance(value, list) or any(not text(v) for v in value):
            errors.append(label + ': expected string IDs'); return []
        if required and not value: errors.append(label + ': must not be empty')
        if len(value) != len(set(value)): errors.append(label + ': duplicate IDs')
        if allowed is not None:
            for v in value:
                if v not in allowed: errors.append(label + ': unknown ID ' + v)
        return value
    def finite(value):
        try: return not isinstance(value, bool) and isinstance(value,(int,float)) and math.isfinite(value)
        except OverflowError: return False
    def total(values, label):
        try: value=sum(values)
        except OverflowError:
            errors.append(label + ': total exceeds finite numeric range'); return 0
        if not finite(value):
            errors.append(label + ': total exceeds finite numeric range'); return 0
        return value
    def minutes(value, label, positive=False):
        if not finite(value) or value < 0 or positive and value == 0:
            errors.append(label + ': expected finite ' + ('positive' if positive else 'nonnegative') + ' minutes'); return 0
        return value
    if type(p.get('version')) is not int or p['version'] != 1: errors.append('preparation.version: expected 1')
    if p.get('mode') not in ('exam-prep', 'targeted-review'): errors.append('preparation.mode: invalid mode')
    if not text(p.get('learner')): errors.append('preparation.learner: describe learner and goal')
    if p.get('coverageGoal') not in ('all-provided','selected'): errors.append('preparation.coverageGoal: invalid goal')
    qmap = {q.get('id'): q for q in course.get('questions',[]) if isinstance(q,dict)}
    smap = {s.get('id'): s for c in course.get('chapters',[]) for s in c.get('sections',[]) if isinstance(s,dict)}
    source_ids = {s.get('id') for s in course.get('sources',[]) if isinstance(s,dict)}
    targets = ids(p.get('targetQuestionIds'), 'preparation.targetQuestionIds', qmap)
    target_set = set(targets)
    banks = ids(p.get('bankSourceIds', []), 'preparation.bankSourceIds', source_ids, p.get('coverageGoal')=='all-provided')
    if p.get('coverageGoal')=='all-provided':
        expected = {q['id'] for q in qmap.values() if any(r.get('sourceId') in banks for r in q.get('sourceRefs',[]) if isinstance(r,dict))}
        if expected != target_set:
            errors.append('preparation all-provided coverage differs from bank sources: missing=' + ','.join(sorted(expected-target_set)) + '; extra=' + ','.join(sorted(target_set-expected)))
    units = rows(p.get('units'), 'preparation.units')
    if not units: errors.append('preparation.units: at least one learning unit required')
    unit_ids = []
    owner, costs, dependencies = {}, {}, {}
    for n,u in enumerate(units):
        label = 'preparation.units[' + str(n) + ']'
        uid = u.get('id')
        if not isinstance(uid,str) or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.:-]{0,180}',uid):
            errors.append(label + '.id: invalid ID'); uid='invalid-' + str(n)
        if uid in unit_ids: errors.append(label + '.id: duplicate ID')
        for k in ('title','goal'):
            if not text(u.get(k)): errors.append(label + '.' + k + ': nonempty text required')
        deps = ids(u.get('prerequisiteIds'), label+'.prerequisiteIds', required=False)
        if any(d not in unit_ids for d in deps): errors.append(label + ': prerequisites must precede this unit')
        unit_ids.append(uid)
        dependencies[uid]=deps
        sections = ids(u.get('sectionIds'), label+'.sectionIds', smap)
        members = ids(u.get('questionIds'), label+'.questionIds', target_set)
        reps = ids(u.get('representativeQuestionIds'), label+'.representativeQuestionIds', set(members))
        for qid in members:
            if qid in owner: errors.append(qid + ': assigned to multiple units')
            owner[qid] = uid
            if qid in qmap and not set(qmap[qid].get('knowledgeIds',[])) & set(sections):
                errors.append(qid + ': missing direct knowledge link to its preparation unit')
        m=u.get('minutes')
        if not isinstance(m,dict): errors.append(label+'.minutes: expected an object'); m={}
        if set(m) - {'learn','scan','practice','review'}: errors.append(label+'.minutes: unknown time fields')
        cost=total((minutes(m.get(k),label+'.minutes.'+k) for k in ('learn','scan','practice','review')),label+'.minutes')
        if not cost: errors.append(label+'.minutes: total must be positive')
        costs[uid]=cost
    for qid in sorted(target_set-set(owner)): errors.append(qid + ': target question has no unit')
    schedule = rows(p.get('schedule',[]), 'preparation.schedule')
    scheduled, schedule_ids = [], set()
    for n,s in enumerate(schedule):
        label='preparation.schedule['+str(n)+']'
        sid=s.get('id')
        if not text(sid): errors.append(label+'.id: required')
        elif sid in schedule_ids: errors.append(label+'.id: duplicate ID')
        else: schedule_ids.add(sid)
        if not text(s.get('title')): errors.append(label+'.title: required')
        members=ids(s.get('unitIds'), label+'.unitIds', set(unit_ids))
        scheduled.extend(members)
        available=minutes(s.get('availableMinutes'),label+'.availableMinutes',positive=True)
        extra=minutes(s.get('extraMinutes',0),label+'.extraMinutes')
        estimate=total([costs.get(u,0) for u in members]+[extra],label+'.estimatedMinutes')
        over=max(0,estimate-available)
        result['schedule'].append({'id':sid,'estimatedMinutes':estimate,'availableMinutes':available,'overrunMinutes':over})
        if over: warnings.append('budget-overrun: '+str(sid)+' exceeds available time by '+str(over)+' minutes; retain all target questions and revise the plan')
    if schedule:
        if len(scheduled)!=len(set(scheduled)) or set(scheduled)!=set(unit_ids):
            errors.append('preparation.schedule: schedule each unit exactly once')
        order={u:i for i,u in enumerate(scheduled)}
        for uid,deps in dependencies.items():
            if any(order.get(d,float('inf')) >= order.get(uid,-1) for d in deps):
                errors.append('preparation.schedule: prerequisite order conflicts with unit order')
        result['budgetFeasible']=not errors and all(s['overrunMinutes']==0 for s in result['schedule'])
    result['counts']={'targetQuestions':len(target_set),'units':len(units),'sessions':len(schedule)}
    result['status']='invalid' if errors else 'ready'
    return result


def validate_preparation(course):
    return report_preparation(course)['errors']


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('course',type=Path)
    parser.add_argument('--out',type=Path)
    args=parser.parse_args()
    try:
        if args.out and (args.out.resolve()==args.course.resolve() or args.out.exists() and args.out.samefile(args.course)):
            raise ValueError('output cannot overwrite the source course')
        course=json.loads(args.course.read_text(encoding='utf-8'))
        if not isinstance(course,dict): raise ValueError('course must be an object')
        result=report_preparation(course)
        content=json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False)+'\n'
        if args.out:
            args.out.parent.mkdir(parents=True,exist_ok=True); args.out.write_text(content,encoding='utf-8')
        else: print(content,end='')
        return 1 if result['errors'] else 2 if result['warnings'] else 0
    except (OSError,ValueError,TypeError) as exc:
        print('preparation: '+str(exc),file=sys.stderr);return 1
if __name__=='__main__':sys.exit(main())
