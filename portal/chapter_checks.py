"""Bind only actually executed browser route checks to their chapter targets."""
import hashlib
from datetime import datetime, timezone
from pathlib import Path


def _teaching_checks(chapter):
    if not chapter['sections']:
        return []
    # All nonempty chapters have three views, including lessons without optional teaching.
    names = [f"study-modes-{chapter['id']}"]
    sections = [s for s in chapter['sections'] if 'teaching' in s]
    if sections:
        names.append(f"interactive-{chapter['id']}")
    names.extend(f"experiment-{s['id']}" for s in sections if 'experiment' in s['teaching'])
    return [f'{name}-{width}' for name in names for width in (1440, 390)]


def _matches_file(report, path):
    return (report.get('sha256') == hashlib.sha256(path.read_bytes()).hexdigest()
            and report.get('file') == str(path) and report.get('opening') == 'file://'
            and report.get('browser'))


def training_targets(course):
    """Independent chapter/kind coverage expectation for the pinned sampler."""
    activities = course.get("active", {})
    groups = {}
    sections = {}
    def add(kind, cid, target):
        groups.setdefault(kind, {}).setdefault(cid, set()).add(target)
    for chapter in course["chapters"]:
        for section in chapter["sections"]:
            sid, cid = section["id"], chapter["id"]
            sections[sid] = cid
            config = activities.get("sections", {}).get(sid, {})
            kind = "recall" if config.get("recall") else ("reflection" if section.get("teaching", {}).get("check") else "source")
            add(kind, cid, (sid, None))
            if config.get("predict"):
                add("predict", cid, (sid, None))
    for item in course.get("recallItems", []):
        add("point", sections[item["sectionId"]], (item["sectionId"], item["id"]))
    for question in course["questions"]:
        qid = question["id"]
        config = activities.get("questions", {}).get(qid, {})
        for cid in question["chapterIds"]:
            add("cause", cid, (qid, None))
            if config.get("hints"):
                add("hint", cid, (qid, None))
            for step in config.get("steps", []):
                add("steps", cid, (qid, step["id"]))
            for v in config.get("variants", []):
                add("linked" if v.get("questionId") else "variant", cid, (qid, v["id"]))
    expected = {}
    for kind, rows in groups.items():
        ids = [ch["id"] for ch in course["chapters"] if ch["id"] in rows]
        for cid in (ids[0], ids[len(ids)//2], ids[-1]):
            expected[kind, cid] = rows[cid]
    return expected


def check_training(course, browser, html_path):
    expected = training_targets(course)
    if not expected:
        return 0
    report = browser.get("training")
    if (not isinstance(report, dict) or report.get("status") != "pass" or report.get("offline") is not True
            or report.get("errors") or report.get("remoteRequests") or not _matches_file(report, Path(html_path).resolve())):
        raise ValueError("训练抽检未执行或报告与当前文件不符。")
    for check in report.get("checks", []):
        item = check.get("sample", {})
        key = (item.get("kind"), item.get("ch"))
        if check.get("status") != "pass" or (item.get("id"), item.get("item")) not in expected.pop(key, set()):
            raise ValueError("训练抽检出现失败或目标不属于该章节。")
    if expected:
        raise ValueError("训练抽检缺少适用类型或章节。")
    return len(report["checks"])


def missing_teaching_checks(course, report, html_path=None):
    """Only the pinned browser run can confirm a configured interaction."""
    checks = report.get('checks', [])
    passed = {row.get('name') for row in checks if row.get('status') == 'pass'}
    # A second, contradictory result must never be masked by a pass with the same name.
    passed.difference_update(row.get('name') for row in checks if row.get('status') != 'pass')
    required = {ch['id']: _teaching_checks(ch) for ch in course['chapters']}
    if html_path is not None and any(required.values()):
        # A valid preliminary check cannot attest to different final bytes.
        if not _matches_file(report, Path(html_path).resolve()) or 'all-routes-layout' not in passed:
            return ['当前离线文件的页面检查']
        scope = report.get('scope')
        chapters = scope.get('chapters') if isinstance(scope, dict) else None
        if not isinstance(chapters, list) or any(names and cid not in chapters for cid, names in required.items()):
            return ['讲解所在章节的检查范围']
        # The pinned viewer also uses source-based recall for sections without
        # authored training. Probe one real section on BOTH artifacts; the results
        # belong to the file, never to each individual chapter or every question.
        shared = ['notebook-offline-reopen', 'recall-draft', 'recall-process-reopen',
                  'browser-process-reopen', 'actual-backup-download', 'backup-import-dedupe-conflict']
        if course.get('questions'):
            # The isolated run must still have exactly three original submissions
            # after saving a recall draft, closing the browser and opening again.
            shared.append('three-immutable-attempts')
        missing = [name for name in shared if name not in passed]
        if missing:
            return missing
    return [name for names in required.values() for name in names if name not in passed]


def browser_chapter_records(pipeline, course, inventory, report, html_path):
    """Shared storage tests and unscoped screenshots do not certify each chapter."""
    if report.get('status') != 'pass':
        return []
    scope = report.get('scope')
    if not isinstance(scope, dict):
        return []  # Historical or injected reports without scope cannot make chapter claims.
    checks = report.get('checks', [])
    if not any(c.get('name') == 'all-routes-layout' and c.get('status') == 'pass'
               for c in checks if isinstance(c, dict)):
        return []
    path = Path(html_path).resolve()
    if not _matches_file(report, path):
        raise ValueError('章级检查报告与实际离线文件不匹配。')
    chapters = {c['id']: c for c in course['chapters']}
    questions = {q['id']: q for q in course['questions']}
    selected = {}
    for name, allowed in [('chapters', chapters), ('questions', questions),
                          ('exercisedQuestions', questions)]:
        ids = scope.get(name, [])
        if (not isinstance(ids, list) or any(not isinstance(x, str) for x in ids)
                or len(ids) != len(set(ids)) or not set(ids) <= set(allowed)):
            raise ValueError('章级检查范围包含无效或未知的目标。')
        selected[name] = set(ids)
    if not selected['exercisedQuestions'] <= selected['questions']:
        raise ValueError('作答检查范围没有对应已打开题目。')
    missing = set(missing_teaching_checks(course, report))
    at = datetime.now(timezone.utc).isoformat()
    rows = []
    for chapter_id, chapter in chapters.items():
        section_ids = [s['id'] for s in chapter['sections']] if chapter_id in selected['chapters'] else []
        interactive = _teaching_checks(chapter) if section_ids else []
        if missing.intersection(interactive):
            raise ValueError('本章未完成宽窄屏学习模式或讲解交互检查，无法记录通过。')
        question_ids = sorted(qid for qid in selected['questions']
                              if chapter_id in questions[qid]['chapterIds'])
        targets = section_ids + question_ids
        if not targets:
            continue
        exercised = sorted(qid for qid in question_ids if qid in selected['exercisedQuestions'])
        rows.append({
            'chapterId': chapter_id, 'kind': 'offline', 'result': 'pass',
            'reviewer': '浏览器自动检查 / ' + str(report['browser']),
            'method': ('file:// 断网环境中逐章、逐题打开。1440/390 像素核对章节小节、作答控件、公式、图片及横向布局。'
                       + ('核对完整与专注正文一致、复习小节列表和原文入口。' if section_ids else '')),
            'evidence': ('本章实际检查 ' + str(len(section_ids)) + ' 个小节和 ' + str(len(question_ids))
                         + ' 道题的页面结构与布局。实际输入并刷新恢复仅覆盖题目：'
                         + ('、'.join(exercised) if exercised else '无')
                         + '。共享存储测试不扩展为本章所有题的完整作答验证；截图仅作全局可见范围核查。'),
            'checkedAt': at, 'targetIds': targets, 'checks': ['all-routes-layout', *interactive],
            'artifactSHA256': report['sha256'],
            'binding': pipeline.chapter_binding(course, inventory, chapter_id),
        })
    return rows
