#!/usr/bin/env python3
"""Read-only selection of current reading states from a v1 learning backup.

The output is an evidence selection, NOT an importable learning backup. Exit 0
means the requested selection is complete; 2 means a report was written with
unresolved records; 1 means invalid input or an I/O failure. Only the standard
library is used. Neither the backup nor the course document is modified.
"""
import argparse
from collections import Counter, defaultdict
from datetime import datetime, timedelta
import hashlib
import json
import os
from pathlib import Path
import re
import sys
import tempfile


TABLES = ('drafts', 'attempts', 'attachments', 'progress', 'notes', 'events', 'versions', 'settings')
READING_TYPES = ('prep-reading', 'sprint-reading')
READING_VALUES = ('unseen', 'seen', 'understood', 'unclear')
TIMESTAMP = re.compile(r'^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$')


class SelectionError(ValueError):
    """Readable invalid-input error, without a traceback in the CLI."""


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(',', ':'), allow_nan=False)


def nonempty_string(value):
    return isinstance(value, str) and bool(value.strip())


def instant(value, field):
    """Compare real instants, retaining arbitrary fractional-second precision."""
    match = TIMESTAMP.fullmatch(value) if isinstance(value, str) else None
    if not match:
        raise SelectionError(f'{field}: expected an ISO timestamp with Z or a UTC offset')
    day, time, fraction, zone = match.groups()
    try:
        base = datetime.strptime(day + 'T' + time, '%Y-%m-%dT%H:%M:%S')
        offset = 0
        if zone != 'Z':
            hours, minutes = map(int, zone[1:].split(':'))
            if hours > 23 or minutes > 59:
                raise ValueError('invalid UTC offset')
            offset = (hours * 60 + minutes) * (1 if zone[0] == '+' else -1)
        elapsed = base - datetime(1970, 1, 1) - timedelta(minutes=offset)
        # For fractions of the same second, digit strings stripped of trailing
        # zeroes sort exactly; no float or microsecond truncation is involved.
        return elapsed.days * 86400 + elapsed.seconds, (fraction or '').rstrip('0')
    except ValueError as exc:
        raise SelectionError(f'{field}: invalid timestamp ({exc})') from exc


def load_json(path):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise SelectionError(f'{path.name}: duplicate JSON object key {key!r}')
            result[key] = value
        return result

    def invalid_constant(value):
        raise SelectionError(f'{path.name}: non-JSON numeric value {value}')

    raw = path.read_bytes()
    try:
        value = json.loads(raw.decode('utf-8-sig'), object_pairs_hook=pairs, parse_constant=invalid_constant)
    except (UnicodeError, json.JSONDecodeError) as exc:
        raise SelectionError(f'{path.name}: invalid UTF-8 JSON ({exc})') from exc
    return value, hashlib.sha256(raw).hexdigest()


def validate_sources(backup, course):
    if not isinstance(backup, dict) or backup.get('format') != 'digital-textbook-backup':
        raise SelectionError('backup.format: expected digital-textbook-backup')
    if type(backup.get('formatVersion')) is not int or backup['formatVersion'] != 1:
        raise SelectionError('backup.formatVersion: only version 1 is supported')
    metadata = backup.get('course')
    if not isinstance(metadata, dict) or not all(nonempty_string(metadata.get(k)) for k in ('id', 'version')):
        raise SelectionError('backup.course: nonempty id and version are required')
    if not isinstance(course, dict) or not all(nonempty_string(course.get(k)) for k in ('id', 'version')):
        raise SelectionError('course: nonempty id and version are required')
    if course['id'] != metadata['id']:
        raise SelectionError('course.id does not match backup.course.id')
    if not isinstance(backup.get('tables'), dict):
        raise SelectionError('backup.tables: expected an object of record arrays')
    for name, records in backup['tables'].items():
        if name not in TABLES or not isinstance(records, list):
            raise SelectionError(f'backup.tables.{name}: unsupported table or not an array')
    if not isinstance(course.get('questions'), list):
        raise SelectionError('course.questions: expected an array')
    questions = {}
    for index, question in enumerate(course['questions']):
        if not isinstance(question, dict) or not nonempty_string(question.get('id')):
            raise SelectionError(f'course.questions[{index}]: nonempty id is required')
        if question['id'] in questions:
            raise SelectionError(f'course.questions: duplicate question id {question["id"]!r}')
        questions[question['id']] = question
    return questions


