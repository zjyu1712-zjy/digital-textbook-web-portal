"""Learning-task validation and read-only, versioned review source selection."""
import base64
import binascii
import copy
import hashlib
from html.parser import HTMLParser
import importlib.util
import io
import json
import math
from pathlib import Path
import re

from .extract import InputProblem


LEARNING_TASKS = ("textbook", "exam-prep", "targeted-review")
REVIEW_FORMATS = {"learning_record": ("json",), "course_snapshot": ("json", "html", "htm")}
BACKUP_TABLES = ("drafts", "attempts", "attachments", "progress", "notes", "events", "versions", "settings")


def normalize_learning_request(body):
    """Return validated flat fields, without changing a request or manifest."""
    if not isinstance(body, dict):
        raise ValueError("学习任务请求必须是对象")
    task = body.get("learningTask", "textbook")
    if task not in LEARNING_TASKS:
        raise ValueError("学习任务无效，请选择教材学习、备考或记录复盘")
    learner = body.get("learner", "")
    if not isinstance(learner, str) or len(learner) > 1000:
        raise ValueError("学习者情况不能超过1000字")
    result = {"learningTask": task, "learner": learner.strip()}
    for key, default, lower, upper, label in (
        ("studyDays", 5, 1, 60, "学习天数"),
        ("minutesPerDay", 150, 10, 1440, "每天学习分钟数"),
    ):
        value = body.get(key, default if task != "textbook" else None)
        # Persisted ordinary-task manifests may contain the normalized nulls.
        if value is None and task == "textbook":
            result[key] = None
            continue
        if type(value) is not int or not lower <= value <= upper:
            raise ValueError(f"{label}必须是{lower}至{upper}之间的整数")
        result[key] = value
    return result


def strict_json(raw, label):
    """Reject ambiguous JSON before either schema validation or model use."""
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError(f"{label}包含重复 JSON 字段：{key}")
            result[key] = value
        return result

    def number(value):
        result = float(value)
        if not math.isfinite(result):
            raise ValueError(f"{label}包含非有限数字")
        return result

    def constant(value):
        raise ValueError(f"{label}包含非法 JSON 数字：{value}")

    try:
        text = raw.decode("utf-8-sig") if isinstance(raw, bytes) else raw
        value = json.loads(text, object_pairs_hook=pairs, parse_float=number, parse_constant=constant)
        # Escaped unpaired surrogates are not valid Unicode source text.
        json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8")
        return value
    except (UnicodeError, json.JSONDecodeError, RecursionError) as exc:
        raise ValueError(f"{label}必须是完整、有效的 UTF-8 JSON") from exc


class _CourseDataParser(HTMLParser):
    """Read only the inert application/json block; never evaluate scripts."""
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.payloads = []
        self.current = None

    def handle_starttag(self, tag, attrs):
        if tag != "script" or not any(k == "id" and v == "course-data" for k, v in attrs):
            return
        names = [key for key, _ in attrs]
        if len(names) != len(set(names)):
            raise ValueError("课程 HTML 的 course-data 属性重复")
        values = dict(attrs)
        if not isinstance(values.get("type"), str) or values["type"].lower() != "application/json" or "src" in values:
            raise ValueError("课程 HTML 必须内嵌 type=application/json 的 course-data，不能引用外部地址")
        if self.payloads or self.current is not None:
            raise ValueError("课程 HTML 必须且只能有一个 course-data 数据块")
        self.current = []

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if self.current is not None:
            raise ValueError("课程 HTML 的 course-data 数据块未完整闭合")

    def handle_data(self, data):
        if self.current is not None:
            self.current.append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self.current is not None:
            self.payloads.append("".join(self.current))
            self.current = None


def parse_course_snapshot(raw, suffix):
    if suffix == "json":
        return strict_json(raw, "课程副本")
    if suffix not in ("html", "htm"):
        raise ValueError("课程副本仅支持 JSON 或含 course-data 的 HTML")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeError as exc:
        raise ValueError("课程 HTML 必须使用 UTF-8 编码") from exc
    parser = _CourseDataParser()
    parser.feed(text)
    parser.close()
    if parser.current is not None or len(parser.payloads) != 1:
        raise ValueError("课程 HTML 必须包含一个完整闭合的 course-data JSON 数据块")
    return strict_json(parser.payloads[0], "课程 HTML 的 course-data")


