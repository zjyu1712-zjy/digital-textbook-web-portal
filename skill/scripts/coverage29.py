"""Private source-sentence observations and verified render anchors. No source strings in scans."""
from collections import Counter
import hashlib
import re
import unicodedata

import sources35
import sources36
import sources37


def _hash(s):
    return hashlib.sha256(s.encode()).hexdigest()


def _normal(s, strict=False):
    if strict:
        # v5. NFC keeps superscripts, subscripts, circled part labels and
        # compatibility symbols distinct. Preserve cell and token boundaries.
        return re.sub(r'[^\S\t\n]+',' ',unicodedata.normalize('NFC',s)).strip().rstrip('。；;？?')
    # Keep signs, decimals and punctuation inside a formula. Never compare by
    # stripping negation, mathematical operators, or every non-ASCII character.
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC',s).replace('−','-')).rstrip('。；;！？!?')


def sentences(line, strict=False):
    # A table row or an unpunctuated formula can be a single sentence.
    # Preserve factorials, decimal points and TeX commands such as \!.
    if strict:
        # A semicolon can also separate rows of a matrix or delimit a case.
        return [v.strip() for v in re.split(r'[。？?]+|(?<=[;；])',line)
                if v.strip()] or [line]
    return [v.strip() for v in re.split(r'[。；;！？!?]+|(?<!\d)\.(?=\s|$)',line)
            if v.strip()] or [line]


_KEYS = re.compile(
    r'(?P<number>[+\-]?\d+(?:,\d{3})*(?:\.\d+)?(?:[eE][+\-]?\d+)?%?)'
    r'|(?P<unit>个百分点|百分比|亿元|万元|元|毫秒|小时|分钟|秒|平方(?:单位|米)|毫米|厘米|千米|千克|毫克|公斤|毫升|元/人|(?<=\d)(?:米|克|升|年|月|日|天|分|人|次|件|°|mm|cm|kg|mL))'
    r'|(?P<condition>当且仅当|当且仅在|仅当|仅在|只有|只要|如果|若|假设|前提|条件|至少|至多|最多|最少|不超过|不低于|否则|当|除非|除了|例外|特殊情况|但|而非|仍须|必须|均须|必要|充分|边界|相同|固定|非零|>=|<=|≥|≤|≠|<|>|\b(?:if|only|unless|except|assuming)\b)'
    r'|(?P<negative>不一定|不得|不能|不应|禁止|不可|切勿|不|没有|无|未|非|否|缺失|\b(?:no|not|never)\b)',re.I)


_MATH = re.compile(
    r'\\[a-zA-Z]+|[\\^_!！=+*/%×÷∓±≠≤≥∈∉∞→≈<>|‖()\[\]{}√∑∫∏′″°;；\t\n\-−]'
    r'|[\u2070-\u209f²³¹ᵀᵗ]+|(?<=\d)[.,，、](?=\d)')


# A separate matcher preserves all earlier source observations and review bindings.
_KEYS35=re.compile(r'(?P<physical>(?<=\d)[ \t　]*'+sources35._PHYSICAL+sources35._END_UNIT+
                   r')|(?!秒表)(?:'+_KEYS.pattern+')',re.I)


_KEYS36=re.compile(r'(?P<scaled>(?<=\d)[ \t　]*'+sources36.SCALED+sources35._END_UNIT+
                   r')|(?:'+_KEYS35.pattern+')',re.I)


_KEYS37=re.compile(r'(?P<linked>(?<=\d)[ \t　]*'+sources37._UNIT+sources37._LINKED+
                   r')|(?:'+_KEYS36.pattern+')',re.I)

def _keys(s,strict=False,v10=False,v11=False,v12=False):
    keys={}
    for m in (_KEYS37 if v12 else _KEYS36 if v11 else _KEYS35 if v10 else _KEYS).finditer(unicodedata.normalize('NFC' if strict else 'NFKC',s).replace('−','-')):
        kind='unit' if m.lastgroup in ('physical','scaled','linked') else m.lastgroup
        keys.setdefault(kind,[]).append(_hash(m[0].strip().replace(',','')))
    if strict:
        tokens=[_hash(m[0]) for m in _MATH.finditer(s)]
        if tokens:
            keys['math']=tokens
    return keys


def observe(line,strict=False,*,v10=False,v11=False,v12=False):
    segments=sentences(line,strict)
    observations=[{'digest':_hash(_normal(x,strict)), 'features':_keys(x,strict),
             **({'precision':5} if strict else {})} for x in segments]
    if v10 or v11 or v12:
        for obs,x in zip(observations,segments):
            features=_keys(x,strict,True,v11,v12)
            if features!=obs['features']:
                obs.update(features=features,measurementUnits=True)
                if v12 and features!=_keys(x,strict,True,True):
                    obs['linkedUnits']=True
                elif (v11 or v12) and features!=_keys(x,strict,True):
                    obs['scaledUnits']=True
    return observations