def prepare_tables(backup):
    tables, conflicts, duplicates, foreign = {}, [], [], []
    course_id = backup['course']['id']
    for name in TABLES:
        by_id = defaultdict(dict)
        for index, record in enumerate(backup['tables'].get(name, [])):
            label = f'backup.tables.{name}[{index}]'
            if not isinstance(record, dict) or not nonempty_string(record.get('id')):
                raise SelectionError(f'{label}: expected a record with a nonempty id')
            if 'courseId' in record and record['courseId'] != course_id:
                if not nonempty_string(record['courseId']):
                    raise SelectionError(f'{label}.courseId: expected a nonempty string when present')
                foreign.append({'table': name, 'id': record['id'], 'courseId': record['courseId']})
                continue
            packed = canonical(record)
            if packed in by_id[record['id']]:
                duplicates.append({'table': name, 'id': record['id']})
            by_id[record['id']][packed] = record
        tables[name] = []
        for rid, variants in sorted(by_id.items()):
            records = [variants[key] for key in sorted(variants)]
            tables[name].extend(records)
            if len(records) > 1:
                conflicts.append({'table': name, 'id': rid, 'reason': 'same-id-different-content',
                                  'records': records})
    return tables, conflicts, duplicates, foreign


def latest_record(records, field, table, question_id, tie_handling, signature):
    times = [(instant(record.get(field), f'{table}[{record["id"]}].{field}'), record) for record in records]
    if not times:
        return None, []
    last_time = max(time for time, _ in times)
    tied = sorted((record for time, record in times if time == last_time), key=lambda r: (r['id'], canonical(r)))
    if len(tied) > 1:
        ambiguous = len({canonical(signature(record)) for record in tied}) > 1
        tie_handling.append({'table': table, 'questionId': question_id,
                             'recordIds': [record['id'] for record in tied],
                             'timestamps': [record[field] for record in tied],
                             'resolution': 'unresolved' if ambiguous else 'equivalent-state-lowest-id-representative'})
        if ambiguous:
            return None, tied
    return tied[0], []


def snapshot_problem(question, answer, qid, qversion, aversion):
    if not isinstance(question, dict) or question.get('id') != qid or question.get('version') != qversion:
        return 'question-snapshot-version-mismatch'
    if not isinstance(question.get('prompt'), list) or not question['prompt'] or not isinstance(question.get('parts'), list) or not question['parts']:
        return 'invalid-question-snapshot'
    for part in question['parts']:
        if not isinstance(part, dict) or not isinstance(part.get('fields'), list) or not part['fields']:
            return 'invalid-question-snapshot'
        if any(not isinstance(field, dict) or not nonempty_string(field.get('id')) or not nonempty_string(field.get('kind')) for field in part['fields']):
            return 'invalid-question-snapshot'
    if not isinstance(answer, dict) or answer.get('version') != aversion or not isinstance(answer.get('blocks'), list):
        return 'reference-answer-version-mismatch'
    embedded_answer = question.get('answer')
    if embedded_answer is not None and (not isinstance(embedded_answer, dict) or embedded_answer.get('version') != aversion):
        return 'embedded-answer-version-mismatch'
    return None