def _load_selector(skill_dir):
    script = Path(skill_dir) / "scripts" / "select_learning_records.py"
    spec = importlib.util.spec_from_file_location("portal_learning_record_selector", script)
    if spec is None or spec.loader is None:
        raise InputProblem("学习记录筛选组件不可用，请联系管理员核对技能版本")
    module = importlib.util.module_from_spec(spec)
    try:
        spec.loader.exec_module(module)
    except OSError as exc:
        raise InputProblem("学习记录筛选组件不可用，请联系管理员核对技能版本") from exc
    return module


def validate_review_files(files):
    if not isinstance(files, list) or len(files) != 2:
        raise ValueError("记录复盘需要且只能上传一份完整学习记录 JSON 和一份课程副本 JSON/HTML")
    roles = [item.get("role") for item in files if isinstance(item, dict)]
    if len(roles) != 2 or any(not isinstance(role, str) for role in roles) or set(roles) != set(REVIEW_FORMATS):
        raise ValueError("记录复盘需要一份 learning_record 和一份 course_snapshot，不能混入普通资料")
    for item in files:
        if not isinstance(item.get("name"), str):
            raise ValueError("复盘文件名称无效")
        suffix = Path(item["name"]).suffix.lower().lstrip(".")
        if suffix not in REVIEW_FORMATS[item["role"]]:
            raise ValueError("学习记录仅支持 JSON；课程副本仅支持 JSON 或 HTML")
        if item.get("primary") is not False or item.get("usage") == "primary":
            raise ValueError("学习记录和课程副本用于核对复盘依据，不参与主资料选择")


_REASONS = {
    "duplicate-record-id": "同一记录 ID 的内容冲突",
    "ambiguous-latest-event": "最新理解状态时间相同但内容或版本冲突",
    "unsupported-latest-reading-value": "最新理解状态值不受支持",
    "missing-event-version": "理解状态记录缺少题目或答案版本",
    "missing-attempt-version": "历史提交缺少题目或答案版本",
    "missing-draft-version": "草稿缺少题目或答案版本",
    "draft-attempt-conflict": "草稿与提交内容冲突",
    "submitted-draft-without-matching-attempt": "已提交草稿缺少对应的原始提交",
    "ambiguous-latest-attempt": "最新提交时间相同但内容冲突",
    "ambiguous-latest-draft": "最新草稿时间相同但内容冲突",
    "course-version-mismatch": "缺少原课程版本的题目副本",
    "question-not-found-in-course": "课程副本中找不到原题",
    "question-snapshot-version-mismatch": "原题快照版本不匹配",
    "invalid-question-snapshot": "原题快照不完整",
    "reference-answer-version-mismatch": "旧答案版本不匹配或内容不完整",
    "embedded-answer-version-mismatch": "原题内嵌答案版本冲突",
    "missing-or-invalid-user-answer": "原始提交缺少有效的 userAnswer",
    "missing-or-invalid-draft-answers": "原始草稿缺少有效的 answers",
}


def select_review_inputs(files, skill_dir):
    """Validate uploaded bytes and call the bundled read-only v1 selector."""
    validate_review_files(files)
    by_role = {item["role"]: item for item in files}
    record, snapshot = by_role["learning_record"], by_role["course_snapshot"]
    backup = strict_json(record["content"], "学习记录")
    if (not isinstance(backup, dict) or backup.get("format") != "digital-textbook-backup"
            or type(backup.get("formatVersion")) is not int or backup["formatVersion"] != 1):
        raise ValueError("学习记录必须是完整的 digital-textbook-backup 格式 v1，不能使用筛选结果或错题导出代替")
    tables = backup.get("tables")
    if not isinstance(tables, dict) or set(tables) != set(BACKUP_TABLES) or any(not isinstance(tables[k], list) for k in BACKUP_TABLES):
        raise ValueError("学习记录必须包含完整的八张记录表，请从原教材导出完整备份")
    course = parse_course_snapshot(snapshot["content"], Path(snapshot["name"]).suffix.lower().lstrip("."))
    selector = _load_selector(skill_dir)
    try:
        selection = selector.select_records(backup, course, record["sha256"], snapshot["sha256"])
    except ValueError as exc:
        raise ValueError(f"学习记录或课程副本校验未通过：{exc}") from exc
    if selection["unresolved"]:
        details = []
        for issue in selection["unresolved"]:
            label = "题号 " + issue["questionId"] if issue.get("questionId") else "记录 " + str(issue.get("recordId", "未知"))
            if issue.get("table") == "attachments":
                affected = [entry["questionId"] for entry in selection["entries"]
                            if issue.get("recordId") in (entry.get("latestAttempt") or entry.get("latestDraft") or {}).get("attachments", [])]
                if affected:
                    label = "题号 " + "、".join(affected) + " 的附件 " + str(issue["recordId"])
            details.append(label + "：" + _REASONS.get(issue["reason"], issue["reason"]))
        raise ValueError("复盘已停止，以下记录需要核对原版本或解决冲突：" + "；".join(details))
    if not selection["entries"]:
        raise ValueError("没有当前仍不懂的题目：只筛选最后一次明确状态为“仍不懂”的题，后来已看懂的题不会选入")
    return selection, course


