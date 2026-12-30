"""Source-first checks. A page digest or a part binding does not prove meaning."""
import argparse
import hashlib
import math
import json
from pathlib import Path
import re
import unicodedata
import coverage29
import sources32
import sources33
import sources34
import sources35
import sources36
import sources37


def _sha(raw):
    return hashlib.sha256(raw).hexdigest()


def _text(value):
    return isinstance(value, str) and bool(value.strip())


def _digest(value):
    return _sha(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode())


# Historical scan v2 recognizes line starts. V3 splits additional suspected question starts first.
_CN = '零〇一二三四五六七八九十百千两'
_ROMAN = r'(?=[IVXLCivxlc])(?:[Xx][Cc]|[Xx][Ll]|[Ll]?[Xx]{0,3})(?:[Ii][Xx]|[Ii][Vv]|[Vv]?[Ii]{0,3})'
_NUM = r'(?:[0-9]+(?:[.\-–—．][0-9]+)*|['+_CN+r']+|'+_ROMAN+r'|[A-Za-z])'
_HEAD = re.compile(
    r'^\s*(?:#{1,6}\s*)?(?:AI\s*自编\s*)?(例题?|练习题?|习题|题库|试题|第|[Qq]|[Ee]xample)'
    r'\s*('+_NUM+r')(?:\s*题)?(?!\s*(?:配套讲解|变式|答案|解析|解答))(?=\s|[.、:：。()（]|$)')
_PLAIN = re.compile(r'^\s*()('+_NUM+r')[.、](?!\d)')
_CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳'
_PART = re.compile(r'(?<![a-zA-Z0-9_])[(（]\s*([0-9０-９]{1,3}|['+_CN+
                   r']{1,5}|[A-Za-zＡ-Ｚａ-ｚ]|[ⅰ-ⅿⅠ-Ⅿ]+|'+_ROMAN+r')\s*[）)]|['+_CIRCLED+']')
_STOP = re.compile(r'^\s*(?:(?:AI|原资料)?\s*(?:参考)?(?:答案|解析|解答|证明)|第.+[章节]|[0-9]+\.\d+\s+)')
_UNNUMBERED = re.compile(r'^\s*(?:#{1,6}\s*)?(?:AI\s*自编\s*)?(例题?|练习题?|习题|试题)(?=\s|[、:：。]|$)')
_FRAGMENT = re.compile(r'^\s*(?:#{1,6}\s*)?(定义|定理|引理|推论|证明|注释?|附注|图表|图|表|算法|命题|性质)(?=\s|[0-9、:：。.（(一二三四五六七八九十]|$)')
_CONT = re.compile(r'^\s*(?:[（(]?续(?:上页|表|题|图|前页)|接上页|共同材料|补充条件|题干续|材料[一二三四五六七八九十0-9])')


# Retain original line numbers and separate same-line question headings. Preserve
# circled numerals in each body (NFKC would silently turn them into digits).
_MORE = r'思考题|复习题|讨论题|计算题|案例题|应用题|分析题|证明题|综合题|自测题'
_STEMS = _MORE + r'|例题?|练习题?|习题|题库|试题|第|[Qq]|[Ee]xample'
_INLINE = re.compile(
    r'(?:^|(?<=[\s。；;！!？?：:]))(?:AI\s*自编\s*)?(?:'+_STEMS+r')\s*'
    r'(?:'+_NUM+r'|[０-９]+)(?:\s*题)?(?!\s*(?:配套讲解|变式|答案|解析|解答))(?=\s|[.、:：。()（]|$)'
    r'|[【\[［「《（(]\s*(?:'+_STEMS+r')\s*(?:'+_NUM+r'|[０-９]+)?(?:\s*题)?\s*[】\]］」》）)]'
    r'|(?:^|(?<=[\s。；;！!？?]))(?:'+_MORE+r'|例题|练习|习题)\s*[:：]')
_EXTRA = re.compile(r'^\s*('+_MORE+r')\s*('+_NUM+r')(?=\s|[.、:：。()（]|$)')
_BARE = re.compile(r'^\s*('+_MORE+r')(?=\s|[、:：。]|$)')
_WRAP = re.compile(r'^\s*[【\[「《(]\s*('+_STEMS+r')\s*('+_NUM+r')?(?:\s*题)?\s*[】\]」》)]')


_FLUSH_HEAD = re.compile(
    r'(?:练习题?|习题|题库|思考题|复习题|例题)\s*[0-9０-９]+(?:[.．-][0-9０-９]+)*(?=[：:、]|\s)')
_COLUMN_NUMBER = re.compile(r'(?:(?<=\t)|(?<=  )|(?<=　))(?=\d{1,4}[.、](?!\d))')
_INLINE_NOTE = re.compile(
    r'(?<=[。；！？\t])(?:附注|注释|定义|定理|推论|性质|引理|证明|图表|表|图)(?=[：:]|\d+[：:])')


def _segments(body, version, numbered):
    for line_no, line in enumerate(body.splitlines(),1):
        if version==2:
            yield line_no,1,line
            continue
        # A tab often separates columns. Require an actual heading to split,
        # since arbitrary tab-separated entries may belong to one table.
        heads=list(_INLINE.finditer(line))
        offsets={m.start() for m in heads}
        # A number can be flush against the previous OCR column. Do not split
        # an already matched prefix such as “AI 自编练习 1” a second time.
        hi=0
        for m in _FLUSH_HEAD.finditer(line):
            while hi<len(heads) and heads[hi].end()<=m.start():
                hi+=1
            if hi==len(heads) or m.start()<heads[hi].start():
                offsets.add(m.start())
        offsets.update(m.start() for m in _INLINE_NOTE.finditer(line))
        if numbered:
            offsets.update(m.start() for m in _COLUMN_NUMBER.finditer(line))
        cuts=sorted(offsets|{0,len(line)})
        for left,right in zip(cuts,cuts[1:]):
            part=line[left:right]
            if part.strip():
                yield line_no,left+1,part


def _number(token, roman=True):
    token = unicodedata.normalize('NFKC', token)
    if token.isdigit():
        return int(token)
    if token[0] in _CN:
        total = value = 0
        for c in token.replace('两','二').replace('〇','零'):
            if c in '十百千':
                total += (value or 1)*{'十':10, '百':100, '千':1000}[c]
                value = 0
            else:
                value = 10*value+'零一二三四五六七八九'.index(c)
        return total+value
    if roman and re.fullmatch(_ROMAN, token):
        total = previous = 0
        for c in reversed(token.upper()):
            v = {'I':1,'V':5,'X':10,'L':50,'C':100}[c]
            total += v if v>=previous else -v
            previous = v
        return total
    return ord(token.upper()[0])-64


def _markers(line):
    for m in _PART.finditer(line):
        if m[1] is None:
            yield _CIRCLED.index(m[0])+1
        else:
            # In (a),(b),(c), c is the third letter rather than a Roman numeral.
            token = unicodedata.normalize('NFKC',m[1])
            yield _number(token, len(token)>1 or token.lower() in ('i','v','x'))


def _scan_digest(ev):
    """Bind the raw observations, not decisions made after reading them."""
    data = {
        'source': ev['sourceId'], 'sha256': ev['sha256'],
        'first': ev['first'], 'count': ev['count'],
        'pages': [[x[k] for k in ('page', 'sha256', 'state')] for x in ev['pages']],
        'candidates': [[x[k] for k in ('label', 'page', 'line', 'lastPage', 'parts', 'warnings')]
                       for x in ev['candidates']]
    }
    if 'scanVersion' in ev:
        data['scanVersion'] = ev['scanVersion']
        data['fragments'] = [[f[k] for k in ('page','line','kind')] for f in ev['fragments']]
    if ev.get('scanVersion') in (3,4,5,6,7,8,9,10,11,12):
        data['paragraphs']=[[p[k] for k in ('page','line','column','sha256')] for p in ev['paragraphs']]
        data['columns']=[c['column'] for c in ev['candidates']]
    if ev.get('scanVersion') in (4,5,6,7,8,9,10,11,12):
        data['sentences']=[p.get('sentences') for p in ev['paragraphs']]
    if ev.get('scanVersion') in (5,6,7,8,9,10,11,12):
        data['visualHints']=[[f['column'],f.get('hint')] for f in ev['fragments']]
    if ev.get('scanVersion') in (6,7,8,9,10,11,12):
        data['occurrences']=[p['occurrence'] for p in ev['paragraphs']]
        data['layoutWarnings']=[p['layoutWarnings'] for p in ev['pages']]
        data['boundaries']=[{k:v for k,v in row.items() if k not in ('review','separate')}
                            for row in ev['boundaries']]
        data['lastCertainPages']=[c['lastCertainPage'] for c in ev['candidates']]
    if ev.get('scanVersion') in (8,9,10,11,12):
        data['edges']=[[p.get(k) for k in ('edge','edgeRepeat','pageNumber')] for p in ev['paragraphs']]
        data['directives']=[[c.get('decimalPlaces'),c.get('instructionRisk')] for c in ev['candidates']]
    # Keep the historical v9 digest byte-compatible. v10 seals all three fields again.
    if ev.get('scanVersion') in (7,8,10,11,12):
        data['risks']=[p['risks'] for p in ev['paragraphs']]
        data['columnBreaks']=[p['columnBreaks'] for p in ev['pages']]
        data['paths']=[[c['leaves'],c['requirements']] for c in ev['candidates']]
    if ev.get('scanVersion') in (9,10,11,12):
        data['precision']=[c.get('significantFigures') for c in ev['candidates']]
    if ev.get('scanVersion')==12:
        data['tasks']=[[c.get('outputKeys'),c.get('chooseCount')] for c in ev['candidates']]
    return _digest(data)


def exclusion_fingerprint(ev,row):
    # Pure formatting annotations on presentation metadata do not change what
    # was excluded. Keep the substantive reason and source-bound review intact.
    reason=row.get('excludedReason')
    if isinstance(reason,str) and row.get('classification') in ('metadata','header','footer','layout'):
        reason=re.sub(r'\s*[（(](?:补充|附加|更新)?(?:排版|样式|版式|字体|字号|行距|间距)(?:备注|说明|调整)?[）)]\s*$','',reason)

    binding=[ev['sourceId'],ev['scanDigest'],row['page'],row['line'],row['column'],
                    row.get('sha256'),row.get('label'),row.get('kind'),row.get('classification'),
                    reason,row.get('exclusionReview')]
    if ev.get('scanVersion') in (8,9,10,11,12):
        binding.append(row.get('edgeReview'))
    if ev.get('scanVersion') in (9,10,11,12):
        binding.append(row.get('scopeReview'))
    return _digest(binding)