def select_records(backup, course, source_backup_sha256, source_course_sha256=None):
    """Return a versioned selection report; do not mutate the input objects."""
    questions = validate_sources(backup, course)
    tables, conflicts, duplicates, foreign = prepare_tables(backup)
    report = {
        'format': 'digital-textbook-learning-selection', 'version': 1,
        'sourceBackupSha256': source_backup_sha256,
        'sourceCourseSha256': source_course_sha256,
        'sourceCourse': backup['course'],
        'providedCourse': {'id': course['id'], 'version': course['version']},
        'selectionCriteria': {
            'status': 'unclear', 'stateScope': 'latest-per-question',
            'eventTypes': list(READING_TYPES), 'knownValues': list(READING_VALUES),
            'timeOrder': 'actual UTC instant; source array order is ignored',
            'tiePolicy': 'different latest states/versions are unresolved; equivalent states use the lowest id as a reported representative',
            'contentPolicy': 'latest matching-version attempt snapshot first; otherwise same course, question and answer versions only',
        },
        'usage': 'Read-only evidence selection. Not a complete backup and not importable with the learning backup importer.',
        'selectedQuestionIds': [], 'entries': [], 'unresolved': [], 'conflicts': conflicts,
        'tieHandling': [], 'exactDuplicateRecords': duplicates,
        'ignoredForeignRecords': foreign, 'unsupportedReadingValues': [],
    }
    grouped_events = defaultdict(list)
    ignored_types = Counter()
    for event in tables['events']:
        kind = event.get('type')
        if not nonempty_string(kind):
            raise SelectionError(f'events[{event["id"]}].type: expected a nonempty string')
        if kind not in READING_TYPES:
            ignored_types[kind] += 1
            continue
        if not nonempty_string(event.get('questionId')) or not nonempty_string(event.get('value')):
            raise SelectionError(f'events[{event["id"]}]: questionId and value must be nonempty strings')
        instant(event.get('at'), f'events[{event["id"]}].at')
        for key in ('questionVersion', 'answerVersion'):
            if event.get(key) is not None and not isinstance(event[key], str):
                raise SelectionError(f'events[{event["id"]}].{key}: expected a version string')
        grouped_events[event['questionId']].append(event)
        if event['value'] not in READING_VALUES:
            report['unsupportedReadingValues'].append({'eventId': event['id'], 'questionId': event['questionId'], 'value': event['value']})
    for name in ('attempts', 'drafts'):
        for record in tables[name]:
            if not nonempty_string(record.get('questionId')):
                raise SelectionError(f'{name}[{record["id"]}].questionId: expected a nonempty string')
            field = 'submittedAt' if name == 'attempts' else 'updatedAt'
            instant(record.get(field), f'{name}[{record["id"]}].{field}')

    blocked = defaultdict(list)
    for conflict in conflicts:
        involved = sorted({r.get('questionId') for r in conflict['records']
                           if nonempty_string(r.get('questionId')) and
                           (conflict['table'] in ('attempts', 'drafts') or
                            (conflict['table'] == 'events' and r.get('type') in READING_TYPES))})
        for qid in involved:
            blocked[qid].append({'table': conflict['table'], 'id': conflict['id']})
        if not involved:
            report['unresolved'].append({'questionId': None, 'reason': 'duplicate-record-id',
                                         'table': conflict['table'], 'recordId': conflict['id']})

    def unresolved(qid, reason, event=None, **details):
        item = {'id': qid, 'questionId': qid, 'reason': reason, 'sourceEvent': event}
        item.update(details)
        report['unresolved'].append(item)

    for qid, events in sorted(grouped_events.items()):
        current, ambiguous = latest_record(events, 'at', 'events', qid, report['tieHandling'],
                                           lambda e: [e['value'], e.get('questionVersion'), e.get('answerVersion')])
        if current is not None and current['value'] == 'unclear':
            report['selectedQuestionIds'].append(qid)
        if qid in blocked:
            unresolved(qid, 'duplicate-record-id', current, conflictingRecordIds=blocked[qid],
                       candidateSourceEvents=ambiguous or [current])
            continue
        if ambiguous:
            unresolved(qid, 'ambiguous-latest-event', candidateSourceEvents=ambiguous)
            continue
        if current['value'] not in READING_VALUES:
            unresolved(qid, 'unsupported-latest-reading-value', current)
            continue
        if current['value'] != 'unclear':
            continue
        qversion, aversion = current.get('questionVersion'), current.get('answerVersion')
        if not nonempty_string(qversion) or not nonempty_string(aversion):
            unresolved(qid, 'missing-event-version', current)
            continue
        unversioned_attempts = [a for a in tables['attempts'] if a['questionId'] == qid and
                               (not nonempty_string(a.get('questionVersion')) or
                                not nonempty_string(a.get('referenceAnswerVersion')))]
        if unversioned_attempts:
            unresolved(qid, 'missing-attempt-version', current, candidateAttempts=unversioned_attempts)
            continue
        unversioned_drafts = [d for d in tables['drafts'] if d['questionId'] == qid and
                             (not nonempty_string(d.get('questionVersion')) or
                              not nonempty_string(d.get('answerVersion')))]
        if unversioned_drafts:
            unresolved(qid, 'missing-draft-version', current, candidateDrafts=unversioned_drafts)
            continue
        attempts = [a for a in tables['attempts'] if a['questionId'] == qid and
                    a.get('questionVersion') == qversion and a.get('referenceAnswerVersion') == aversion]
        inconsistent_pairs = []
        for saved_attempt in attempts:
            for saved_draft in tables['drafts']:
                if saved_draft['id'] != saved_attempt['id']:
                    continue
                if (not saved_draft.get('submittedAt') or saved_draft['questionId'] != qid or
                        saved_draft.get('questionVersion') != qversion or saved_draft.get('answerVersion') != aversion or
                        canonical(saved_draft.get('answers')) != canonical(saved_attempt.get('userAnswer')) or
                        canonical(saved_draft.get('attachments')) != canonical(saved_attempt.get('attachments'))):
                    inconsistent_pairs.append({'table': 'drafts/attempts', 'id': saved_attempt['id'],
                                               'reason': 'inconsistent-draft-and-submission',
                                               'recordTables': ['drafts', 'attempts'],
                                               'records': [saved_draft, saved_attempt]})
        if inconsistent_pairs:
            report['conflicts'].extend(inconsistent_pairs)
            unresolved(qid, 'draft-attempt-conflict', current,
                       conflictingRecordIds=[pair['id'] for pair in inconsistent_pairs])
            continue
        attempt_ids = {a['id'] for a in attempts}
        orphan_submissions = [d for d in tables['drafts'] if d['questionId'] == qid and d.get('submittedAt') and
                              d.get('questionVersion') == qversion and d.get('answerVersion') == aversion and
                              d['id'] not in attempt_ids]
        if orphan_submissions:
            unresolved(qid, 'submitted-draft-without-matching-attempt', current, candidateDrafts=orphan_submissions)
            continue
        latest, ambiguous = latest_record(attempts, 'submittedAt', 'attempts', qid, report['tieHandling'],
                                          lambda a: {k: v for k, v in a.items() if k not in ('id', 'submittedAt')})
        if ambiguous:
            unresolved(qid, 'ambiguous-latest-attempt', current, candidateAttempts=ambiguous)
            continue
        draft = None
        if latest is not None:
            question, answer = latest.get('questionSnapshot'), latest.get('referenceAnswer')
            problem = snapshot_problem(question, answer, qid, qversion, aversion)
            if problem is None and not isinstance(latest.get('userAnswer'), dict):
                problem = 'missing-or-invalid-user-answer'
            if problem:
                unresolved(qid, problem, current, latestAttempt=latest)
                continue
            user_answer = latest['userAnswer']
            sources = {'questionSnapshot': 'tables.attempts.questionSnapshot',
                       'referenceAnswer': 'tables.attempts.referenceAnswer',
                       'userAnswer': 'tables.attempts.userAnswer', 'recordId': latest['id']}
        else:
            if course['version'] != backup['course']['version']:
                unresolved(qid, 'course-version-mismatch', current)
                continue
            question = questions.get(qid)
            if question is None:
                unresolved(qid, 'question-not-found-in-course', current)
                continue
            answer = question.get('answer')
            problem = snapshot_problem(question, answer, qid, qversion, aversion)
            if problem:
                unresolved(qid, problem, current)
                continue
            drafts = [d for d in tables['drafts'] if d['questionId'] == qid and not d.get('submittedAt') and
                      d.get('questionVersion') == qversion and d.get('answerVersion') == aversion]
            draft, ambiguous = latest_record(drafts, 'updatedAt', 'drafts', qid, report['tieHandling'],
                                             lambda d: {k: v for k, v in d.items() if k not in ('id', 'updatedAt')})
            if ambiguous:
                unresolved(qid, 'ambiguous-latest-draft', current, candidateDrafts=ambiguous)
                continue
            if draft is not None and not isinstance(draft.get('answers'), dict):
                unresolved(qid, 'missing-or-invalid-draft-answers', current, latestDraft=draft)
                continue
            user_answer = draft['answers'] if draft is not None else None
            sources = {'questionSnapshot': 'course.questions', 'referenceAnswer': 'course.questions.answer',
                       'userAnswer': 'tables.drafts.answers' if draft is not None else None,
                       'recordId': draft['id'] if draft is not None else None}
        report['entries'].append({
            'id': qid, 'questionId': qid, 'currentStatus': 'unclear', 'sourceEvent': current,
            'latestAttempt': latest, 'latestDraft': draft, 'questionSnapshot': question,
            'referenceAnswer': answer, 'userAnswer': user_answer, 'submitted': latest is not None,
            'provenance': {**sources, 'questionVersion': qversion, 'answerVersion': aversion,
                           'courseIdentity': 'record.courseId when present; otherwise backup.course.id',
                           'versionMatch': 'exact questionVersion and answerVersion from sourceEvent',
                           'submittedMeaning': 'a matching-version saved submission exists'},
        })
    # Conflicting attempts without a reading event are still disclosed as an
    # integrity issue, without guessing that the question is currently unclear.
    for qid in sorted(set(blocked) - set(grouped_events)):
        unresolved(qid, 'duplicate-record-id', conflictingRecordIds=blocked[qid])
    report['selectionSummary'] = {
        'complete': not report['unresolved'], 'stateScope': 'latest-per-question',
        'questionsWithReadingEvents': len(grouped_events),
        'selectedCount': len(report['selectedQuestionIds']), 'entryCount': len(report['entries']),
        'submittedCount': sum(entry['submitted'] for entry in report['entries']),
        'unsubmittedCount': sum(not entry['submitted'] for entry in report['entries']),
        'unresolvedCount': len(report['unresolved']),
        'unresolvedQuestionIds': sorted({item['questionId'] for item in report['unresolved'] if item['questionId'] is not None}),
        'ignoredEventTypes': dict(sorted(ignored_types.items())),
        'ignoredForeignRecords': len(foreign), 'conflictingRecordIds': len(conflicts),
        'exactDuplicateRecords': len(duplicates),
    }
    return report