def _course_matches_entry(course, selection, entry):
    if course["version"] != selection["sourceCourse"]["version"]:
        return False
    current = next((q for q in course["questions"] if q["id"] == entry["questionId"]), None)
    evidence = entry["provenance"]
    if (not current or current.get("version") != evidence["questionVersion"]
            or not isinstance(current.get("answer"), dict)
            or current["answer"].get("version") != evidence["answerVersion"]):
        return False
    return True


def _matching_sections(course, selection, entry):
    """A knowledge id is evidence only when the supplied content version matches."""
    if not _course_matches_entry(course, selection, entry):
        return []
    wanted = entry["questionSnapshot"].get("knowledgeIds", [])
    if not isinstance(wanted, list) or any(not isinstance(qid, str) for qid in wanted):
        raise ValueError(f"题号 {entry['questionId']} 的关联知识 ID 无效")
    chapters = course.get("chapters", [])
    if not isinstance(chapters, list):
        raise ValueError("课程副本的章节结构无效")
    sections = []
    seen = set()
    for chapter in chapters:
        if not isinstance(chapter, dict) or not isinstance(chapter.get("sections", []), list):
            raise ValueError("课程副本的知识小节结构无效")
        for section in chapter.get("sections", []):
            if not isinstance(section, dict) or not isinstance(section.get("id"), str):
                raise ValueError("课程副本的知识小节缺少有效 ID")
            if section["id"] in seen:
                raise ValueError("课程副本存在重复知识小节 ID：" + section["id"])
            seen.add(section["id"])
            if section["id"] in wanted:
                sections.append(section)
    return sections


def _related_exams(course, selection, entry):
    exams = course.get("exams", [])
    if not isinstance(exams, list):
        raise ValueError("课程副本的试卷结构无效")
    selected = []
    for exam in exams:
        if not isinstance(exam, dict) or not isinstance(exam.get("questionIds"), list):
            raise ValueError("课程副本的试卷题号列表无效")
        if entry["questionId"] in exam["questionIds"]:
            selected.append({**copy.deepcopy(exam), "questionIds": [entry["questionId"]]})
    if not _course_matches_entry(course, selection, entry):
        if selected or entry["questionSnapshot"].get("origin") == "exam":
            raise ValueError(f"题号 {entry['questionId']} 缺少匹配原版本的试卷共同材料，请提供原课程副本")
        return []
    return selected


def _image_blocks(value):
    if isinstance(value, dict):
        if value.get("type") == "image":
            yield value
        for nested in value.values():
            yield from _image_blocks(nested)
    elif isinstance(value, list):
        for nested in value:
            yield from _image_blocks(nested)