def _detach_number(text):
    # Keep original marker coordinates when the printer omits whitespace after the item ID.
    match=_HEAD.match(text) or _EXTRA.match(text)
    if match and re.match(r'[(（]',text[match.end():]):
        return ' '*match.end()+text[match.end():]
    return text


def _leaf_positions(text,latest=False,modern=False,v10=False,v11=False,v12=False):
    if modern:
        return sources33.observe((sources37 if v12 else sources36 if v11 else sources35 if v10 else sources34).split_targets(_detach_number(text))[0],_PART,_ORDINAL,_markers,_number,_TARGET31,
                                 parent_task=sources34.parent_task)
    return (sources33 if latest else sources32).observe(text,_PART,_ORDINAL,_markers,_number,_TARGET31)


def _finish_candidate(c,latest=False,seams=None,number=None,modern=False,v10=False,v11=False,v12=False):
    if not c:
        return
    import bisect
    # This buffer only exists during extraction. Do not serialize any source text.
    lines=c.pop('_raw')
    if latest:
        sources33.continuations(lines,c,number,seams.rows)
    raw='\n'.join(x[3] for x in lines)
    raw=re.split(r'(?:原资料|AI\s*)?(?:参考)?(?:答案|解答|解析)\s*[：:。]',raw,maxsplit=1)[0]
    positions=[]
    offset=0
    for page,line,column,text in lines:
        positions.append(offset)
        offset+=len(text)+1
    leaves=_leaf_positions(raw,latest,modern,v10,v11,v12)
    c['leaves']=[]
    c['requirements']=[]
    if leaves and leaves[-1]['group']>1:
        c['warnings'].append('重复编号须按组别和顺序逐小问核对')
    if any('child' in leaf for leaf in leaves):
        c['warnings'].append('嵌套编号须核对每项末级小问')
    c['parts']=[leaf.get('child',leaf['parent']) for leaf in leaves]
    if not c['warnings'] and any(n!=i for i,n in enumerate(c['parts'],1)):
        c['warnings'].append('小问序号需核对')
    n=len(leaves) or 1
    q={'prompt':[dict(type='paragraph',text=raw)],'parts':[dict(fields=[]) for _ in range(n)]}
    for i in range(n):
        record=c
        if leaves:
            leaf=leaves[i]
            start=leaf['offset']
            j=bisect.bisect_right(positions,start)-1
            page,line,column,_=lines[j]
            record={k:v for k,v in leaf.items() if k not in ('offset','groupStart','_spans')}
            record.update(page=page,line=line,column=column+start-positions[j],requirements=[])
            c['leaves'].append(record)
            c['lastPage']=max(c['lastPage'],page)
            c['lastCertainPage']=max(c['lastCertainPage'],page)
        try:
            record['requirements']=sorted(part_obligations(q,q['parts'][i],i+1,latest=latest,modern=modern,v10=v10,v11=v11,v12=v12)-{'result'})
            precision=latest and 'precision' in record['requirements']
            if precision or v12:
                scope=_scope(raw,i+1,n,latest=True,modern=modern,v10=v10,v11=v11,v12=v12)
                if v12:
                    keys=sources37.outputs(scope)
                    if keys:
                        record['outputKeys']=keys
            if precision:
                if modern:
                    record.update(sources34.precision(scope,_number))
                    continue
                digits=sources33.decimal_places(scope,_number)
                if digits is not None:
                    record['decimalPlaces']=digits
        except ValueError:
            if latest:
                c['instructionRisk']=True
            if '原题指令范围待逐问核查' not in c['warnings']:
                c['warnings'].append('原题指令范围待逐问核查')
    if v12:
        sources37.selection(c,raw,_number)



def scan_pages(source_id, raw, original=None, *, first=1, count=None, numbered=False, version=5):
    """Read UTF-8 text with form-feed page separators, without access to course data."""
    if version not in (2,3,4,5,6,7,8,9,10,11,12):
        raise ValueError('Unsupported scan version')
    if not _text(source_id) or first < 1 or (count is not None and count < 1):
        raise ValueError('positive first page and page count required')
    text = raw.decode('utf-8-sig').replace('\r\n', '\n').replace('\r', '\n')
    if text.endswith('\f'):
        text = text[:-1]
    pages, candidates, fragments, paragraphs = [], [], [], []
    current = None
    prior = {}
    if version>=6:
        import boundary31
        seams=boundary31.Seams(extended=version>=7)
    for page, body in enumerate(text.split('\f'), first):
        state = 'readable' if body.strip() and '\ufffd' not in body else 'pending'
        pages.append({'page': page, 'sha256': _sha(body.encode()), 'state': state, 'itemIds': []})
        if version>=6:
            boundary31.observe_page(pages[-1],body)
            if version>=7:
                pages[-1]["columnBreaks"]=sources32.page_columns(body)
                if version>=11:
                    sources36.columns(pages[-1],body)
        for line_no, column, line in _segments(body,version,numbered):
            if version>=3:
                paragraphs.append({'page':page,'line':line_no,'column':column,'sha256':_sha(line.encode())})
                if version>=4:
                    paragraphs[-1]['sentences']=coverage29.observe(line,strict=version>=5,v10=version>=10,v11=version>=11,v12=version>=12)
            # Keep circled part markers intact while normalizing the heading.
            heading = unicodedata.normalize('NFKC', line)
            hit = _HEAD.match(heading) or (numbered and _PLAIN.match(heading))
            if version>=8 and hit and hit[1]=='第' and _TARGET31.match(heading):
                # 第1、2问 denotes two targets, not the start of a fresh question.
                hit=None
            unnumbered = _UNNUMBERED.match(heading) if not hit else None
            if version>=3 and not hit and not unnumbered:
                hit=_EXTRA.match(heading) or _WRAP.match(heading)
                unnumbered=_BARE.match(heading) if not hit else None
            frag = _FRAGMENT.match(heading)
            stop=_STOP.match(line)
            if version>=9:
                stop=(sources37 if version>=12 else sources36 if version>=11 else sources35 if version>=10 else sources34).stop_heading(line,stop,current)
            if version>=6:
                paragraphs[-1]['occurrence']=len(paragraphs)
                if version>=7:
                    paragraphs[-1]['risks']=sources32.risks(line,paragraphs[-1],hit or unnumbered,frag)
                if version>=9:
                    (sources37 if version>=12 else sources36 if version>=11 else sources35 if version>=10 else sources34).observe_risk(paragraphs[-1],line)
                if version>=8:
                    sources33.mark_number(paragraphs[-1],heading)
                if boundary31.page_number(heading):
                    continue
                seams.line(page,line_no,column,line,hit or unnumbered,stop,
                           frag and frag[1],_CONT.match(heading),candidates,current)
            if version>=7 and (hit or unnumbered or stop):
                _finish_candidate(current,version>=8,seams,len(candidates)-1,modern=version>=9,v10=version>=10,v11=version>=11,v12=version>=12)
            if hit or unnumbered:
                stem, number = hit.groups() if hit else (unnumbered[1], '')
                number = number or ''
                label = stem + number
                warnings = []
                if number:
                    prefix, _, tail = re.split(r'([.\-–—．])(?=\d+$)', number, maxsplit=1) if re.search(r'[.\-–—．]', number) else ('', '', number)
                    key = (stem.lower(), prefix)
                    position = _number(tail)
                    if key in prior and position > prior[key]+1:
                        warnings.append('编号跳跃，核对前后原页')
                    prior[key] = position
                current = {'label': label, 'page': page, 'line': line_no, 'lastPage': page,
                           'parts': [], 'warnings': warnings}
                if version>=3:
                    current['column']=column
                if version>=6:
                    current['lastCertainPage']=page
                if version>=7:
                    current['_raw']=[]
                candidates.append(current)
            elif stop:
                current = None
            if frag:
                fragments.append({'page':page, 'line':line_no, 'kind':frag[1]})
                if version>=5:
                    fragments[-1]['column']=column
                    if frag[1] in ('图','表','图表'):
                        import visual30
                        fragments[-1]['hint']=(visual30.hint(line,spatial=True,semantic=True,extended=True,precise=True,bound=True,compound=version>=11,dated=version>=12) if version>=10 else
                                               visual30.hint(line,spatial=True,semantic=True,extended=True,precise=True) if version==9 else
                                               visual30.hint(line,spatial=True,semantic=True,extended=True) if version==8 else
                                               visual30.hint(line,spatial=True,semantic=True) if version==7 else
                                               visual30.hint(line,spatial=True) if version==6 else visual30.hint(line))
            if current is not None:
                if _CONT.match(heading) or (frag and frag[1] in ('图','图表','表')):
                    current['lastPage'] = page
                    if version>=6:
                        current['lastCertainPage']=page
                if version>=7:
                    current['_raw'].append((page,line_no,column,line))
                    continue
                ordinals = (_number(m[1]) for m in _ORDINAL.finditer(line))
                for part in (*_markers(line), *ordinals):
                    if part not in current['parts']:
                        current['parts'].append(part)
                        if part != len(current['parts']):
                            current['warnings'].append('小问序号需核对')
                    current['lastPage'] = page
                    if version>=6:
                        current['lastCertainPage']=page
    if version>=7:
        _finish_candidate(current,version>=8,seams,len(candidates)-1,modern=version>=9,v10=version>=10,v11=version>=11,v12=version>=12)
    if version>=8:
        sources33.edges(pages,paragraphs)
        seams.rows.sort(key=lambda s:s['to'])
    ev = {'scanVersion':version,'fragments':fragments,'sourceId': source_id, 'sha256': _sha(raw if original is None else original),
          'first': first, 'count': len(pages) if count is None else count, 'pages': pages, 'candidates': candidates}
    if version>=3:
        ev['paragraphs']=paragraphs
    if version>=6:
        ev['boundaries']=seams.rows
    ev['scanDigest'] = _scan_digest(ev)
    return ev