def prevent_input_overwrite(output, inputs):
    for source in inputs:
        if output.resolve() == source.resolve() or (output.exists() and os.path.samefile(output, source)):
            raise SelectionError('--out must not overwrite either input (including symlinks and hardlinks)')


def write_report(output, report, inputs):
    prevent_input_overwrite(output, inputs)
    # Replace only after serialization and flushing succeed; a partial write
    # never truncates a previous result. Do not create arbitrary parent folders.
    payload = json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False) + '\n'
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=output.parent,
                                         prefix='.' + output.name + '.', suffix='.tmp', delete=False) as handle:
            temporary = Path(handle.name)
            handle.write(payload)
            handle.flush()
            os.fsync(handle.fileno())
        prevent_input_overwrite(output, inputs)
        os.replace(temporary, output)
    finally:
        if temporary is not None and temporary.exists():
            temporary.unlink()


class Parser(argparse.ArgumentParser):
    def error(self, message):
        raise SelectionError(message)


def main(argv=None):
    parser = Parser(description=__doc__)
    parser.add_argument('backup', type=Path)
    parser.add_argument('--course', required=True, type=Path, help='Course JSON for the backup course identity')
    parser.add_argument('--status', required=True, choices=['unclear'])
    parser.add_argument('--out', required=True, type=Path, help='Selection JSON; cannot be either input')
    try:
        args = parser.parse_args(argv)
        prevent_input_overwrite(args.out, [args.backup, args.course])
        backup, backup_hash = load_json(args.backup)
        course, course_hash = load_json(args.course)
        report = select_records(backup, course, backup_hash, course_hash)
        write_report(args.out, report, [args.backup, args.course])
        summary = report['selectionSummary']
        print(f'Selected {summary["selectedCount"]} current unclear question(s); '
              f'wrote {summary["entryCount"]} entries; unresolved {summary["unresolvedCount"]}. '
              f'Complete: {str(summary["complete"]).lower()}. Output is not an importable backup.')
        return 0 if summary['complete'] else 2
    except (ValueError, OSError, RecursionError) as exc:
        print(f'Learning selection error: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