def _user_attachment_blocks(root, backup, entry):
    saved = entry.get("latestAttempt") or entry.get("latestDraft") or {}
    ids = saved.get("attachments", [])
    qid = entry["questionId"]
    if not isinstance(ids, list) or any(not isinstance(aid, str) or not aid for aid in ids):
        raise ValueError(f"题号 {qid} 的作答附件引用格式无效")
    by_id = {attachment["id"]: attachment for attachment in backup["tables"]["attachments"]}
    blocks = []
    for aid in dict.fromkeys(ids):
        attachment = by_id.get(aid)
        if not attachment or attachment.get("courseId", backup["course"]["id"]) != backup["course"]["id"]:
            raise ValueError(f"题号 {qid} 缺少原始作答附件 {aid}，请重新导出完整备份")
        blob = attachment.get("blob")
        if (not isinstance(blob, dict) or blob.get("__studyBlob") is not True
                or blob.get("type") not in ("image/png", "image/jpeg", "image/webp", "image/gif")
                or not isinstance(blob.get("data"), str)):
            raise ValueError(f"题号 {qid} 的原始作答附件 {aid} 不包含有效内嵌栅格图")
        block = {"type": "image", "path": "原始作答附件 " + aid, "alt": "原始作答附件 " + aid,
                 "attachmentId": aid, "data": "data:" + blob["type"] + ";base64," + blob["data"]}
        if isinstance(attachment.get("name"), str):
            block["caption"] = attachment["name"]
        if "contentHash" in attachment:
            block["sha256"] = attachment["contentHash"]
        if attachment.get("type") is not None and attachment["type"] != blob["type"]:
            raise ValueError(f"题号 {qid} 的作答附件 {aid} 格式与原始记录不一致")
        _restore_images(root, block, {}, qid, attachment_size=attachment.get("size"))
        blocks.append(block)
    return blocks


def _restore_images(root, value, embedded, question_id, *, attachment_size=None):
    """Recover only selected inline raster bytes, never file paths or URLs."""
    mime_formats = {"png": ("PNG", "png"), "jpeg": ("JPEG", "jpg"), "webp": ("WEBP", "webp"), "gif": ("GIF", "gif")}
    for block in _image_blocks(value):
        uri = block.get("data")
        if uri is None and isinstance(block.get("sha256"), str):
            uri = embedded.get(block["sha256"])
        match = re.fullmatch(r"data:image/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)", uri) if isinstance(uri, str) else None
        if not match:
            raise ValueError(f"题号 {question_id} 的图片无法从副本还原：{block.get('path', '未提供路径')}；请上传含完整内嵌图片的原版本课程 HTML")
        try:
            content = base64.b64decode(match[2], validate=True)
        except (ValueError, binascii.Error) as exc:
            raise ValueError(f"题号 {question_id} 的内嵌图片编码无效") from exc
        if attachment_size is not None and (type(attachment_size) is not int or attachment_size != len(content)):
            raise ValueError(f"题号 {question_id} 的作答附件 {block['attachmentId']} 大小与原始记录不一致")
        digest = hashlib.sha256(content).hexdigest()
        if block.get("sha256") is not None and block["sha256"] != digest:
            raise ValueError(f"题号 {question_id} 的内嵌图片 SHA-256 与原始记录不一致")
        try:
            from PIL import Image
        except ImportError as exc:
            raise ValueError("服务器缺少图片读取组件，请联系管理员完成部署") from exc
        try:
            with Image.open(io.BytesIO(content)) as image:
                if image.format != mime_formats[match[1]][0] or image.width * image.height > 40_000_000:
                    raise ValueError("image format or pixel limit")
                image.verify()
        except (OSError, ValueError, Image.DecompressionBombError) as exc:
            raise ValueError(f"题号 {question_id} 的内嵌图片损坏或超出安全读取限额") from exc
        assets = root / "assets"
        if assets.is_symlink():
            raise ValueError("复盘图片目录不能使用符号链接")
        assets.mkdir(exist_ok=True)
        relative = f"assets/review-{digest}.{mime_formats[match[1]][1]}"
        path = root / relative
        if path.is_symlink() or (path.exists() and path.read_bytes() != content):
            raise ValueError("复盘图片存储路径发生冲突")
        if not path.exists():
            path.write_bytes(content)
        block.update(path=relative, sha256=digest)
        block.pop("data", None)


