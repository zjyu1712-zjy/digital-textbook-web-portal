"""Per-observation checks for 3.5 calculation records and answer explanations.

Keep the arithmetic and source positions independent. Never infer agreement
from an equal sum or pick a punctuation grouping to fit the expected result.
"""
from collections import Counter
import re

import steps31 as base
import steps32 as units
import steps33 as sums
import steps34 as prior
from steps34 import RELATION, adjacent, compare, derivation_errors


_INTRO=re.compile(r'(?:原始(?:读数|观测值?|数据|取数|样本|测量值)|各(?:项|次|个)读数|有效(?:读数|观测值)|'
                  r'原页(?:有|读数|数据)|逐笔读数|样本数据|原始记录)(?:分别|依次|具体|依序|都|均|按顺序)?\s*'
                  r'(?:是|为|有|[:=：])?\s*[:：]?\s*')
# Thousands separators are accepted within clearly delimited groups only.
_VALUE=re.compile(r'([+-]?(?:\d{1,3}(?:,\d{3})+(?!\d)|\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?(?:/[+-]?\d+)?)'
                  r'(?:\s*('+units.UNIT_PATTERN+r'))?')
_SEP=re.compile(r'\s*(?:(?:、|，|,|及|和|与|以及|;|；)\s*|(?=[+-]?\d))')
_GROUPING=re.compile(r'(?<![\d.])\d{1,3}(?:,\d{3})+(?!\d)')
_LIST_END=re.compile(r'\s*(?:[，,；;。！？）\])】\n]|$|[一二三四五六七八九十两\d]+[项次笔个]|'
                     r'相加|合计|之和|共计|平均|求和|总和|合共|共|均值|计算|代入|可得)')


_NUM_UNIT_SUM=re.compile(r'(?<![0-9.,/])([+-]?\d{1,36}(?:\.\d{1,36})?\s*'+units.UNIT_PATTERN+
                         r'(?:\s*\+\s*\d{1,36}(?:\.\d{1,36})?\s*'+units.UNIT_PATTERN+r')+)\s*=')
_BRACKET=re.compile(r'[\[【(]\s*')

def _lists(text):
    text=text.translate(base._NORMALIZE)
    for plus in _NUM_UNIT_SUM.finditer(text):
        yield [(base._Reader(m[1]).value(),_unit(m[2])) for m in _VALUE.finditer(plus[1])],False
    for start in _INTRO.finditer(text):
        pos=start.end()
        bracket=_BRACKET.match(text,pos)
        if bracket:pos=bracket.end()
        if not re.match(r'[+-]?\d',text[pos:]):
            # Ordinary prose such as “核对原始数据” is not a numerical list.
            if re.match(r'(?:[负零一二三四五六七八九十两]+[、，,]|[.][0-9])',text[pos:]):
                raise ValueError('取数列举格式无法逐笔确认')
            continue
        plus=prior._SUM.match(text,pos)
        if plus:
            yield [(base._Reader(number).value(),None) for number in plus[1].split('+')],False
            continue
        if _NUM_UNIT_SUM.match(text,pos):
            continue
        values=[]
        while True:
            hit=_VALUE.match(text,pos)
            if not hit or len(values)>=192:
                raise ValueError('原始取数包含无效数值或项数超出核查范围')
            raw=hit[1]+'%' if hit[2] in ('%','％') else hit[1]
            values.append((base._Reader(raw).value(),_unit(hit[2])))
            end=hit.end()
            sep=_SEP.match(text,end)
            if not sep or sep.end()==end or not re.match(r'[+-]?\d',text[sep.end():]):
                break
            pos=sep.end()
        span=text[start.end():end]
        if (_GROUPING.search(span) and not re.search(r'、|，|;|；|及|和|与|,\s+',span)) or len(values)==1 and ',' in span:
            raise ValueError('取数含义不明，请区分千位符与数据分隔符')
        if not _LIST_END.match(text,end) or re.match(r'\s*[,，、]\s*(?:若干|缺失|待核|未知|NA|[+\-\d.])',text[end:]):
            raise ValueError('原始取数未完整读取，须回查原页')
        yield values,('依次' in start[0] or '顺序' in start[0] or '依序' in start[0])


def _unit(label):
    return None if label in ('%','％') else units.UNITS.get(label)