def upgrade_scan(ev, raw, content, *, original=None, numbered=False):
    """Propose next-version anchors only for unchanged v3–v11 input. Never copy approvals."""
    import copy
    old_version=ev.get('scanVersion')
    if old_version not in (3,4,5,6,7,8,9,10,11) or _scan_digest(ev)!=ev['scanDigest']:
        raise ValueError('requires a complete scan v3, v4, v5, v6, v7, v8, v9, v10 or v11')
    params=dict(original=original,first=ev['first'],count=ev['count'],numbered=numbered)
    prior=scan_pages(ev['sourceId'],raw,version=old_version,**params)
    if prior['scanDigest']!=ev['scanDigest']:
        raise ValueError('source changed; compare all pages again')
    next_scan=scan_pages(ev['sourceId'],raw,version=old_version+1,**params)
    groups={}
    for collection in ('pages','paragraphs','fragments','candidates'):
        # A v5 running page number can cease to be a v6 candidate. Do not
        # transfer its mapping to the next exercise by list index.
        if collection=='candidates' and old_version>=5:
            def identity(row):
                return tuple(row[k] for k in ('page','line','column','label'))
            old_rows={identity(row):row for row in ev[collection]}
            pairs=((old_rows.get(identity(new)),new) for new in next_scan[collection])
        else:
            pairs=zip(ev[collection],next_scan[collection])
        for old,new in pairs:
            if old is None:
                continue
            new.update(copy.deepcopy({k:v for k,v in old.items() if k not in new
                                      and k not in ('binding','passages','visual','visualCount','unlabelled','checkedReason','layoutReview','leafIds',
                                                    'exclusionDigest','exclusionReview','instructionReview','edgeReview','scopeReview')}))
            if collection=='pages':
                new['itemIds']=old['itemIds'][:]
            if collection=='paragraphs' and new.get('targetId'):
                groups.setdefault(new['targetId'],[]).append(new)
    for target,rows in groups.items():
        blocks=content[target]
        proposals=(coverage29.propose_group(rows,blocks) if old_version>=5 else
                   [coverage29.propose(p,blocks) for p in rows])
        for p,claims in zip(rows,proposals):
            p['passages']=claims
            if all(x['refs'] for x in claims):
                p['binding']=paragraph_fingerprint(p,blocks)
    return next_scan


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--source-id', required=True)
    ap.add_argument('--text', type=Path, required=True, help='UTF-8 text with form-feed page separators')
    ap.add_argument('--original', type=Path, help='the original if text is derived from a different file')
    ap.add_argument('--first', type=int, default=1)
    ap.add_argument('--count', type=int, required=True, help='expected physical pages in the agreed scope')
    ap.add_argument('--numbered', action='store_true', help='also look for unprefixed numbered problems')
    ap.add_argument('--scan-version', type=int, choices=[2,3,4,5,6,7,8,9,10,11,12],default=12)
    ap.add_argument('--out', type=Path, required=True)
    args = ap.parse_args()
    if args.out.exists():
        ap.error('choose a new output file to preserve the sources and previous scans')
    ev = scan_pages(args.source_id, args.text.read_bytes(), args.original.read_bytes() if args.original else None,
                    first=args.first, count=args.count, numbered=args.numbered, version=args.scan_version)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    with args.out.open('x', encoding='utf-8') as fp:
        json.dump(ev, fp, ensure_ascii=False, indent=2)
    print('Observed', len(ev['pages']), 'pages and', len(ev['candidates']), 'question candidates. Review all pages.')


def valid_diagram(block):
    """A polyline must actually have a visible segment on the reader's canvas."""
    def coord(v, upper):
        return type(v) in (int,float) and 0<=v<=upper and math.isfinite(v)
    lines = block.get('lines')
    if not isinstance(lines,list) or not lines:
        return False
    for line in lines:
        points = line.get('points') if isinstance(line,dict) else None
        if not isinstance(points,list) or len(points)<2 or not all(
            isinstance(p,list) and len(p)==2 and coord(p[0],640) and coord(p[1],360)
            for p in points
        ) or not any(p!=points[0] for p in points[1:]):
            return False
    labels = block.get('labels',[])
    return isinstance(labels,list) and all(isinstance(t,dict) and _text(t.get('text')) and
        coord(t.get('x'),640) and coord(t.get('y'),360) for t in labels)


def _walk(blocks):
    for block in blocks:
        yield block
        if block.get('type')=='details':
            yield from _walk(block.get('blocks',[]))


def _answer_text(block):
    if block.get('type')=='paragraph':
        if 'runs' in block:
            return ''.join(r.get('tex','') if r.get('type')=='math' else r.get('text','') for r in block['runs'])
        return block.get('text','')
    if block.get('type')=='math':
        return block.get('tex','')
    return ''


_ORDINAL = re.compile(r'第\s*([0-9０-９]{1,3}|['+_CN+r']{1,5})\s*问(?=\s|[：:、。]|$)')


def _old_spans(text):
    # A numbered solution may be split over several blocks. Do not treat a
    # variable inside a paragraph or references to earlier steps as a heading.
    explicit = _ORDINAL.match(text, len(text)-len(text.lstrip()))
    if explicit:
        return [(m.start(), _number(m[1])) for m in _ORDINAL.finditer(text)]
    first = _PART.match(text, len(text)-len(text.lstrip()))
    if not first:
        return []
    markers = []
    for m in _PART.finditer(text):
        n = next(_markers(m[0]))
        if not markers or n == markers[-1][1]+1:
            markers.append((m.start(), n))
    return markers


def _numbered_spans(text):
    # Numbered objectives may follow a shared introduction. A standalone
    # parenthesized variable inside prose does not start a new part.
    explicit=[(m.start(),_number(m[1])) for m in _ORDINAL.finditer(text)]
    if explicit and (explicit[0][0]==len(text)-len(text.lstrip()) or len(explicit)>1):
        return explicit
    matches=[]
    for m in _PART.finditer(text):
        n=next(_markers(m[0]))
        if not matches:
            if n!=1 and text[:m.start()].strip():
                continue
        elif n!=matches[-1][1]+1:
            continue
        matches.append((m.start(),n))
    if len(matches)>1 or (matches and not text[:matches[0][0]].strip()):
        return matches
    title=re.match(r'^\s*(?:(?:参考|本题)?(?:答案|解析|解答|证明)|答)\s*[。:：]\s*',text)
    if title and _PART.match(text,title.end()):
        m=_PART.match(text,title.end())
        return [(m.start(),next(_markers(m[0])))]
    return explicit


def _conclusion(row, blocks, position, claims, advanced, multi, scoped=True, leaf=None):
    """Check location, not truth. Cross-question semantics need an independent reading."""
    binding = row.get('conclusion')
    if not advanced and binding is None:
        # Preserve old shared derivations. Explicit ordinal labels can still expose a missing part.
        subset = [blocks[i] for i in row['blocks']]
        if all(b.get('type')=='paragraph' for b in subset):
            numbers=set()
            for b in subset:
                text = _answer_text(b)
                if not re.match(r'^\s*(?:[（(][1１一aA][）)]|①|第[一1]问)',text):
                    return None
                numbers.update(_markers(text))
                numbers.update(_number(x) for x in re.findall(r'第([一二三四五六七八九十0-9]+)问',text))
            if numbers and position not in numbers:
                return '解答只列出了其他问题，缺少本问结论'
        return None
    if not isinstance(binding,dict) or type(binding.get('block')) is not int or binding['block'] not in row['blocks']:
        return '需定位本问结论到已绑定的解答块'
    index = binding['block']
    block = blocks[index]
    text = _answer_text(block)
    quote, reason = binding.get('quote'), binding.get('sharedReason')
    if block.get('type')=='paragraph' or quote is not None:
        if not _text(quote) or text.count(quote)!=1 or not re.search(r'\w|[^\s.,。；：、()（）]',_PART.sub('',quote)):
            return '结论须为当前解答中唯一且有实质内容的原文片段'
        start = text.index(quote)
        end = start+len(quote)
        if multi:
            if leaf:
                markers=_answer_leaves(text,leaf)
                position=leaf
            else:
                markers = (_numbered_spans if scoped else _old_spans)(text)
            if any(offset < end and (markers[i+1][0] if i+1<len(markers) else len(text))>start
                   and number != position for i,(offset,number) in enumerate(markers)):
                return '结论对应了其他小问的编号'
    else:
        start,end = 0,max(1,len(text))
    for left,right,other in claims.get(index,[]):
        if start<right and end>left:
            if not (start==left and end==right and _text(reason) and reason==other):
                return '结论与其他小问重叠，共同结论须有同一处明确依据'
    claims.setdefault(index,[]).append((start,end,reason))
    return None


def _content(block):
    kind = block.get('type')
    if kind == 'paragraph':
        return _text(block.get('text')) or any(_text(r.get('tex')) or _text(r.get('text')) for r in block.get('runs', []))
    if kind == 'math':
        return _text(block.get('tex'))
    if kind == 'details':
        return any(_content(child) for child in block.get('blocks', []))
    if kind == 'list':
        return any(_text(item) for item in block.get('items', []))
    if kind in ('matrix', 'table'):
        return any(str(x).strip() for row in block.get('rows', []) for x in row if x is not None)
    if kind == 'image':
        return _text(block.get('path')) and _text(block.get('alt'))
    return kind == 'diagram' and valid_diagram(block)


def paragraph_fingerprint(p, blocks):
    """Bind the reviewed source fragment to its exact selected learning blocks."""
    binding=[p['page'],p['line'],p['column'],p['sha256'],p['sourceItemId'],p['targetId'],
             [[i,blocks[i]] for i in p['blocks']]]
    if 'sentences' in p:
        binding.extend((p['sentences'],p.get('passages')))
    return _digest(binding)


