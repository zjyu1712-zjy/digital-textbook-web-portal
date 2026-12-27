"""Cross-check adjacent numeric equalities in answer blocks, never run input code."""
from fractions import Fraction
import re

_NORMALIZE = str.maketrans("０１２３４５６７８９＋－／％＝（）×÷−＊．", "0123456789+-/%=()*/-*.")
_LITERAL = r'(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?'
_TOKEN = re.compile(_LITERAL+r'|\\[dt]?frac\b|[-+*/^%(){}]')
_RELATION = re.compile(r'=|≈|≃|≅|≒|≐|\\(?:approx|simeq|cong)\b')
_SEPARATORS = re.compile(r'[，、]|,(?![0-9]{3}(?:\D|$))')
_INTRO = re.compile(r'.*(?:为|得到|得|有|等于|用|算出|可得|是|所以|则|得出|由|计算|约为|因此|即|故|仍为|和|差值|变成)\s*$')
# Narrative following the answer can include a unit or an additional
# qualification. A unit on both sides is a dimensional claim, not a number.
_END = re.compile(r'(?<=\d|%|\)|\})\s*(?:亿元|万元|元|小时|分钟|毫秒|秒|千克|公斤|毫克|克|毫升|升|'
                  r'平方单位|平方厘米|平方米|毫米|厘米|千米|米|吨|件|人|分|检查|[.])\s*$')
_QUESTIONABLE = re.compile(r'错误|误写|误算|错解|反例|不成立|不等于|并非|不能写|不要写|不应|假设|若有|近似|舍入|四舍五入|约为|取整|保留[^，、。；;\s]{0,12}位')
_LIMIT = 2048


class _Manual(Exception):
    """This expression needs a human reader, not a guessed arithmetic verdict."""


def _bounded(number):
    if number.numerator.bit_length()>4096 or number.denominator.bit_length()>4096:
        raise _Manual('运算规模超限')
    return number


class _Reader:
    """Bounded rational arithmetic. Only the operators in this grammar exist."""

    def __init__(self,text):
        if len(text)>_LIMIT:
            raise _Manual('算式过长')
        self.tokens=[]
        self.at=0
        text=re.sub(r'\\(?:left|right)\b','',text)
        text=re.sub(r'\\(?:times|cdot)(?![A-Za-z])','*',text)
        text=re.sub(r'\\div(?![A-Za-z])','/',text)
        text=re.sub(r'\\(?:[,!; ])',' ',text)
        text=text.replace(r'\%','%')
        i=0
        while i<len(text):
            if text[i].isspace():
                i+=1
                continue
            hit=_TOKEN.match(text,i)
            if not hit or len(self.tokens)>=192:
                raise _Manual('含符号、单位、未支持的排版或过多运算项')
            self.tokens.append(hit[0])
            i=hit.end()

    def peek(self):
        return self.tokens[self.at] if self.at<len(self.tokens) else ''

    def take(self):
        token=self.peek()
        if not token:
            raise _Manual('表达式缺项')
        self.at+=1
        return token

    def group(self,opening,depth):
        if self.take()!=opening:
            raise _Manual('分式或括号不完整')
        value=self.parse(depth+1)
        if self.take()!=(')' if opening=='(' else '}'):
            raise _Manual('括号不匹配')
        return value

    def parse(self,depth=0,minimum=0):
        if depth>24:
            raise _Manual('算式层数过多')
        first=self.peek()
        if first in ('+','-'):
            sign=self.take()
            value=self.parse(depth+1,3)
            if sign=='-':
                value=-value
        elif first in ('(','{'):
            value=self.group(first,depth)
        elif first.endswith('frac'):
            self.take()
            numerator=self.group('{',depth)
            denominator=self.group('{',depth)
            value=_bounded(numerator/denominator)
        else:
            literal=self.take()
            if not literal[0].isdigit() or len(literal)>100:
                raise _Manual('数值格式待核查')
            exponent=literal.lower().partition('e')[2]
            if exponent and abs(int(exponent))>256:
                raise _Manual('指数超限')
            value=Fraction(literal.replace(',',''))
        if self.peek()=='%':
            self.take()
            value/=100
        while True:
            op=self.peek()
            implicit=op=='(' and self.tokens[self.at-1][0].isdigit()
            if implicit:
                op='*'
            weight={'+':1,'-':1,'*':2,'/':2,'^':3}.get(op,0)
            if not weight or weight<minimum:
                break
            if not implicit:
                self.take()
            if op=='^':
                power=self.parse(depth+1,weight)
                if power.denominator!=1 or abs(power)>32 or (not value and not power):
                    raise _Manual('幂需另核对定义域和指数')
                value=_bounded(value**int(power))
                continue
            right=self.parse(depth+1,weight+1)
            if op=='+':value+=right
            if op=='-':value-=right
            if op=='*':value*=right
            if op=='/':
                if self.peek()=='(':
                    raise _Manual('除号后隐式乘法的结合顺序不明')
                value/=right
            _bounded(value)
        return value

    def value(self):
        result=self.parse()
        if self.peek():
            raise _Manual('算式含无法确认的相邻项')
        return result