def _check_lists(text,original,unit):
    for values,ordered in _lists(text):
        # A single final unit may govern the whole list. Mixed units must be
        # explicit at every position. Compare exact rational values, not floats.
        explicit={u for _,u in values if u}
        if explicit and (not values[-1][1] or len(explicit)>1 and any(u is None for _,u in values)):
            raise ValueError('部分读数混用单位，须逐笔标明')
        if not original:
            raise ValueError('须将列举的原始读数逐项定位到展开式或题设')
        actual=[]
        for val,local in values:
            dim=local or values[-1][1]
            if dim:
                if not unit or dim[0]!=unit[0]:
                    raise ValueError('原始取数缺少基准单位或量纲不符')
                val=val*dim[1]/unit[1]
            actual.append(val)
        if Counter(original)!=Counter(actual) or ordered and original!=actual:
            raise ValueError('逐笔取数、重复次数或换算结果与题设不符')


def check_inputs(blocks,row,original,label):
    """Only this part's explanation, using the independent prompt ledger."""
    for i in row.get('blocks',[]):
        for _,text in base._pieces([blocks[i]]):
            try:
                _check_lists(text,original,units.UNITS.get(label))
            except (base._Manual,ZeroDivisionError) as exc:
                raise ValueError('解析中取数格式待核') from exc


_FIGURE=r'('+prior._NUMBER+'|'+prior._CN+r')(?![\d.*/^+−\-])'
_SUMMARY=re.compile(r'(总和|合计|分母|有效样本量|有效次数|除以)\s*(?:是|为|等于|得|[:=：])?\s*'+_FIGURE)

def _subtotals(text,unit,total,count):
    for m in _SUMMARY.finditer(text):
        value=prior._cn(m[2]) if re.fullmatch(prior._CN,m[2]) else base._Reader(m[2].translate(base._NORMALIZE)).value()
        if m[1] in ('总和','合计'):
            dim=_unit(units.unit_after(text[m.end():]))
            if dim:
                if not unit or dim[0]!=unit[0]:
                    raise ValueError('合计数的单位与原始数据不一致')
                value=value*dim[1]/unit[1]
            if value!=total:
                raise ValueError('复核说明中的总和与取数不符')
        elif value!=count:
            raise ValueError('复核说明中的分母或有效样本数不符')


def _weighted_denominator(tokens,count):
    # For a weighted mean require one explicit weight per term with the
    # denominator equal to their sum. At least one consistent column must carry the weights.
    pairs=[]
    for sign,term in sums._terms(tokens):
        pair=sums._two_factors(term)
        if sign!=1 or not pair:return False
        pairs.append(tuple(units._value(value) for value in pair))
    return any(all(v>=0 for v in col) and sum(col)==count for col in zip(*pairs))


def _readings(right,text,unit):
    try:
        _,tokens=sums._expression(right)
        division=units._division(tokens)
        original=units._summands(division[0]) if division else []
        if len(original)<2:
            original=[]
        if division:
            count=units._value(division[1])
            if original and count!=len(original) and not (
                    re.search('加权|权重|频数',text) and _weighted_denominator(division[0],count)):
                return '均值分母与分子展开的观测项数不符，须核对权重和样本数'
        # A bare mean often carries its unit only in the verification result.
        if not unit:
            labels={units.unit_after(text[end:]) for _,end in prior._assertions(text,None,'=')}
            if len(labels)==1:unit=_unit(next(iter(labels)))
        if division:
            _subtotals(text,unit,units._value(division[0]),count)
        _check_lists(text,original,unit)
        if original:
            for hit in prior._SUM.finditer(text):
                terms=[base._Reader(x).value() for x in hit[1].split('+')]
                if sum(terms)==sum(original) and Counter(terms)!=Counter(original):
                    return '复核记录展开的数据与求平均所用的原始读数不符'
    except (base._Manual,ZeroDivisionError,ValueError) as exc:
        return '须核实均值复核说明的原始取数与单位 '+str(exc)
    return None


def review(note,row,sources,repeated,left,op,right,body):
    def readings(expression,text,unit):
        return _readings(expression,note['method']+'。'+text,unit)
    return prior.review(note,row,sources,repeated,left,op,right,body,readings)
