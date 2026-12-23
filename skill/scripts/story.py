"""Structural checks for optional teaching.story. The source lesson stays independent."""


def validate_story(story):
    """Report malformed or unsupported story fields, including nested omissions."""
    if not isinstance(story, dict) or story.get("kind") not in ("steps", "chain"):
        return ["story.kind: expected steps or chain"]
    errors = []

    def fields(value, path, required, optional=()):
        if not isinstance(value, dict):
            errors.append(path + ": expected an object")
            return False
        for key in value:
            if key not in required and key not in optional:
                errors.append(path + ": unknown field " + str(key))
        return True

    def text(value, path):
        if not isinstance(value, str) or not value.strip():
            errors.append(path + ": expected non-empty text")

    steps = story["kind"] == "steps"
    key = "steps" if steps else "nodes"
    fields(story, "story", ("kind", "title", "steps") if steps else ("kind", "title", "nodes", "links"))
    text(story.get("title"), "story.title")
    items = story.get(key)
    if not isinstance(items, list) or not 2 <= len(items) <= 8:
        errors.append(f"story.{key}: expected 2 to 8 items")
        return errors
    required = ("title", "text", "why") if steps else ("title", "text")
    for i, item in enumerate(items):
        path = f"story.{key}[{i}]"
        if fields(item, path, required, ("tex",) if steps else ()):
            for name in required:
                text(item.get(name), f"{path}.{name}")
            if steps and "tex" in item:
                text(item["tex"], path + ".tex")
    if not steps:
        links = story.get("links")
        if not isinstance(links, list) or len(links) != len(items) - 1:
            errors.append("story.links: expected exactly one link between consecutive nodes")
        else:
            for i, link in enumerate(links):
                text(link, f"story.links[{i}]")
    return errors


def story_math(story):
    """Send every authored equation, including initially collapsed steps, to KaTeX."""
    if isinstance(story, dict) and story.get("kind") == "steps" and isinstance(story.get("steps"), list):
        for step in story["steps"]:
            if isinstance(step, dict) and isinstance(step.get("tex"), str):
                yield step["tex"]