def _paragraphs(ev,content,targets,by_page,result,issue,audit):
    sid=ev['sourceId']
    present=set()
    candidates={(c['page'],c['line'],c.get('column')): c for c in ev['candidates'] if c.get('questionId')}
    for p in ev.get('paragraphs',[]):
        result['paragraphs']+=1
        key=(p['page'],p['line'],p['column'])
        loc=f"{sid} 第{key[0]}页第{key[1]}行第{key[2]}列 原段"
        item,target=p.get('sourceItemId'),p.get('targetId')
        present.add(key[0])
        if key in candidates:
            candidate=candidates[key]
            if candidate.get('sourceItemId')!=item or candidate['questionId']!=target:
                issue(loc+'与原题去向不一致',source=sid)
                continue
        if p.get('excludedReason') is not None:
            if (p.get('classification') not in ('heading','header','footer','metadata','layout','out-of-scope')
                    or not _text(p['excludedReason']) or any(k in p for k in ('sourceItemId','targetId','blocks','binding','passages'))):
                issue(loc+'排除须标明非教学类型和依据，不能同时绑定内容',source=sid)
                continue
            result['excludedParagraphs']+=1
            continue
        indices=p.get('blocks')
        blocks=content.get(target,[])
        if (item not in by_page.get(key[0],set()) or target not in targets.get(item,())
                or not isinstance(indices,list) or not indices or len(indices)!=len(set(indices))
                or not all(type(i) is int and 0<=i<len(blocks) and _content(blocks[i]) for i in indices)):
            issue(loc+'须明确同页清单、去向及实质教学块',source=sid)
        elif p.get('binding')!=paragraph_fingerprint(p,blocks):
            issue(loc+'或对应正文已变化，重新对照原件',source=sid)
        else:
            if audit:
                problems=audit.verify(p,blocks,result)
                if problems:
                    for msg in problems:
                        issue(loc+msg,source=sid)
                    continue
            result['mappedParagraphs']+=1
    for p in ev['pages']:
        if p['state']=='readable' and p['page'] not in present:
            issue(f"{sid} 第{p['page']}页没有原段记录",source=sid)


def part_fingerprint(q,part,row):
    """Compute only after reviewing this question and the selected answer passages."""
    return _digest([q['id'],q.get('prompt'),part,
                    {k:v for k,v in row.items() if k!='reviewedDigest'},
                    [q['answer']['blocks'][i] for i in row['blocks']]])


# Signals identify *obligations*, never whether an answer is correct.
_SIGNALS={
    'reason':r'理由|原因|为什么|为何|说明依据|给出依据|解释原因|\b(?:why|justify)\b',
    'proof':r'证明|求证|试证|推导|\b(?:prove|derive)\b',
    'cases':r'分类讨论|分情况|讨论参数|所有情况',
    'calculation':r'计算过程|列式计算|计算步骤',
    'comparison':r'比较异同|辨析|对比分析|比较.*差异',
    'diagram':r'画出|绘制|作图',
    'condition':r'适用条件|必要前提|适用前提',
    'interpretation':r'实际意义|经济含义|解释.*结果',
    'material':r'结合材料|根据材料分析|联系材料',
}
_NAMES={'result':'结论','reason':'理由','proof':'证明或推导','cases':'分类讨论','calculation':'计算',
        'comparison':'比较','diagram':'作图','condition':'条件','interpretation':'解释',
        'material':'材料','entry':'分录','unit':'单位','method':'方法','check':'代回','example':'举例','counterexample':'反例','precision':'精度'}


_NAMES35=dict(_NAMES,check='核查或代回')


_ALL_PARTS=re.compile(
    r'(?:各(?:小)?问|每(?:一)?(?:小)?问|全部小问|所有(?:小)?问|以上[两三四五六七八九十0-9]*问|'
    r'统一要求[：:]|共同要求[：:]|(?:说明|要求)[：:]\s*(?:都|均|分别)|'
    r'(?:^|[。？！；\n])\s*(?:要求[：:]|答题要求|(?:均|都|统一)(?:须|应|需|要))|\b(?:for (?:each|all|both) parts?)\b)',re.I)


def _scope29(prompt,position):
    markers=_numbered_spans(prompt)
    if not markers:
        return prompt
    # Preserve the shared stem, but never copy demands from sibling parts.
    chunks=[prompt[:markers[0][0]]]
    for i,(left,no) in enumerate(markers):
        right=markers[i+1][0] if i+1<len(markers) else len(prompt)
        local=prompt[left:right]
        if no==position:
            chunks.append(local)
        elif i==len(markers)-1:
            common=_ALL_PARTS.search(local)
            if common:
                chunks.append(local[common.start():])
    return ' '.join(chunks)



# Identify selectors before numbering. In particular “第（2）问须…” is not
# another body heading, nor does its requirement belong to the preceding part.
_N30 = r'[0-9０-９'+_CN+r']{1,4}'
_NUM30 = r'(?:[（(]\s*)?'+_N30+r'(?:\s*[）)])?'
_LIST30 = _NUM30+r'(?:\s*(?:小?问\s*)?(?:、|和|与|及|至|到|[-~—～])\s*第?\s*'+_NUM30+r')*'
_BEGIN30 = r'(?:^|(?<=[。；;，,？！!?\n：:]))[ \t]*'
_TARGET30 = (
    r'(?:(?P<except>除)\s*)?'
    r'(?:(?P<end>前|后)\s*(?P<count>'+_N30+r')|第\s*(?P<list>'+_LIST30+r')|'
    r'(?P<adjacent>(?:[（(]'+_N30+r'[)）]、?\s*){2,})[两二三四五]?|(?P<rest>其余各?|其他各?))'
    r'\s*(?:小)?问(?:中(?:的)?(?P<child>['+_CIRCLED+r'、]+))?'
    r'(?P<outside>\s*(?:以?外|之外)[的，,]?\s*(?:其余|其他|剩下)?(?:各(?:小)?问)?)?'
)
_COMMAND30 = r'(?:[：:]|分别|都|均|须|应|需|要|不必|无需|无须|不用|不要求|可省略|请|写|列|说|给|标|注|画|作图|证明|推导|代回|验算|解释|阐明|分析|讨论|分情形|结合|比较|可不|求|计|判断|描述)'
_SELECT30=re.compile(_BEGIN30+r'(?:仅|只|其中)?\s*'+_TARGET30+r'(?=\s*'+_COMMAND30+')')
# 3.1 first segments commands by their subject. Do not let a new, unrecognised
# imperative silently become part of the previous instruction.
_TARGET31=re.compile(_BEGIN30+r'(?:仅|只|其中|而|但|并且|并|另请|对于|至于|请|另外|则|此外|同时|而且|以及|且|最后)?[ \t]*'+_TARGET30)
_COMMAND31=re.compile(r'\s*(?:的?(?:计算|作答)?(?:结果|答案)\s*)?(?:还|另|另外|也|则|仍|并|再|进一步|同时|特别|亦|尚|务|且|分别|仅|只)?\s*(?:'+_COMMAND30+r'|必须|务必|进一步|保留|举例|指出|联系|根据|采用|使用|取|按|补充|明确|代入|阐述|检验)')

_UNCLEAR30 = re.compile(r'(?:部分|某些|若干|指定|相应|有关|前几|后几|个别)(?:小)?问\s*(?:均|应|需|须|要|写|说|列|请|注|给)')
_WAIVE30 = re.compile(r'(?:无需|不必|不用|无须|不要求|可省略|可不)(?:给出|说明|写出|列出|注明|标出|解释)?'
                      r'(计算过程|计算步骤|理由|证明|推导|作图|原因|经济含义|适用条件|单位|方法)')


_ACTION31 = re.compile(r'须|需|应|代回|验算|写出|解释|理由|过程|注明|计算|举例|保留|证明|推导')
# Unknown conjunctions are not a licence to merge commands into a sibling.
_EMBEDDED31 = re.compile(r'(?:第'+_LIST30+r'|[前后]'+_N30+r')小?问[ \t]*(?:还|另|仍|再|也|必须|务必|应|须|需|要)')
_UNCLEAR31 = re.compile(r'(?:部分|某些|若干|指定|相应|有关|前几|后几|最后几|个别)(?:小)?问'
                        r'[^，。；、\n]{0,8}(?:均|应|需|须|要|写|说|列|请|注|给|代回|验算|举例|保留)')
_WAIVE31 = re.compile(_WAIVE30.pattern[:-1] + r'|代回(?:检验|验证|核对|复核)|验算|举例)')


def _directed30(prompt,enhanced=True):
    """Remove addressed imperatives before finding the surviving numbered leaves."""
    if (_UNCLEAR31 if enhanced else _UNCLEAR30).search(prompt):
        raise ValueError('小问范围含糊，须核对原题')
    # An exception may follow the instruction (every part ... except X).
    prompt=re.sub(r'(?:各|所有|每一?)(?:小)?问([^。；;，,？！!?\n]+)[，,]\s*除(第'+
                  _LIST30+r'(?:小)?问)(?:以?外|之外)',r'除\2外，其余各问\1',prompt)
    # Standardize selectors on a scratch string only. Keep original wording
    # and stable question identifiers untouched.
    prompt=re.sub(r'((?:[（(]'+_N30+r'[)）]、?\s*){2,})(?=均须|须|应|需)',r'\1问',prompt)
    if enhanced:
        prompt=re.sub(r'最后(?=['+_CN+r'0-9０-９]+小?问)', '后',prompt)
        prompt=re.sub(r'最后小?问', '后一问',prompt)
    found=[]
    masked=list(prompt)
    selector=_TARGET31 if enhanced else _SELECT30
    matches=list(selector.finditer(prompt))
    if enhanced:
        starts={level for m in matches for level in range(m.start(),m.end())}
        if any(m.start() not in starts for m in _EMBEDDED31.finditer(prompt)):
            raise ValueError('分句中另有指定小问，须核对命令范围')
    for m in matches:
        if m['list'] and re.fullmatch(_N30,m['list']) and re.match(r'\s*[：:]',prompt[m.end():]) and _ORDINAL.match(prompt,m.start()):
            continue
        clause=re.match(r'[^。；;？！!?\n]*',prompt[m.end():])[0]
        if enhanced and not _COMMAND31.match(clause):
            # A bare numbered reference can be a dependency, not an instruction.
            if re.match(r'\s*(?:的|所得|所求|所给|中所|中给出)',clause) and not _ACTION31.search(clause):
                continue
            raise ValueError('指定小问后的命令范围不清，请核对分句')
        shared=r'[，,]\s*(?:且|并|而且|同时|另外|此外)?(?:每一?|各|全部|所有)(?:小)?问' if enhanced else r'[，,]\s*(?:每一?|各|全部|所有)(?:小)?问'
        stops=[hit.start() for hit in (selector.search(clause),re.search(shared,clause)) if hit]
        if stops:
            clause=clause[:min(stops)]
        if not clause.strip():
            raise ValueError('小问要求范围不清，须核对原题')
        if enhanced and '分别' in clause and re.search(r'和|与|、|及',clause):
            tasks={name for name,signal in _SIGNALS.items() if re.search(signal,clause)}
            if len(tasks)>1:
                raise ValueError('分别作答要求与小问的对应关系须逐项核对')
        found.append((m,clause))
        end=m.end()+len(clause)
        masked[m.start():end]=' '*(end-m.start())
    return ''.join(masked),found


