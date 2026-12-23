"""Closed parameter sets for the offline illustrations in assets/labs.js."""
import re

_BOUNDS = {
    "ratio": {"base": (0, 100), "current": (0, 100)},
    "weighted": {"countA": (1, 10), "countB": (1, 10),
                 "meanA": (0, 999), "meanB": (0, 999)},
    "market": {"demand": (21, 500), "supply": (0, 479),
               "demandSlope": (1, 15), "supplySlope": (1, 15), "shift": (-20, 20)},
}


def validate_lab(lab):
    """Validate one present lab. The parent decides whether a lab is needed."""
    if not isinstance(lab, dict):
        return ["lab must be an object"]
    kind = lab.get("kind")
    if not isinstance(kind, str) or kind not in _BOUNDS:
        return ["lab.kind must be ratio, weighted or market"]
    bounds = _BOUNDS[kind]
    allowed = {"kind", *bounds}
    errors = []
    if kind == "weighted":
        allowed.add("unit")
        unit = lab.get("unit")
        if not isinstance(unit, str) or not re.fullmatch(r"[a-zA-Z一-鿿]{1,4}", unit):
            errors.append("lab.unit must contain 1–4 Chinese or Latin letters")
    if set(lab) - allowed:
        errors.append("unexpected lab property")
    for key, (lo, hi) in bounds.items():
        value = lab.get(key)
        if type(value) is not int or not lo <= value <= hi:
            errors.append(f"lab.{key} requires an integer from {lo} to {hi}")
    if not errors and kind == "market" and lab["demand"] - lab["supply"] <= 20:
        errors.append("lab requires demand − supply > 20 for positive equilibrium at every slider position")
    return errors
