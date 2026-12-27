"""v8 source-only observations. Raw excerpts never enter the scan or HTML."""
from collections import defaultdict
import re
import unicodedata

import sources32

# Nouns including 要求 and 需求 do not end a question. Only actual tasks can do so.
_ACTION = re.compile(r'[？?]|(?<![需要求追征供力请索寻])求(?:出|解|取|值|证)?|请(?:求解|求出|计算)|试(?:述|证|求)|'
                     r'计算(?!机|器|题)|估计|给出|证明|简述|说明|画出|讨论|分析|判断|写出|列出|指出|解释|比较|编制|填写')
_DATA = re.compile(r'\d|条件|资料|已知|材料|企业|分别|成本|收入|费用|假设|参数|给定|样本|如下|其中|若|单价|续表')
_PAGE = re.compile(r'^\s*(?:第\s*)?[—–-]?\s*\d{1,5}\s*(?:页|[—–-])?\s*$')
_BAD_REVIEW = re.compile(r'待核|尚未|未核|未通过|有误|待查|需再|以后再|不确定|详见上文')


def edges(pages, paragraphs):
    """Mark first/last nonblank segments and same-side repeats on distinct pages."""
    by_page=defaultdict(list)
    for p in paragraphs:
        by_page[p['page']].append(p)
    index=defaultdict(set)
    for page in pages:
        rows=by_page[page['page']]
        if not rows:
            continue
        for side,row in [('header',rows[0]),('footer',rows[-1])]:
            row.setdefault('edge',[]).append(side)
            index[(side,row['sha256'])].add(row['page'])
    for p in paragraphs:
        p['edgeRepeat']=[side for side in p.get('edge',[]) if len(index[side,p['sha256']])>1]
        if not p['risks']:
            p['risks']=['short-text']


def mark_number(p,heading):
    if _PAGE.fullmatch(heading):
        p['pageNumber']=True


def exclusion_issue(row):
    classification=row.get('classification')
    if classification in ('header','footer'):
        if classification not in row.get('edge',[]):
            return '页眉或页脚位置与原页不符，回查版面'
        if classification not in row['edgeRepeat'] and not row.get('pageNumber'):
            # A single-page excerpt cannot provide a repeated header. Record
            # a separate physical observation instead of inventing a repeat.
            evidence=row.get('edgeReview')
            if (not isinstance(evidence,str) or evidence.strip()==str(row.get('exclusionReview','')).strip()
                    or len(re.sub(r'[\W_]','',evidence))<10 or _BAD_REVIEW.search(evidence)):
                return '未见同位置跨页重复，另记原页版面位置依据 edgeReview'
    if _BAD_REVIEW.search(str(row.get('exclusionReview',''))):
        return '排除依据仍有疑问'
    return None


def continuations(lines,c,number,rows):
    """Look past the first line to find data, intervening pages and the actual ask."""
    by_page=defaultdict(list)
    for loc in lines:
        by_page[loc[0]].append(loc)
    if len(by_page)<2:
        return
    groups=list(by_page.values())
    known={r['to'][0]:r for r in reversed(rows) if r.get('candidate')==number}
    for i,group in enumerate(groups[1:],1):
        page=group[0][0]
        prior=groups[i-1][-1]
        relevant=[x for x in group if _ACTION.search(x[3]) or _DATA.search(x[3])]
        seam=known.get(page)
        if not seam:
            if not relevant and _ACTION.search(prior[3]):
                continue
            seam={'from':list(prior[:3]),'to':list(group[0][:3]),'candidate':number,
                  'reason':'续页含题设、数据或后续任务，核对完整题意'}
            rows.append(seam)
            c['lastPage']=max(c['lastPage'],page)
            c['warnings'].append(f'疑似未标注续题，核对第{page}页')
        seam['followups']=[list(x[:3]) for x in relevant if list(x[:3])!=seam['to']]


