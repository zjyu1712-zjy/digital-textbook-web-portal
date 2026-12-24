"""Bounded data for the matrix and single-observation teaching experiments."""
import re


def _int(value, low, high):
    return type(value) is int and low <= value <= high


def validate_quant(obj):
    if not isinstance(obj, dict):
        return ["experiment must be an object"]
    if obj.get("kind") == "basis":
        matrix = obj.get("matrix")
        if (set(obj) != {"kind", "matrix"} or not isinstance(matrix, list)
                or len(matrix) != 2 or any(not isinstance(row, list) or len(row) != 2
                or any(not _int(v, -5, 5) for v in row) for row in matrix)):
            return ["basis requires only kind and a 2×2 matrix of integers from −5 to 5"]
        if all(row[0] == 0 for row in matrix):
            return ["basis.matrix first column must not be zero"]
        return []
    if obj.get("kind") != "sample":
        return ["expected basis or sample"]
    required = {"kind", "values", "index", "min", "max"}
    if not required <= set(obj) <= required | {"unit"}:
        return ["sample requires kind, values, index, min, max and optionally unit"]
    lo, hi = obj["min"], obj["max"]
    if not _int(lo, -999, 999) or not _int(hi, -999, 999) or lo >= hi:
        return ["sample requires integer bounds −999 ≤ min < max ≤ 999"]
    values = obj["values"]
    if (not isinstance(values, list) or not 3 <= len(values) <= 15
            or any(not _int(v, lo, hi) for v in values)):
        return ["sample.values requires 3–15 integers within [min,max]"]
    if not _int(obj["index"], 0, len(values)-1):
        return ["sample.index must select an existing observation, counting from 0"]
    if "unit" in obj and (not isinstance(obj["unit"], str)
            or not re.fullmatch(r"[a-zA-Z一-鿿]{1,4}", obj["unit"])):
        return ["sample.unit accepts 1–4 Chinese or Latin letters"]
    return []