def flatten(block):
    kind=block.get('type')
    if kind=='math':
        return block['tex']
    if kind=='paragraph':
        if 'runs' in block:
            return ''.join(r.get('tex','') if r.get('type')=='math' else r.get('text','') for r in block['runs'])
        return block.get('text','')
    if kind=='details':
        return '\n'.join(flatten(b) for b in block.get('blocks',[]))
    if kind=='list':
        return '\n'.join(block.get('items',[]))
    if kind in ('table','matrix'):
        return '\n'.join('\t'.join(str(x) for x in row)
                          for row in [block.get('columns',[]),*block.get('rows',[])])
    if kind in ('image','diagram'):
        return '\n'.join([block.get('alt',''),block.get('caption',''),
                          *[x.get('text','') for x in block.get('labels',[])]])
    return ''


def slots(course):
    """Additional *visible* content only. No paths into answer keys or arbitrary metadata."""
    slots={}
    for c in course.get('chapters',[]):
        for s in c['sections']:
            extra={'chapter':c.get('title','')}
            teach=s.get('teaching') or {}
            for i,t in enumerate(teach.get('terms',[])):
                extra[f'term:{i}']=t.get('meaning','')
            for i,t in enumerate((teach.get('experiment') or {}).get('fragments',[])):
                extra[f'material:{i}']=t.get('text','')
            if teach.get('check'):
                extra['check']=teach['check'].get('reason','')
            slots[s['id']]=extra
    for q in course.get('questions',[]):
        slots[q['id']]={'options:'+str(f['id']):'\n'.join(str(opt['label'] if isinstance(opt,dict) else opt)
                         for opt in f['options']) for part in q['parts'] for f in part['fields']
                         if f.get('kind') in ('choice','multiple') and f.get('options')}
        slots[q['id']]['number']=q.get('number','')
        if q.get('answer',{}).get('provenance')=='ai':
            slots[q['id']]['aiNotice']='AI生成参考答案，非官方答案，请结合教材与课程要求核对。'
    return slots


def anchor(key, text, quote=None, start=None):
    """Resolve an exact, unique quote (or an explicit occurrence) to a private span."""
    if quote is None:
        quote=text
    if start is None:
        if text.count(quote)!=1:
            raise ValueError('quote not unique')
        start=text.index(quote)
    if not quote.strip() or start<0 or text[start:start+len(quote)]!=quote:
        raise ValueError('invalid quote')
    return {'block':key,'start':start,'end':start+len(quote),'stamp':_hash(quote)}


def propose_group(paragraphs,blocks):
    """Exact matches for v6 paragraphs mapped to one target, in source order.

    Handles repeated conclusions over pages. Match only equal multiplicities
    within the union of explicitly approved body blocks. Remain undecided if
    an occurrence would point outside its own paragraph's block selection.
    """
    rows=list(paragraphs)
    if not rows:
        return []
    if (len({p['targetId'] for p in rows})!=1 or
            any(a['occurrence']>=b['occurrence'] for a,b in zip(rows,rows[1:]))):
        raise ValueError('expected one target in source occurrence order')
    wanted=Counter(x['digest'] for p in rows for x in p['sentences'])
    index={}
    for k in sorted({i for p in rows for i in p['blocks']}):
        text=flatten(blocks[k])
        pos=0
        for sentence in sentences(text,strict=True):
            left=text.index(sentence,pos)
            pos=left+len(sentence)
            key=_hash(_normal(sentence,True))
            if key in wanted:
                index.setdefault(key,[]).append(anchor(k,text,sentence,left))
    matches={key:iter(refs) for key,refs in index.items() if len(refs)==wanted[key]}
    result=[]
    for p in rows:
        claims=[]
        for x in p['sentences']:
            ref=next(matches[x['digest']]) if x['digest'] in matches else None
            claims.append({'refs':[ref] if ref and ref['block'] in p['blocks'] else []})
        result.append(claims)
    return result


def propose(p,blocks):
    # Auto-bind only literal matches. Unmatched or ambiguous claims remain
    # empty until a reader locates the actual reformulation.
    if 'occurrence' in p:
        return propose_group([p],blocks)[0]
    index={}
    strict=any(x.get('precision')==5 for x in p['sentences'])
    for k in p['blocks']:
        text=flatten(blocks[k])
        for sentence in sentences(text,strict):
            if text.count(sentence)==1:
                index.setdefault(_hash(_normal(sentence,strict)),[]).append(anchor(k,text,sentence))
    return [{'refs':refs if len(refs)==1 else []}
            for x in p['sentences'] for refs in [index.get(x['digest'],[])]]