def observe(text,parts,ordinals,marker_number,number,selectors,*,parent_task=None):
    """Preserve printed marker style and ancestry; a repeated style closes deeper levels."""
    text=sources32.mask_references(text)
    text=re.sub(r'(?:参考|沿用|参见|据|从)\s*'+sources32._REF_MARK,lambda m:' '*len(m[0]),text)
    refs=[m.span() for m in selectors.finditer(text)]
    labels=[(m.start(),m.end(),number(m[1]),'ordinal') for m in ordinals.finditer(text)
            if not any(a<=m.start()<b and not re.match(r'\s*[:：]',text[m.end():]) for a,b in refs)]
    for m in parts.finditer(text):
        prefix=text[max(0,m.start()-8):m.start()]
        suffix=text[m.end():m.end()+12]
        if re.search(r'第\s*$',prefix) or re.match(r'\s*小?问',suffix) or any(a<=m.start()<b for a,b in refs):
            continue
        style='circle'
        if m[1] is not None:
            token=unicodedata.normalize('NFKC',m[1])
            if (re.match(r'\s*[=+\-*/×÷<>≤≥^_]',suffix) or re.search(r'[=+\-*/×÷<>≤≥^_]\s*$',prefix)
                    or re.match(r'\s*(?:式|项式|号线|号方程)',suffix)):
                continue
            if token.isalpha() and token.isascii() and token.lower() in ('x','y','z','n','t') and not _ACTION.match(suffix.strip()):
                continue
            if token.isdigit():
                style='number'
            elif not token.isascii():
                style='chinese'
            elif len(token)>1 or token.lower() in ('i','v','x'):
                style='roman'
            else:
                style='letter'
        labels.append((m.start(),m.end(),next(marker_number(m[0])),style))
    labels.sort()
    stack=[]
    nodes=[]
    group=1
    group_start=None
    for idx,(pos,end,n,style) in enumerate(labels):
        title=sources32._GROUP.search(text[max(0,pos-14):pos])
        if title:
            stack=[]
        token=unicodedata.normalize('NFKC',text[pos:end]).strip('() ')
        if style=='roman' and len(token)==1 and stack and stack[-1]['style']=='letter':
            alpha=ord(token.upper())-64
            if alpha==stack[-1]['n']+1:
                style,n='letter',alpha
        levels=[j for j,s in enumerate(stack) if s['style']==style]
        if levels:
            stack=stack[:levels[0]]
        if not stack and (title or n==1 or idx==0):
            if idx:
                group+=1
            group_start=pos-len(title[0]) if title else pos
        right=labels[idx+1][0] if idx+1<len(labels) else len(text)
        node=dict(n=n,offset=pos,end=right,style=style,group=group,groupStart=group_start,
                  ancestors=list(stack),own=True,children=False)
        if stack:
            parent=stack[-1]
            parent['children']=True
            raw=text[parent['offset']:parent['end']]
            # Keep a parent's own independent instruction. A shared stem or
            # directions for "the following" are inherited by its children.
            action=_ACTION.search(raw)
            parent['own']=parent_task(raw,action) if parent_task else bool(action and not re.search(r'(?:下列|以下|如下|各小?问|各项|分别|上述各|每小?问)',raw[:action.end()+8]))
        nodes.append(node)
        stack.append(node)
    result=[]
    for node in nodes:
        if not node['own']:
            continue
        branch=node['ancestors']+[node]
        path=[p['n'] for p in branch]
        v=dict(group=node['group'],parent=path[0],path=path,styles=[p['style'] for p in branch],
               offset=node['offset'],groupStart=node['groupStart'])
        if len(path)>1:
            v['child']=path[-1]
        if node['children']:
            v['parentTask']=True
        # Scratch spans never become raw prompt text in scan evidence.
        v['_spans']=[(p['offset'],p['end']) for p in branch if p is node or not p['own']]
        result.append(v)
    return result


_NUM=r'[零〇一二两三四五六七八九十0-9０-９]+'
_COUNTED=re.compile(r'(?<![每前后第至到及和与、零〇一二两三四五六七八九十0-9０-９])('+_NUM+r')(?:个|道)?小?(?:问|题)(?=\s*(?:都|均|皆|分别|一律|必须|的?结果分别))')
_PRECISION=re.compile(r'(?:各问(?:的)?|两问(?:的)?)?(?:答案|结果)?\s*分别(?:须|需|要)?(?:保留|精确到|取)(?:小数点后)?\s*'
                      r'('+_NUM+r'\s*(?:位(?:小数|有效数字)?)?(?:\s*[、,，及与和]\s*'+_NUM+r'\s*(?:位(?:小数|有效数字)?)?)+)')
_DIGITS=re.compile(r'(?:保留(?:到|至)?(?:小数点后)?|小数点后(?:保留)?|精确到小数点后)\s*('+_NUM+r')\s*位(?!有效数字)')