def _addresses30(match,total,previous):
    if match['rest']:
        if not previous:
            raise ValueError('其余各问范围缺少明确参照')
        selected=set(range(1,total+1))-previous
    elif match['count']:
        n=_number(match['count'])
        if not 1<=n<=total:
            raise ValueError('指定范围越界，须核对小问数量')
        selected=set(range(1,n+1) if match['end']=='前' else range(total-n+1,total+1))
    else:
        spec=match['list'] or match['adjacent']
        selected=set()
        last=None
        for token in re.finditer(_N30,spec):
            n=_number(token[0])
            if not 1<=n<=total:
                raise ValueError('题后范围与实际小问数不符')
            if last and re.search(r'[至到~—～-]',spec[last.end():token.start()]):
                start=_number(last[0])
                if start>n:
                    raise ValueError('范围顺序有误，须核对原件')
                selected.update(range(start,n+1))
            elif n in selected:
                raise ValueError('指定范围重复，请核实')
            selected.add(n)
            last=token
    if match['except'] or match['outside']:
        selected=set(range(1,total+1))-selected
    if not selected:
        raise ValueError('题意没有对应的小问范围')
    return selected


def _scope(prompt,position,count=None,*,location=False,enhanced=True,current=True,latest=False,modern=False,v10=False,v11=False,v12=False):
    """Map a top-level ordinal or circled subpart to an explicit answer leaf."""
    current=current and enhanced
    if current:
        extra=[]
        if modern and latest:
            if v10:
                prompt=sources35.normalize_waivers(prompt)
            prompt,extra=(sources37 if v12 else sources36 if v11 else sources35 if v10 else sources34).split_targets(sources34.prompt_cues(_detach_number(prompt)))
        prompt=sources32.mask_references(prompt)
        if latest:
            prompt=sources33.common(prompt,position,count,_number)
            masked,commands=_directed30(prompt)
            paths=_leaf_positions(masked,True,modern,v10,v11,v12)
            directed=(sources37 if v12 else sources36 if v11 else sources35 if v10 else sources34).directed(masked,paths,extra,_number,_markers) if extra else {}
            if v10 and extra and not any(len(p['path'])>1 for p in paths):
                raise ValueError('指向的子问不存在')
            if paths and any(len(v['path'])>1 for v in paths):
                if len(paths)!=count or not 1<=position<=count:
                    raise ValueError('原题编号层级范围与实际小问数不符')
                if location:
                    leaf=paths[position-1]
                    return ('v8',leaf['group'],*leaf['path'])
                if v10:
                    return sources33.scope(masked,commands,position,paths,_ALL_PARTS,_WAIVE31,
                                           _addresses30,_CIRCLED,local=directed.get(position-1,()),
                                           extra_waivers=(sources35._WAIVER,sources35._TASK_WAIVER))
                body=sources33.scope(masked,commands,position,paths,_ALL_PARTS,_WAIVE31,
                                     _addresses30,_CIRCLED)
                for clause in directed.get(position-1,[]):
                    for pat in (_WAIVE31,sources32._WAIVER):
                        for m in pat.finditer(clause):
                            body=body.replace(m[1],'')
                    body+=' '+clause
                return body
            prompt=sources33.sanitize_markers(prompt,paths,_PART,masked)
        positions=paths if latest else _leaf_positions(prompt)
        if positions and positions[-1]['group']>1:
            subset,n,size=sources32.group_scope(prompt,positions,position,count,_ALL_PARTS)
            if location:
                leaf=positions[position-1]
                return leaf['group'],leaf['parent'],leaf.get('child')
            return _scope(subset,n,size,enhanced=enhanced,current=False)
    base,directed=_directed30(prompt,enhanced)
    # References are dependencies, not sibling headings.
    base=re.sub(r'(?:根据|利用|由|代入|结合|依照|按)\s*第?\s*'+_NUM30+r'\s*(?:小)?问','根据上一问',base)
    ordinal=[(m.start(),_number(m[1])) for m in _ORDINAL.finditer(base)]
    outer=[(m.start(),next(_markers(m[0]))) for m in _PART.finditer(base) if m[1] is not None]
    if ordinal:
        outer=ordinal
    nested=bool(outer and re.search('['+_CIRCLED+']',base[outer[0][0]:]))
    if not directed and not nested:
        return None if location else _scope29(base,position)
    headers=outer if nested else _numbered_spans(base)
    total=len(headers) if headers else count
    if not total or headers and [n for _,n in headers]!=list(range(1,total+1)):
        raise ValueError('原题编号范围不连续，须核对指定小问')
    leaves=[]
    head=base[:headers[0][0]] if headers else base
    for i,(start,num) in enumerate(headers):
        end=headers[i+1][0] if i+1<len(headers) else len(base)
        local=base[start:end]
        # Tail commands such as “各小问均须注明单位” apply to all leaves.
        shared=_ALL_PARTS.search(local) if i==len(headers)-1 else None
        if shared:
            head+=' '+local[shared.start():]
            local=local[:shared.start()]
        children=list(re.finditer('['+_CIRCLED+']',local)) if nested else []
        if not children:
            leaves.append((num,None,local))
            continue
        for k,m in enumerate(children,1):
            if k!=_CIRCLED.index(m[0])+1:
                raise ValueError('嵌套小问范围不连续，请核对层级')
            right=children[k].start() if k<len(children) else len(local)
            leaves.append((num,k,local[:children[0].start()]+' '+local[m.end():right]))
    if not leaves:
        leaves=[(n,None,'') for n in range(1,total+1)]
    if (count and len(leaves)!=count) or not 1<=position<=len(leaves):
        raise ValueError('小问层级范围与作答区不符，每个末级小问须独立映射')
    parent,child,body=leaves[position-1]
    if location:
        return (parent,child) if nested else None
    clauses=[]
    selected=set()
    addressed=set()
    for match,clause in directed:
        selected=_addresses30(match,total,addressed if enhanced else selected)
        addressed.update(selected)
        if match['child']:
            kids={_CIRCLED.index(c)+1 for c in match['child'] if c!='、'}
            if not kids or any(not kids<={j for n,j,_ in leaves if n==i} for i in selected):
                raise ValueError('指定子问范围不明确，须核对原件')
            if child not in kids:
                continue
        if parent in selected:
            clauses.append(clause)
    # Explicit waivers override inherited instructions only, never erase a
    # separate affirmative requirement in the body of this question.
    for clause in clauses:
        if current:
            for waiver in sources32._WAIVER.finditer(clause):
                head=head.replace(waiver[1],'')
        for waiver in (_WAIVE31 if enhanced else _WAIVE30).finditer(clause):
            head=head.replace(waiver[1],'')
    return ' '.join([head,body,*clauses])


def _prompt30(q):
    # Formula variables are not headings. Collect instructions represented
    # as list entries and nested prose without reading answer choices.
    prose=[]
    for block in _walk(q['prompt']):
        if block.get('type')=='list':
            prose.extend(block['items'])
        elif block.get('type')=='paragraph':
            prose.append(_answer_text(block))
        elif block.get('type')=='heading':
            prose.append(block.get('text',''))
    return '\n'.join(prose)


def _answer_leaves(text,expected):
    """Keep the source's own parent/child ordinals in quoted solutions."""
    if expected[0]=='v8':
        nodes=_leaf_positions(text,True)
        return sources33.answer_paths(nodes,expected)
    if len(expected)==3:
        spans=_leaf_positions(text)
        if spans and spans[-1]['group']>1:
            return [(m['offset'],(m['group'],m['parent'],m.get('child'))) for m in spans]
        return [(offset,(expected[0],*at)) for offset,at in _answer_leaves(text,expected[1:])]
    markers=[]
    parent=expected[0]
    for match in _PART.finditer(text):
        if match[1] is None:
            at=(parent,_CIRCLED.index(match[0])+1)
        else:
            parent=next(_markers(match[0]))
            at=(parent,None)
        # “（2）①” is one label, not two separate solutions.
        if markers and markers[-1][1]==(parent,None) and at[1] is not None:
            start=markers[-1][0]
            if _PART.sub('',text[start:match.start()]).strip('：:、 \t')=='':
                markers[-1]=(start,at)
                continue
        markers.append((match.start(),at))
    return markers


