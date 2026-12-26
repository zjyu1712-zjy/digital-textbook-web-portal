"""Validate optional navigation links, separate from answer and training versions."""
import unicodedata


def _obj(v):
    return v if isinstance(v, dict) else {}


def _rows(v):
    return v if isinstance(v, list) else []


def _text(v):
    return isinstance(v, str) and bool(v.strip())


def _bindings(blocks):
    for block in _rows(blocks):
        block = _obj(block)
        kind, ident = block.get("type"), block.get("anchorId")
        if kind == "details":
            yield from _bindings(block.get("blocks"))
        if not _text(ident):
            continue
        if kind in ("paragraph", "heading"):
            ok = (_text(block.get("text")) if "runs" not in block else any(
                _text(_obj(r).get("text")) or _text(_obj(r).get("tex")) for r in _rows(block.get("runs"))))
        elif kind == "math":
            ok = _text(block.get("tex"))
        elif kind in ("image", "diagram"):
            ok = _text(block.get("caption")) or _text(block.get("alt"))
        elif kind == "matrix":
            ok = bool(_rows(block.get("rows")))
        elif kind == "details":
            ok = _text(block.get("title"))
        elif kind == "list":
            ok = any(_text(x) for x in _rows(block.get("items")))
        elif kind == "table":
            ok = any(_text(x) for row in [_rows(block.get("columns")), *_rows(block.get("rows"))]
                     for x in _rows(row))
        else:
            ok = False
        if ok:
            yield ident


def for_chapter(course, chapter):
    ids = {s["id"] for s in chapter["sections"]}
    return {pid: loc for pid, loc in _obj(course.get("pointLocations")).items()
            if _text(_obj(loc).get("sectionId")) and loc["sectionId"] in ids}


def validate_point_locations(course):
    locations = course.get("pointLocations", {})
    if not isinstance(locations, dict):
        return ["pointLocations 必须是以知识点 ID 为键的对象"]
    if not locations:
        return []
    errors, targets = [], {}
    for c in _rows(course.get("chapters")):
        for raw in _rows(_obj(c).get("sections")):
            s = _obj(raw)
            sid = s.get("id")
            if not _text(sid):
                continue
            points = s.get("knowledgePoints", _obj(course.get("studyPoints")).get(sid))
            bindings = set(_bindings(s.get("blocks")))
            layers = _obj(_obj(course.get("deepReading")).get(sid)).get("layers")
            usable = {layer["kind"] for layer in _rows(layers)
                      if _text(_obj(layer).get("text")) and _text(layer.get("kind"))}
            for p in _rows(points):
                if _text(_obj(p).get("id")):
                    targets[p["id"]] = (sid, bindings, usable)
    for pid, loc in locations.items():
        where = "pointLocations." + str(pid) + " "
        if pid not in targets or not isinstance(loc, dict):
            errors.append(where + "须关联已登记的知识点")
            continue
        sid, bindings, layers = targets[pid]
        dest = "layer" if "layer" in loc else "anchorId"
        if (set(loc) - {dest, "aliases", "sectionId"} or loc.get("sectionId") != sid
                or not _text(loc.get(dest)) or loc[dest] not in (layers if dest == "layer" else bindings)):
            errors.append(where + "须唯一定位到本节已有正文块或静态讲解层")
        aliases = loc.get("aliases", [])
        if (not isinstance(aliases, list) or any(not _text(a) for a in aliases)
                or len(set(unicodedata.normalize("NFKC", a.strip()).casefold() for a in aliases)) != len(aliases)):
            errors.append(where + "别名须为无重复的非空文本列表")
    return errors