def _pieces(blocks,parents=()):
    for i,b in enumerate(blocks):
        path=(*parents,i)
        kind=b.get('type')
        if kind=='details':
            yield from _pieces(b.get('blocks',[]),path)
        elif kind=='paragraph' and 'runs' in b:
            yield path,''.join(r.get('tex','') if r.get('type')=='math' else r.get('text','') for r in b['runs'])
        elif kind in ('math','paragraph'):
            yield path,b.get('tex','') if kind=='math' else b.get('text','')
        elif kind=='list':
            for j,item in enumerate(b['items']):
                yield (*path,j),str(item)
        elif kind in ('table','matrix'):
            for j,row in enumerate(b['rows']):
                for k,cell in enumerate(row):
                    yield (*path,j,k),str(cell)


def _segments(body,*,preserve_units=False,relation=_RELATION,caution=_QUESTIONABLE):
    # "2+3=5 分和 4+6=10 分" is two propositions, unlike "a=b=c".
    body=re.sub(r'\\[,!; ]',' ',body.translate(_NORMALIZE))
    # Keep line breaks within chains. New lines starting complete formulas
    # stay separate, as do unrelated statements separated by punctuation.
    body=re.sub(r'(?<==)[ \t]*\n|\n[ \t]*(?==)',' ',body)
    body=re.sub(r'(?<=[0-9%])\s*([\u4e00-\u9fff]{0,5})\s*(和|及|且|与)\s*(?=[0-9(])',r'\1，',body)
    for sentence in re.split(r'[。！？；;\n]',body):
        questionable=bool(caution.search(sentence))
        for clause in _SEPARATORS.split(sentence):
            if relation.search(clause):
                yield from _chain(clause,questionable,preserve_units,relation)


def _chain(clause,questionable,preserve_units=False,relation=_RELATION):
    reason=None
    if len(clause)>_LIMIT:
        reason='长算式需逐步核对'
    elif questionable:
        reason='反例、假设或舍入语境需人工核对'
    # A colon between numeric terms can denote a ratio or a clock.
    # Strip only an introductory prose label.
    clause=re.sub(r'^[\u4e00-\u9fff \t]+[：:]','',clause)
    items=re.split('('+relation.pattern+')',clause)
    for n in range(1,len(items),2):
        left=items[n-1].strip()
        right=items[n+1].strip()
        if n==1:
            prefix=re.match(r'^[\u4e00-\u9fff\s]+',left)
            if prefix and _INTRO.fullmatch(prefix[0]):
                left=left[prefix.end():]
        if n==len(items)-2 and not preserve_units:
            right=_END.sub('',right)
        yield left,items[n],right,reason


def inspect_answer(q,report):
    """Count numeric equalities once per displayed occurrence, never per grade field."""
    qid=q['id']
    for path,body in _pieces(q.get('answer',{}).get('blocks',[])):
        for ordinal,(left,op,right,reason) in enumerate(_segments(body),1):
            where=f'{qid} 解答块 {".".join(map(str,path))} 第{ordinal}处等号'
            if op!='=':
                reason='近似或舍入关系须另核精度'
            if not reason:
                try:
                    a,b=_Reader(left),_Reader(right)
                    if a.value()!=b.value():
                        report['errors'].append(where+' 两侧数值不一致')
                    else:
                        report['checkedSteps']+=1
                    continue
                except ZeroDivisionError:
                    report['errors'].append(where+' 出现除零')
                    continue
                except (_Manual, ValueError) as exc:
                    reason=str(exc)
            report['uncheckedSteps']+=1
            report['stepReview'].append(dict(questionId=qid,path=list(path),ordinal=ordinal,reason=reason))