def part_obligations(q,part,position,*,scoped=True,strict=True,enhanced=True,current=True,latest=True,modern=True,v10=True,v11=True,v12=True):
    """Use an ordinal scope where available; avoid copying a sibling's instructions."""
    current=current and enhanced and strict and scoped
    if scoped:
        prompt=_prompt30(q)
        if current:
            prompt=sources32.normalized(prompt)
            if modern and latest and v10:
                prompt=sources35.normalize_waivers(prompt)
    else:
        prompt='\n'.join(_answer_text(b) for b in q['prompt'])
    if len(q['parts'])>1 and scoped:
        prompt=_scope(prompt,position,len(q['parts']),enhanced=enhanced,current=current,latest=latest,modern=modern,v10=v10,v11=v11,v12=v12) if strict else _scope29(prompt,position)
    elif len(q['parts'])>1:
        markers=_old_spans(prompt)
        prompt=' '.join(prompt[left:(markers[i+1][0] if i+1<len(markers) else None)]
                        for i,(left,no) in enumerate(markers) if no==position)
    if scoped:
        # An explicit waiver (e.g. 不要求写出计算过程) removes only this
        # occurrence, not a separate demand for the same element elsewhere.
        if current:
            if modern and latest and v10:
                prompt=sources35._TASK_WAIVER.sub('',sources35.remove_waived_precision(prompt))
            prompt=sources32._WAIVER.sub('',prompt)
        if strict:
            prompt=(_WAIVE31 if enhanced else _WAIVE30).sub('',prompt)
        prompt=re.sub(r'(?:无需|不必|不用|无须|不要求|可省略)(?:给出|说明|写出|列出)?'
                      r'(?:计算过程|计算步骤|理由|证明|推导|作图|原因|经济含义|适用条件)', '',prompt)
        prompt=re.sub(r'\s+',' ',prompt)
    cue=' '.join([prompt,part.get('label','')]+[f.get('label','') for f in part['fields']])
    needed={name for name,pattern in _SIGNALS.items() if re.search(pattern,cue,re.I)}
    if scoped:
        extra={'condition':r'列出前提|说明条件|列明条件|指出前提|适用范围',
               'unit':r'(?:注明|写出|标出|标明|保留)(?:结果的?)?单位',
               'check':r'代回(?:检验|验证|核对|复核)|验算',
               'calculation':r'列出算式|列出步骤|写出计算式|写出.*?计算过程|列出.*?计算过程|计算依据',
               'method':r'说明方法|给出方法|写出方法',
               'cases':r'分情形|按.*?分类|讨论.*?取值',
               'reason':r'说明理由|写出依据|给出原因|阐明理由',
               'interpretation':r'说明.*?含义|解释.*?意义',
               'comparison':r'比较.*?异同'}
        if strict and enhanced:
            extra.update(example=r'举例|举出.*?例子|给出.*?实例|举一例',
                         calculation=extra['calculation']+r'|写出过程|列出过程|写出步骤',
                         precision=r'保留(?:到|至)?\s*['+_CN+r'0-9０-９]+\s*位(?:小数|有效数字)|精确到',
                         check=extra['check']+r'|代入(?:原式|原方程)(?:检验|验证|核对)|回代检验',
                         cases=extra['cases']+r'|(?:讨论|分析).*?取不同值')
        if current and latest and modern:
            # 按照分类统计法 is a named method. No case split is implied.
            extra['cases']=extra['cases'].replace(r'按.*?分类',r'按[^。；，\n]{0,24}?分类(?![\u4e00-\u9fff]{0,5}法)')
            if v10:
                for key,pattern in sources35.EXTRA.items():
                    extra[key]='(?:'+extra[key]+')|(?:'+pattern+')'
            for key,pattern in sources34.EXTRA.items():
                extra[key]='(?:'+extra.get(key, _SIGNALS.get(key,'(?!)'))+')|(?:'+pattern+')'
        if current:
            instructions=sources34.obligation_cues(cue) if modern and latest else cue
            needed.update(sources32.cues(instructions,[*_SIGNALS.values(),*extra.values(),*sources32._EXTRA.values()]))
        for key,pattern in extra.items():
            signal=sources34.method_cues(cue) if modern and latest and key=='method' else cue
            if re.search(pattern,signal,re.I):
                needed.add(key)
    if any(f.get('kind')=='journal' for f in part['fields']):
        needed.add('entry')
    return needed|{'result'}


def _precision_issue(quote,spec,v10,row,blocks,v11=False,v12=False):
    if not v10:
        return sources34.format_issue(quote,spec)
    end=row['conclusion']
    conclusion=end.get('quote') or coverage29.flatten(blocks[end['block']])
    return (sources37 if v12 else sources36 if v11 else sources35).format_issue(quote,spec,conclusion)


def _requirements(q,part,position,row,blocks,scoped,strict=True,leaf=None,enhanced=True,current=True,latest=True,modern=False,v10=False,v11=False,v12=False):
    names=_NAMES35 if v10 else _NAMES
    errors=[]
    current=current and enhanced and strict and scoped
    req=row.get('requirements')
    if not _text(row.get('reviewNote')) or row.get('reviewedDigest')!=part_fingerprint(q,part,row):
        errors.append('题意、答案或证据变化，须重新逐问复核并记录依据')
    if not isinstance(req,dict) or not req or set(req)-set(_NAMES):
        return errors+['缺少有效回答要素 requirements']
    try:
        needed=part_obligations(q,part,position,scoped=scoped,strict=strict,enhanced=enhanced,current=current,latest=latest,modern=modern,v10=v10,v11=v11,v12=v12)
    except ValueError as e:
        return errors+[str(e)]
    if v12:
        text=_prompt30(q)
        n=len(q['parts'])
        # A single, unnumbered instruction may be fulfilled by several
        # distinct UI parts. Its original-page keys are checked in _pages.
        if n==1 or leaf or _numbered_spans(text) or len(part['fields'])>1:
            scoped_text=_scope(text,position,n,latest=True,modern=True,v10=True,v11=True,v12=True)
            keys=sources37.outputs(scoped_text)
            keys=list(dict.fromkeys(keys+sources37.field_keys(part['fields'])))
            if keys:
                end=row['conclusion']
                text=end.get('quote') or coverage29.flatten(blocks[end['block']])
                msg=sources37.result_issue(keys,text,sources34.precision(scoped_text,_number),units='unit' in needed)
                if msg:
                    errors.append(msg)
                if 'calculation' in needed and 'calculation' in req:
                    calc=req['calculation']
                    proof=calc.get('quote') or coverage29.flatten(blocks[calc['block']])
                    problem=sources37.process_issue(keys,proof)
                    if problem:
                        errors.append(problem)
    for missing in sorted(needed-set(req)):
        errors.append('缺少题意要求的'+names[missing]+'证据')
    if req.get('result')!=row.get('conclusion'):
        errors.append('逐问复核的结论与展示结论不一致')
    for name,binding in req.items():
        if name=='result':
            continue
        probe={'conclusion':binding,'blocks':row['blocks']}
        error=_conclusion(probe,blocks,position,{},True,len(q['parts'])>1,scoped,leaf)
        if error:
            errors.append(names[name]+'：'+error)
            continue
        block=blocks[binding['block']]
        quote=binding.get('quote','')
        if modern:
            issue=sources34.evidence_issue(name,quote or coverage29.flatten(block))
            if issue:
                errors.append(names[name]+issue)
        if current and latest and name=='calculation' and block['type']=='paragraph':
            if re.fullmatch(r'(?:答案|结果|计算结果|计算过程)?(?:为|是|[:：])?[-+]?\d+(?:\.\d+)?(?:%|元|万元|件|千克|人)?[。.]?',
                            re.sub(r'\s+','',_PART.sub('',quote))):
                errors.append('计算过程不能只给出最终数值')
        if current and name in ('check','example','counterexample','precision'):
            prompt=_prompt30(q)
            if name=='precision' and len(q['parts'])>1:
                prompt=_scope(prompt,position,len(q['parts']),latest=latest,modern=modern,v10=v10,v11=v11,v12=v12)
            spec=sources34.precision(prompt,_number) if modern and name=='precision' else {}
            if spec:
                message=_precision_issue(quote or coverage29.flatten(block),spec,v10,row,blocks,v11,v12)
            else:
                message=sources32.evidence(name,quote or coverage29.flatten(block),
                                           binding==row['conclusion'],prompt,_number)
            if message:
                errors.append(names[name]+message)
        if scoped and block['type']=='paragraph':
            words=re.sub(r'[\W_]+','',_PART.sub('',quote))
            if re.fullmatch(r'(?:略|同上|见上文|见解析|如图|略去|待补|未给出|以下略|详见原文|计算略|计算过程略|理由略|证明略|略证|推导略|解答略|过程略|待补充|略去计算过程|无)',words):
                errors.append(names[name]+'不能使用占位语')
        if scoped and enhanced and strict and name in ('check','example') and (
                binding==row['conclusion'] or (block['type']=='paragraph' and
                re.fullmatch(r'(?:代回|验算|代回验证|验证|举例)(?:略|可知|成立|见上)?',words))):
            errors.append(names[name]+'须单独定位至可复核的实际步骤或实例')
        if name=='diagram' and block['type'] not in ('diagram','image'):
            errors.append('作图要素须指向实际图形')
        if scoped and name in ('reason','proof') and block['type'] not in ('paragraph','math','details','list','table','matrix'):
            errors.append(names[name]+'需有可读推理，图形另列')
        if name in ('reason','proof','material','interpretation','cases','comparison','condition','method'):
            text=re.sub(r'[\W_]+','',_PART.sub('',quote))
            if block['type']=='paragraph' and (len(text)<3 or text in ('不能确定','无法判断','不成立','不知道','不可以','是正确的','见解析','见上文')):
                errors.append(names[name]+'不能只重复是非判断或使用占位语')
            if block['type']=='paragraph' and name in ('reason','proof') and quote==row['conclusion'].get('quote'):
                errors.append(names[name]+'须单独定位至可核对的推理片段')
    return errors