def decimal_places(scope,number):
    values={number(m[1]) for m in _DIGITS.finditer(scope)}
    if len(values)>1:
        raise ValueError('精度要求冲突，须逐项核对')
    return next(iter(values),None)


def common(prompt,position,count,number):
    """Split distributed precision before the shared-tail and targeted-clause parsers."""
    def replace_count(m):
        if number(m[1])!=count:
            raise ValueError('共同指令范围与实际小问数量不符')
        return '各问'
    def replace_precision(m):
        values=[number(s) for s in re.findall(_NUM,m[1])]
        if len(values)!=count:
            raise ValueError('分别保留的小数位数与小问数不符，须逐问核对')
        prefix='保留' if m.start()>0 and m.string[m.start()-1]=='问' else '各问保留'
        if '有效数字' in m[1] and '小数' in m[1]:
            raise ValueError('有效数字与小数位数混用，须逐问核对')
        unit='有效数字' if '有效数字' in m[1] else '小数'
        return prefix+str(values[position-1])+'位'+unit
    prompt=_COUNTED.sub(replace_count,prompt)
    prompt=re.sub(r'(?:[两三四五六七八九十2-9]|各|所有|全部)组(?:的各小?问)?(?=均|都|须|需|必须)','各问',prompt)
    prompt=re.sub(r'(?:每一?|各|所有|全部)小题','各问',prompt)
    prompt=_PRECISION.sub(replace_precision,prompt)
    prompt=re.sub(r'(?:答案|结果)\s*分别(?:须|需|要)?(?=保留|取|精确到)','各问',prompt)
    prompt=re.sub(r'([，,。；;]\s*)(?:并|另|再|还)?(?:解释|说明|阐述)(第'+_NUM+r'小?问)(?:的)?',
                  r'\1\2须解释',prompt)
    return prompt


def scope(text,commands,n,positions,shared,waive,addresses,circled,*,local=(),extra_waivers=()):
    # Use the same masked text as the offset parser, so inherited and local
    # commands remain distinct even if both occur in the final sentence.
    leaf=positions[n-1]
    selected=[v for v in positions if v['group']==leaf['group']]
    group_start=selected[0]['groupStart']
    end=next((v['groupStart'] for v in positions if v['group']>leaf['group']),len(text))
    head=text[:positions[0]['groupStart']]
    tail=shared.search(text,positions[-1]['offset'])
    if tail:
        head+=' '+text[tail.start():]
    clauses=[]
    addressed=set()
    for m,clause in commands:
        if not group_start<=m.start()<end and m.start()>=positions[0]['groupStart']:
            continue
        ids=addresses(m,max(v['parent'] for v in selected),addressed)
        addressed.update(ids)
        if m['child']:
            kids={circled.index(c)+1 for c in m['child'] if c!='、'}
            if any(not kids<={v.get('child') for v in selected if v['parent']==i} for i in ids):
                raise ValueError('指定子问范围不明确，须核对原件')
            if leaf.get('child') not in kids:
                continue
        if leaf['parent'] in ids:
            clauses.append(clause)
    body=' '.join(text[a:min(b,end,tail.start() if tail else b)] for a,b in leaf['_spans'])
    for clause in (*clauses,*local):
        for pat in (waive,sources32._WAIVER,*extra_waivers):
            for m in pat.finditer(clause):
                head=head.replace(m[1],'')
    return ' '.join([head,body,*clauses,*local])


def sanitize_markers(prompt,positions,parts,masked):
    """Mask mathematical parentheses rejected by the observed v8 marker parser."""
    starts={v['offset'] for v in positions}
    def safe(m):
        if m.start() in starts or m[1] is None or masked[m.start():m.end()].isspace():
            return m[0]
        if re.search(r'第\s*$',prompt[:m.start()]) or re.match(r'\s*小?问',prompt[m.end():]):
            return m[0]
        return ' '*len(m[0])
    return parts.sub(safe,prompt)


def answer_paths(nodes,expected):
    if not nodes:
        return []
    all_groups=nodes[-1]['group']>1
    result=[]
    for node in nodes:
        path=node['path']
        if len(path)<len(expected)-2 and node['styles'][0] in ('letter','circle','roman'):
            path=list(expected[2:-len(path)])+path
        group=node['group'] if all_groups else expected[1]
        result.append((node['offset'],('v8',group,*path)))
    return result