def prepare_review_sources(root, manifest, skill_dir):
    """Extract selected questions as source pages; retain originals unchanged."""
    root = Path(root).resolve()
    files = manifest.get("files")
    try:
        validate_review_files(files)
        loaded = []
        for item in files:
            relative = item.get("path")
            if not isinstance(relative, str) or not relative or Path(relative).is_absolute():
                raise ValueError("上传资料位置无效")
            candidate = root / relative
            path = candidate.resolve()
            if (root not in path.parents or not path.is_file() or candidate.is_symlink()
                    or any(p.is_symlink() for p in candidate.parents if p != root and root in p.parents)):
                raise ValueError("上传资料位置无效，不能使用越界路径或符号链接")
            content = path.read_bytes()
            if not isinstance(item.get("sha256"), str) or hashlib.sha256(content).hexdigest() != item["sha256"]:
                raise ValueError("上传资料校验值变化，请重新提交原文件")
            loaded.append({**item, "content": content})
        selection, course = select_review_inputs(loaded, skill_dir)
        backup = strict_json(next(item["content"] for item in loaded if item["role"] == "learning_record"), "学习记录")
        embedded = {block["sha256"]: block["data"] for block in _image_blocks(course)
                    if isinstance(block.get("sha256"), str) and isinstance(block.get("data"), str)}
        source_course = {key: selection["sourceCourse"][key] for key in ("id", "version")}
        source_id = "reviewbank"
        pages = []
        for index, entry in enumerate(selection["entries"], 1):
            prepared_entry = copy.deepcopy(entry)
            # Keep all selection evidence on disk; normalize images only in the
            # selected snapshots that the converter will preserve in its output.
            _restore_images(root, prepared_entry["questionSnapshot"], embedded, entry["questionId"])
            _restore_images(root, prepared_entry["referenceAnswer"], embedded, entry["questionId"])
            sections = copy.deepcopy(_matching_sections(course, selection, entry))
            _restore_images(root, sections, embedded, entry["questionId"])
            exams = _related_exams(course, selection, entry)
            _restore_images(root, exams, embedded, entry["questionId"])
            user_attachments = _user_attachment_blocks(root, backup, entry)
            payload = {
                "questionId": entry["questionId"],
                "sourceCourse": source_course,
                "sourceBackupSha256": selection["sourceBackupSha256"],
                "sourceCourseSha256": selection["sourceCourseSha256"],
                "selectionCriteria": selection["selectionCriteria"],
                "sourceEvent": entry["sourceEvent"], "provenance": entry["provenance"],
                "submitted": entry["submitted"], "questionSnapshot": prepared_entry["questionSnapshot"],
                "referenceAnswer": prepared_entry["referenceAnswer"], "userAnswer": entry["userAnswer"],
                "knowledgeSections": sections, "relatedExams": exams, "userAttachments": user_attachments,
            }
            pages.append({"id": f"{source_id}.p{index:04}", "sourceId": source_id,
                          "locator": f"原课程 {course['id']}；题号 {entry['questionId']}；题目版本 {entry['provenance']['questionVersion']}；答案版本 {entry['provenance']['answerVersion']}",
                          "text": json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False), "image": None,
                          "images": sorted({block["path"] for block in _image_blocks([
                              prepared_entry["questionSnapshot"], prepared_entry["referenceAnswer"],
                              sections, exams, user_attachments])}),
                          "relatedExams": exams, "userAttachments": user_attachments,
                          "reviewQuestionId": entry["questionId"], "reviewEntry": prepared_entry})
        digest = hashlib.sha256(json.dumps([p["text"] for p in pages], ensure_ascii=False, sort_keys=True, allow_nan=False).encode("utf-8")).hexdigest()
        sources = [{"id": source_id, "title": "当前仍不懂题目及原始作答",
                    "role": "question_bank", "primary": True, "usage": "primary",
                    "purpose": "依据当前仍不懂状态，逐题保留原题、旧答案和实际作答后组织复盘",
                    "identity": f"原课程 {selection['sourceCourse']['id']}，版本 {selection['sourceCourse']['version']}；只读筛选，非完整备份",
                    "sha256": digest, "locator": "见逐题原课程、题号及版本定位",
                    "sourceCourse": source_course,
                    "sourceBackupSha256": selection["sourceBackupSha256"],
                    "sourceCourseSha256": selection["sourceCourseSha256"]}]
        report_path = root / "review-selection.json"
        if report_path.is_symlink() or any(report_path.resolve() == (root / item["path"]).resolve() for item in files):
            raise ValueError("筛选报告路径与原始资料冲突")
        selector = _load_selector(skill_dir)
        selector.write_report(report_path, selection, [root / item["path"] for item in files])
        return {"sources": sources, "pages": pages, "selection": selection}
    except ValueError as exc:
        raise InputProblem(str(exc)) from exc