def _parts(solution_map, questions, sources, result, issue, advanced):
    if not isinstance(solution_map, dict):
        issue('逐问解析映射 partSolutions 必须为对象')
        return
    if set(solution_map) - set(questions):
        issue('逐问解析中有未知题目')
    for qid, q in questions.items():
        records = solution_map.get(qid, {})
        if not isinstance(records, dict):
            issue(qid + ' 逐问解析格式错误', qid)
            continue
        expected = {p['id'] for p in q['parts']}
        answer = q['answer']
        blocks = answer.get('blocks', [])
        if not expected or set(records) - expected:
            issue(qid + ' 有未知小问或缺少小问', qid)
        labels = set()
        used = set()
        claims = {}
        for part_no, part in enumerate(q['parts'],1):
            pid=part['id']
            prefix = f'{qid}/{pid} '
            row = records.get(pid)
            if not isinstance(row, dict):
                issue(prefix + '缺少逐问解析映射', qid)
                continue
            status = row.get('status')
            if status in ('pending', 'missing'):
                issue(prefix + ('待核对 ' + row['reason'] if _text(row.get('reason')) else '缺少待核原因'), qid)
                continue
            if status != 'ready':
                issue(prefix + '解析状态无效', qid)
                continue
            indices = row.get('blocks')
            if not (isinstance(indices, list) and indices and
                    all(type(n) is int and 0 <= n < len(blocks) and _content(blocks[n]) for n in indices)
                    and len(indices) == len(set(indices))):
                issue(prefix + '需绑定非空解答块，核对索引及内容', qid)
                continue
            origin, refs = row.get('provenance'), row.get('sourceRefs', [])
            if origin not in ('original', 'teacher', 'ai', 'unconfirmed'):
                issue(prefix + '答案身份缺失或无效', qid)
                continue
            if (not isinstance(refs, list) or (origin != 'ai' and not refs) or
                any(not isinstance(r, dict) or r.get('sourceId') not in sources or
                    not _text(r.get('locator')) for r in refs)):
                issue(prefix + '缺少有效答案出处', qid)
                continue
            if origin in ('original', 'teacher') and any(
                    r not in answer.get('sourceRefs', []) for r in refs):
                issue(prefix + '答案出处不在本题来源中', qid)
                continue
            leaf=None
            v12=result['profile']=='3.7'
            v11=result['profile'] in ('3.6','3.7')
            v10=result['profile'] in ('3.5','3.6','3.7')
            modern=result['profile'] in ('3.4','3.5','3.6','3.7')
            latest=result['profile'] in ('3.3','3.4','3.5','3.6','3.7')
            current=result['profile'] in ('3.2','3.3','3.4','3.5','3.6','3.7')
            enhanced=result['profile'] in ('3.1','3.2','3.3','3.4','3.5','3.6','3.7')
            strict=result['profile'] in ('3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7')
            scoped=result['profile'] in ('2.9','3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7')
            if strict and len(expected)>1:
                try:
                    leaf=_scope(_prompt30(q),part_no,len(q['parts']),location=True,enhanced=enhanced,current=current,latest=latest,modern=modern,v10=v10,v11=v11,v12=v12)
                except ValueError as exc:
                    issue(prefix+str(exc),qid)
                    continue
            problem = _conclusion(row,blocks,part_no,claims,advanced,len(expected)>1,scoped,leaf)
            if problem:
                issue(prefix + problem,qid)
                continue
            if scoped or result['profile']=='2.8':
                problems=_requirements(q,part,part_no,row,blocks,scoped,strict=strict,leaf=leaf,enhanced=enhanced,current=current,latest=latest,modern=modern,v10=v10,v11=v11,v12=v12)
                if problems:
                    for msg in problems:
                        issue(prefix+msg,qid)
                    continue
                result['requirements']+=len(row['requirements'])
            labels.add(origin)
            used.update(indices)
            result['verifiedParts'] += 1
        if labels and labels != {answer.get('provenance')} and answer.get('provenance') != 'unconfirmed':
            issue(qid + ' 整题标注与逐问来源不一致，混合答案不能标为统一来源', qid)
        if answer.get('status') != 'ready':
            issue(qid + ' 整题解答未就绪', qid)
        elif any(i not in used and _content(block) for i, block in enumerate(blocks)):
            issue(qid + ' 存在未归属到小问的解答块', qid)


def _pages(course, inventory, questions, sources, scans, result, issue, advanced):
    content = {s['id']:s['blocks'] for c in course['chapters'] for s in c['sections']}
    for qid,q in questions.items():
        content[qid] = q.get('prompt',[])+q.get('answer',{}).get('blocks',[])
    for target,blocks in content.items():
        for block in _walk(blocks):
            if block.get('type')=='diagram' and not valid_diagram(block):
                issue(target+' 图形坐标或线段无效',target if target in questions else None)
    items = {r['id']: r for r in inventory['items']}
    target_ids = {r['sourceItemId']: r['targets'] for r in course['coverage'] if r.get('status') == 'covered'}
    seen, accounted, mapped = set(), set(), set()
    reference_only = {r['sourceItemId'] for r in course.get('learningMap', [])
                      if r.get('disposition') == 'reference-only'}
    required = {r['sourceId'] for r in inventory['items'] if r['id'] not in reference_only}
    required.update(course.get('organization', {}).get('primarySourceIds', []))
    required.update(r['sourceId'] for r in course.get('taskContract', {}).get('sourceUses', [])
                    if r['usage'] != 'reference')
    if not isinstance(scans, list) or not scans:
        issue('缺少原页独立观察 pageEvidence')
        return
    audit=coverage29.Verifier(course) if result['profile'] in ('2.9','3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7') else None
    strict=result['profile'] in ('3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7')
    contextual=result['profile'] in ('3.1','3.2','3.3','3.4','3.5','3.6','3.7')
    names=_NAMES35 if result['profile'] in ('3.5','3.6','3.7') else _NAMES
    checked_visuals=set()
    for ev in scans:
        sid = ev['sourceId']
        if sid not in sources or sid in seen:
            issue('原页来源重复或未知')
            continue
        seen.add(sid)
        src = sources[sid]
        if ev['sha256'] != src.get('sha256') or not re.fullmatch('[0-9a-f]{64}', ev['sha256']):
            issue(sid + ' 原件摘要与来源不一致', source=sid)
        if result['profile']=='3.7' and ev.get('scanVersion')!=12:
            issue(sid+' 3.7 需用版本 12 重新扫描条件、跨页、选做与逐项结果',source=sid)
            continue
        elif result['profile']=='3.6' and ev.get('scanVersion')!=11:
            issue(sid+' 3.6 需用版本 11 从原页重新扫描教学条件、量级、跨页与分问要求',source=sid)
            continue
        elif result['profile']=='3.5' and ev.get('scanVersion')!=10:
            issue(sid+' 3.5 需用版本 10 从原页重新扫描条件、跨页数据和逐问要求',source=sid)
            continue
        elif result['profile']=='3.4' and ev.get('scanVersion')!=9:
            issue(sid+' 3.4 需用版本 9 从原页重新扫描教学排除、续问和精度',source=sid)
            continue
        elif result['profile']=='3.3' and ev.get('scanVersion')!=8:
            issue(sid+' 3.3 需用版本 8 从原页重新扫描排除项、续题与逐问要求',source=sid)
            continue
        elif result['profile']=='3.2' and ev.get('scanVersion')!=7:
            issue(sid+' 3.2 需用版本 7 从原页重新扫描排除项与分组小问',source=sid)
            continue
        elif result['profile']=='3.1' and ev.get('scanVersion')!=6:
            issue(sid+' 3.1 需用版本 6 从原件重新扫描各处原句、跨页接续及版面',source=sid)
            continue
        elif not contextual and strict and ev.get('scanVersion')!=5:
            issue(sid+' 3.0 需用版本 5 从原件重新扫描数学符号及图表',source=sid)
        elif result['profile']=='2.9' and ev.get('scanVersion')!=4:
            issue(sid+' 2.9 需从原件重新扫描每个原段和字句',source=sid)
        elif result['profile']=='2.8' and ev.get('scanVersion')!=3:
            issue(sid+' 2.8 需从原件重新扫描每个原段',source=sid)
        elif (advanced or 'scanVersion' in ev) and ev.get('scanVersion') not in (2,3,4,5,6,7,8,9,10,11,12):
            issue(sid+' 需从原页重新扫描以核查无编号段落和图表',source=sid)
        if _scan_digest(ev) != ev['scanDigest']:
            issue(sid + ' 原页观察或候选清单已改动，请从原页重新扫描', source=sid)
        count, first = ev['count'], ev['first']
        if (type(count) is not int or type(first) is not int or first < 1 or count < 1 or
                count != len(ev['pages']) or any(p['page'] != i for i, p in enumerate(ev['pages'], first))):
            issue(sid + ' 缺页、页序或范围异常', source=sid)
        by_page = {}
        for p in ev['pages']:
            label = f"{sid} 第{p['page']}页 "
            result['pages'] += 1
            ids = p.get('itemIds')
            if (not isinstance(ids, list) or any(not _text(i) or items.get(i, {}).get('sourceId') != sid for i in ids)
                    or len(ids) != len(set(ids))):
                issue(label + '条目归属无效', source=sid)
                ids = []
            reason = p.get('checkedReason')
            if not ids and not _text(reason):
                issue(label + '缺少清单映射或非教学页核对说明', source=sid)
            if p.get('uncertain') or p['state'] != 'readable' and not _text(reason):
                issue(label + '提取不清晰，需回看原页', source=sid)
            by_page[p['page']] = set(ids)
            accounted.update(ids)
        if result['profile'] in ('2.8','2.9','3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7'):
            if contextual:
                import boundary31
                audit.order.clear()
                boundary31.check(ev,result,issue)
            if result['profile'] in ('3.2','3.3','3.4','3.5','3.6','3.7'):
                sources32.exclusion_check(ev,result,issue,exclusion_fingerprint)
                if result['profile'] in ('3.3','3.4','3.5','3.6','3.7'):
                    for p in ev['paragraphs']:
                        if p.get('excludedReason'):
                            reason=(sources34 if result['profile'] in ('3.4','3.5','3.6','3.7') else sources33).exclusion_issue(p)
                            if reason:
                                issue(f"{sid} 第{p['page']}页第{p['line']}行 排除疑问 "+reason,source=sid)
            _paragraphs(ev,content,target_ids,by_page,result,issue,audit)
        if strict:
            import visual30
            visual30.check(ev,by_page,target_ids,content,checked_visuals,result,issue)
        illustrated = set()
        for frag in ev.get('fragments',[]):
            result['fragments'] += 1
            label = f"{sid} 第{frag['page']}页 第{frag['line']}行 {frag['kind']} "
            iid = frag.get('sourceItemId')
            if not iid and _text(frag.get('excludedReason')):
                result['excludedFragments'] += 1
                continue
            if not advanced and not iid:
                # Historical scans do not have a fragment-to-item contract.
                continue
            if iid not in by_page.get(frag['page'],set()) or iid not in target_ids:
                issue(label+'需关联同页清单条目',source=sid)
                continue
            kind = frag['kind']
            if kind in ('图','表','图表') and not strict:
                wanted = {'image','diagram','table'}-({'table'} if kind=='图' else {'diagram'} if kind=='表' else set())
                # Count a shared coverage target once, even if the inventory
                # uses several source IDs for its individual figures.
                matches = [(t,n) for t in target_ids[iid]
                           for n,b in enumerate(_walk(content.get(t,[])))
                           if b.get('type') in wanted and _content(b)]
                fresh = next((key for key in matches if key not in illustrated),None)
                if not matches:
                    issue(label+'缺少图形或表格内容',source=sid)
                elif fresh is not None:
                    illustrated.add(fresh)
                elif advanced and not _text(frag.get('sharedReason')):
                    issue(label+'图表数量不足，合图或原件复用须逐项核实并说明',source=sid)
        confirmed={}
        if contextual:
            for row in ev['boundaries']:
                if 'candidate' in row and row.get('separate') is not True:
                    key=row['candidate']
                    confirmed[key]=max(confirmed.get(key,0),row['to'][0])
        for ordinal,candidate in enumerate(ev['candidates']):
            result['candidates'] += 1
            label = f"{sid} 第{candidate['page']}页 {candidate['label']} "
            iid, qid = candidate.get('sourceItemId'), candidate.get('questionId')
            if not iid and not qid and _text(candidate.get('excludedReason')):
                result['excluded'] += 1
                continue
            if result['profile'] in ('3.2','3.3','3.4','3.5','3.6','3.7'):
                result['sourceLeaves']+=len(candidate['leaves'])
            if candidate['warnings'] and not _text(candidate.get('checkedReason')):
                issue(label + ' '.join(candidate['warnings']), source=sid)
            start,end = candidate['page'], candidate['lastPage']
            if contextual:
                end=max(confirmed.get(ordinal,0),candidate['lastCertainPage'])
            if not (type(start) is type(end) is int and first<=start<=end<first+len(ev['pages'])):
                issue(label+'原页范围不正确',source=sid)
                continue
            for n in range(start+1,end):
                if iid not in by_page.get(n,set()):
                    issue(label+f'跨页材料未关联到第{n}页',qid,sid)
            if iid not in by_page.get(end,set()) and end>start:
                issue(label+f'续题未关联到第{end}页',qid,sid)
            if (iid not in by_page.get(candidate['page'], set()) or
                    iid not in by_page.get(end, set()) or
                    not _text(qid) or qid not in target_ids.get(iid, []) or qid not in questions):
                issue(label + '未映射到同源清单、原题及跨页小问', source=sid)
                continue
            if (iid, qid) in mapped and not _text(candidate.get('checkedReason')):
                issue(label + '多个原页题号指向同一题，需复核', qid)
            mapped.add((iid, qid))
            q = questions[qid]
            actual = {p['id'] for p in q['parts']}
            expected = set(items[iid].get('expectedParts', []))
            if not actual or actual != expected or len(candidate['parts']) > len(expected):
                issue(label + '原页小问与本题或条目不符', qid)
            if result['profile'] in ('3.2','3.3','3.4','3.5','3.6','3.7'):
                leaves=candidate['leaves']
                if candidate.get('instructionRisk') and result['profile'] in ('3.3','3.4','3.5','3.6','3.7'):
                    if not (result['profile']=='3.7' and sources37.checked_selection(candidate,_number,_prompt30(q))):
                        issue(label+'原题指令与小问对应不明确，须逐问核对题后要求及选做数量',qid,sid)
                ids=[p['id'] for p in q['parts']]
                complex_path=any(m['group']>1 or 'child' in m for m in leaves)
                if (complex_path or 'leafIds' in candidate) and (candidate.get('leafIds')!=ids
                        or not coverage29.explanation(candidate.get('checkedReason'))):
                    issue(label+'分组或嵌套小问须用 leafIds 顺序对齐并记录复核依据',qid,sid)
                elif leaves and (len(leaves)!=len(ids) or ids!=items[iid]['expectedParts']):
                    issue(label+'原文末级小问数或顺序与作答区不符',qid,sid)
                else:
                    result['mappedLeaves']+=len(leaves)
                    result['mappedCandidates']+=1
                    if result['profile']=='3.7' and not leaves and candidate.get('outputKeys'):
                        # An unnumbered list of requested outputs may have been
                        # authored as several UI parts, all of which are required.
                        joined=[]
                        calculations=[]
                        for part_id in ids:
                            binding=course['partSolutions'][qid][part_id].get('conclusion') or {}
                            calc=course['partSolutions'][qid][part_id].get('requirements',{}).get('calculation',{})
                            if 'block' in calc:
                                calculations.append(calc.get('quote') or coverage29.flatten(q['answer']['blocks'][calc['block']]))
                            if 'block' in binding:
                                joined.append(binding.get('quote') or coverage29.flatten(q['answer']['blocks'][binding['block']]))
                        msg=sources37.result_issue(candidate['outputKeys'],'。'.join(joined),candidate,
                                                   units='unit' in candidate['requirements'])
                        if not msg and 'calculation' in candidate['requirements']:
                            msg=sources37.process_issue(candidate['outputKeys'],'。'.join(calculations))
                        if msg:
                            issue(label+' '+msg,qid,sid)
                    for part_id,leaf in zip(ids,leaves or [candidate]*len(ids)):
                        requirements=course['partSolutions'].get(qid,{}).get(part_id,{}).get('requirements',{})
                        if result['profile']=='3.7' and leaves and leaf.get('outputKeys') and 'result' in requirements:
                            binding=requirements.get('result') or {}
                            text=binding.get('quote') or coverage29.flatten(q['answer']['blocks'][binding['block']])
                            msg=sources37.result_issue(leaf['outputKeys'],text,leaf,units='unit' in leaf['requirements'])
                            if not msg and 'calculation' in leaf['requirements'] and 'calculation' in requirements:
                                calc=requirements['calculation']
                                evidence=calc.get('quote') or coverage29.flatten(q['answer']['blocks'][calc['block']])
                                msg=sources37.process_issue(leaf['outputKeys'],evidence)
                            if msg:
                                issue(label+part_id+' '+msg,qid,sid)
                        if result['profile'] in ('3.4','3.5','3.6','3.7') and 'precision' in requirements:
                            binding=requirements['precision']
                            quote=binding.get('quote') or coverage29.flatten(q['answer']['blocks'][binding['block']])
                            msg=_precision_issue(quote,leaf,result['profile'] in ('3.5','3.6','3.7'),course['partSolutions'][qid][part_id],q['answer']['blocks'],result['profile'] in ('3.6','3.7'),result['profile']=='3.7')
                            if msg:
                                issue(label+part_id+' 原页精度要求'+msg,qid,sid)
                        elif result['profile']=='3.3' and 'decimalPlaces' in leaf and 'precision' in requirements:
                            binding=requirements['precision']
                            quote=binding.get('quote') or coverage29.flatten(q['answer']['blocks'][binding['block']])
                            msg=sources32.evidence('precision',quote,False,'保留'+str(leaf['decimalPlaces'])+'位小数',_number)
                            if msg:
                                issue(label+part_id+' 原页精度要求'+msg,qid,sid)
                        for missing in sorted(set(leaf['requirements'])-set(requirements)):
                            issue(label+part_id+' 原页指令缺少'+names[missing]+'证据',qid,sid)
            if not any(r.get('sourceId') == sid for r in q.get('sourceRefs', [])):
                issue(label + '题目来源与原页不符', qid)
    for sid in sorted(required - seen):
        issue(sid + ' 缺少原件独立观察', source=sid)
    for iid in sorted(set(items) - accounted - reference_only):
        issue(iid + ' 清单未映射到原页', source=items[iid]['sourceId'])
    for iid, item in items.items():
        if iid in reference_only or not item.get('expectedParts'):
            continue
        # Even unnumbered items must keep all subquestions on the same parent.
        expected = set(item['expectedParts'])
        if not any(qid in questions and expected == {p['id'] for p in questions[qid]['parts']}
                   for qid in target_ids.get(iid, [])):
            issue(iid + ' 各小问没有对应到同一完整父题', source=item['sourceId'])