def differences(observation,text):
    strict=observation.get('precision')==5
    target=_keys(text,strict,observation.get('measurementUnits',False),observation.get('scaledUnits',False),observation.get('linkedUnits',False))
    if strict:
        features=observation['features']
        return sorted(k for k in set(features)|set(target) if features.get(k)!=target.get(k))
    return sorted(kind for kind,tokens in observation['features'].items()
                  if set(tokens)-set(target.get(kind,[])))


def explanation(s):
    return isinstance(s,str) and len(re.sub(r'[\W_]', '', s))>=8


class Verifier:
    def __init__(self,course):
        self.extra=slots(course)
        self.claims={}
        profile=course.get('sourceIntegrity',{}).get('profile')
        self.strict=profile in ('3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7')
        self.contextual=profile in ('3.1','3.2','3.3','3.4','3.5','3.6','3.7')
        self.order={}  # Reset on a new source, never compare order across books.

    def verify(self,p,blocks,result):
        observed=p.get('sentences')
        passages=p.get('passages')
        if not isinstance(observed,list) or not observed:
            return ['缺少原句观察，须重新扫描']
        result['sentences']+=len(observed)
        if not isinstance(passages,list) or len(passages)!=len(observed):
            return ['原句与成品定位条数不符']
        errors=[]
        for i,(observation,claim) in enumerate(zip(observed,passages),1):
            error=self.check(p,blocks,observation,claim,result)
            if error:
                errors.append('第'+str(i)+'句'+error)
            else:
                result['locatedSentences']+=1
        if not errors and not any(type(ref['block']) is int for claim in passages for ref in claim['refs']):
            errors.append('整段不能仅映射到标题、编号或辅助区域，需定位到教学块')
            result['locatedSentences']-=len(observed)
        return errors

    def check(self,p,blocks,observation,claim,result):
        if self.strict and observation.get('precision')!=5:
            return '缺少数学符号和数值边界观察，须重新扫描'
        if not isinstance(claim,dict) or not isinstance(claim.get('refs'),list) or not claim['refs']:
            return '须定位实际教学内容'
        target=p['targetId']
        texts=[]
        spans=[]
        for ref in claim['refs']:
            block,left,right=ref['block'],ref['start'],ref['end']
            if type(block) is int and block in p['blocks']:
                blob=flatten(blocks[block])
            elif isinstance(block,str) and block in self.extra[target]:
                blob=self.extra[target][block]
            else:
                return '引用了未绑定的内容'
            if not (type(left) is int and type(right) is int and 0<=left<right<=len(blob)):
                return '定位超出教学内容'
            text=blob[left:right]
            if not _normal(text,self.strict) or _hash(text)!=ref.get('stamp'):
                return '引用字句发生变化，重新核对'
            texts.append(text)
            spans.append((target,block,left,right))
        if len(set(spans))!=len(spans):
            return '重复定位'
        shared=any(span in self.claims and (self.contextual or self.claims[span]!=observation['digest']) for span in spans)
        if shared and not explanation(claim.get('sharedReason')):
            return '多处原文共用同一处讲解，需逐句核对并说明合并依据'
        if self.contextual:
            # Order the visible body, not metadata slots such as chapter or
            # exercise labels. Reordering requires bound, reviewed evidence.
            positions=[(k,l) for _,k,l,_ in spans if type(k) is int]
            sequence=([self.order[target]] if target in self.order else [])+positions
            if any(b<a for a,b in zip(sequence,sequence[1:])):
                if (not (explanation(claim.get('orderReview')) or explanation(claim.get('review')))
                        or claim.get('audited')!=reviewed_stamp(observation,claim)):
                    return '在成品中的顺序改变，须对读组别、题设、条件及结论归属并绑定说明'
            if positions:
                self.order[target]=positions[-1]
        rendered=' '.join(texts)
        if (_hash(_normal(rendered,self.strict))!=observation['digest']
                or (self.strict and differences(observation,rendered))):
            if not explanation(claim.get('review')):
                return '非原句，需记录转述中实际保留的条件、限制和原意'
            missing=differences(observation,rendered)
            if missing:
                reasons=claim.get('differences',{})
                if not isinstance(reasons,dict) or any(not explanation(reasons.get(k)) for k in missing):
                    names=dict(number='数值或符号',condition='条件或例外',unit='单位',negative='否定或限制',
                               math='公式记号、行列边界或运算关系')
                    return '请对读可能缺失的'+ '、'.join(names[k] for k in missing)+'，逐类说明等价依据'
            if claim.get('audited')!=reviewed_stamp(observation,claim):
                return '原句或转述证据变更，须重新审阅'
            result['reviewedParaphrases']+=1
        for span in spans:
            self.claims[span]=observation['digest']
        return None


def reviewed_stamp(observation,claim):
    """A decision may be reused only for these observations *and* the same exact words."""
    import json
    return _hash(json.dumps([observation,{k:v for k,v in claim.items() if k!='audited'}],
                            ensure_ascii=False, sort_keys=True,separators=(',',':')))