def report_integrity(course, inventory):
    """Check only configured evidence. Legacy courses never gain an unearned pass."""
    result = {'status': 'not-configured', 'pages': 0, 'candidates': 0, 'excluded': 0, 'parts': 0,
              'verifiedParts': 0, 'fragments':0, 'excludedFragments':0, 'errors': [], 'issues': [],
              'note': '原页识别和逐问映射不代替原页阅读或解答语义审校。'}
    def issue(message, qid=None, source=None):
        result['errors'].append('sourceIntegrity: ' + message)
        result['issues'].append({'message': message, 'questionId': qid, 'sourceId': source})
    try:
        questions = {q['id']: q for q in course.get('questions', [])}
        sources = {s['id']: s for s in course.get('sources', [])}
        result['parts'] = sum(len(q.get('parts', [])) for q in questions.values())
        if not ('sourceIntegrity' in course or 'partSolutions' in course or 'pageEvidence' in inventory):
            return result
        setting = course.get('sourceIntegrity', {})
        advanced = isinstance(setting,dict) and setting.get('profile') in ('2.7','2.8','2.9','3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7')
        result['profile'] = setting['profile'] if advanced else '2.6'
        if result['profile'] in ('2.8','2.9','3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7'):
            result.update(paragraphs=0,mappedParagraphs=0,excludedParagraphs=0,requirements=0,
                          note='已核查段落去向和逐问回答要素的绑定。语义、图像与学科正确性仍须对读。')
        if result['profile'] in ('2.9','3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7'):
            result.update(sentences=0,locatedSentences=0,reviewedParaphrases=0,
                          note='逐句定位与要素校验只检查可追溯依据。条件等价性、图表和学科结论仍须对读。')
        if result['profile'] in ('3.0','3.1','3.2','3.3','3.4','3.5','3.6','3.7'):
            result.update(visuals=0,verifiedVisuals=0,manualVisuals=0)
        if result['profile'] in ('3.2','3.3','3.4','3.5','3.6','3.7'):
            result.update(highRiskExclusions=0,reviewedExclusions=0,excludedSentences=0,
                          sourceLeaves=0,mappedLeaves=0,mappedCandidates=0)
        if not isinstance(setting, dict) or set(setting) != ({'required','profile'} if advanced else {'required'}) or setting['required'] is not True:
            issue('新制资料需要 sourceIntegrity.required 为 true')
        _parts(course.get('partSolutions', {}), questions, sources, result, issue, advanced)
        _pages(course, inventory, questions, sources, inventory.get('pageEvidence'), result, issue, advanced)
    except (KeyError, IndexError, ValueError, TypeError, AttributeError, RecursionError) as exc:
        issue('新校验输入无效，请核对原页清单与定位字段（'+type(exc).__name__+'）')
    result['status'] = 'fail' if result['errors'] else 'pass'
    return result


if __name__ == '__main__':
    main()
