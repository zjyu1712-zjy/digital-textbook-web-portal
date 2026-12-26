"""Source-first checks. A page digest or a part binding does not prove meaning."""
import argparse
import hashlib
import math
import json
from pathlib import Path
import re
import unicodedata


def _sha(raw):
    return hashlib.sha256(raw).hexdigest()


def _text(value):
    return isinstance(value, str) and bool(value.strip())


def _digest(value):
    return _sha(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode())


# Only line starts identify parent questions. Keep original text private.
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
    return _digest(data)


def scan_pages(source_id, raw, original=None, *, first=1, count=None, numbered=False):
    """Read UTF-8 text with form-feed page separators, without access to course data."""
    if not _text(source_id) or first < 1 or (count is not None and count < 1):
        raise ValueError('positive first page and page count required')
    text = raw.decode('utf-8-sig').replace('\r\n', '\n').replace('\r', '\n')
    if text.endswith('\f'):
        text = text[:-1]
    pages, candidates, fragments = [], [], []
    current = None
    prior = {}
    for page, body in enumerate(text.split('\f'), first):
        state = 'readable' if body.strip() and '\ufffd' not in body else 'pending'
        pages.append({'page': page, 'sha256': _sha(body.encode()), 'state': state, 'itemIds': []})
        for line_no, line in enumerate(body.splitlines(), 1):
            # Keep circled part markers intact while normalizing the heading.
            heading = unicodedata.normalize('NFKC', line)
            hit = _HEAD.match(heading) or (numbered and _PLAIN.match(heading))
            unnumbered = _UNNUMBERED.match(heading) if not hit else None
            frag = _FRAGMENT.match(heading)
            if hit or unnumbered:
                stem, number = hit.groups() if hit else (unnumbered[1], '')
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
                candidates.append(current)
            elif _STOP.match(line):
                current = None
            if frag:
                fragments.append({'page':page, 'line':line_no, 'kind':frag[1]})
            if current is not None:
                if _CONT.match(heading) or (frag and frag[1] in ('图','图表','表')):
                    current['lastPage'] = page
                ordinals = (_number(m[1]) for m in _ORDINAL.finditer(line))
                for part in (*_markers(line), *ordinals):
                    if part not in current['parts']:
                        current['parts'].append(part)
                        if part != len(current['parts']):
                            current['warnings'].append('小问序号需核对')
                    current['lastPage'] = page
    ev = {'scanVersion':2,'fragments':fragments,'sourceId': source_id, 'sha256': _sha(raw if original is None else original),
          'first': first, 'count': len(pages) if count is None else count, 'pages': pages, 'candidates': candidates}
    ev['scanDigest'] = _scan_digest(ev)
    return ev


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--source-id', required=True)
    ap.add_argument('--text', type=Path, required=True, help='UTF-8 text with form-feed page separators')
    ap.add_argument('--original', type=Path, help='the original if text is derived from a different file')
    ap.add_argument('--first', type=int, default=1)
    ap.add_argument('--count', type=int, required=True, help='expected physical pages in the agreed scope')
    ap.add_argument('--numbered', action='store_true', help='also look for unprefixed numbered problems')
    ap.add_argument('--out', type=Path, required=True)
    args = ap.parse_args()
    if args.out.exists():
        ap.error('choose a new output file to preserve the sources and previous scans')
    ev = scan_pages(args.source_id, args.text.read_bytes(), args.original.read_bytes() if args.original else None,
                    first=args.first, count=args.count, numbered=args.numbered)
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


def _numbered_spans(text):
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


def _conclusion(row, blocks, position, claims, advanced, multi):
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
            markers = _numbered_spans(text)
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
            problem = _conclusion(row,blocks,part_no,claims,advanced,len(expected)>1)
            if problem:
                issue(prefix + problem,qid)
                continue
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
    for ev in scans:
        sid = ev['sourceId']
        if sid not in sources or sid in seen:
            issue('原页来源重复或未知')
            continue
        seen.add(sid)
        src = sources[sid]
        if ev['sha256'] != src.get('sha256') or not re.fullmatch('[0-9a-f]{64}', ev['sha256']):
            issue(sid + ' 原件摘要与来源不一致', source=sid)
        if (advanced or 'scanVersion' in ev) and ev.get('scanVersion')!=2:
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
            if kind in ('图','表','图表'):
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
        for candidate in ev['candidates']:
            result['candidates'] += 1
            label = f"{sid} 第{candidate['page']}页 {candidate['label']} "
            iid, qid = candidate.get('sourceItemId'), candidate.get('questionId')
            if not iid and not qid and _text(candidate.get('excludedReason')):
                result['excluded'] += 1
                continue
            if candidate['warnings'] and not _text(candidate.get('checkedReason')):
                issue(label + ' '.join(candidate['warnings']), source=sid)
            start,end = candidate['page'], candidate['lastPage']
            if not (type(start) is type(end) is int and first<=start<=end<first+len(ev['pages'])):
                issue(label+'原页范围不正确',source=sid)
                continue
            for n in range(start+1,end):
                if iid not in by_page.get(n,set()):
                    issue(label+f'跨页材料未关联到第{n}页',qid,sid)
            if iid not in by_page.get(end,set()) and end>start:
                issue(label+f'续题未关联到第{end}页',qid,sid)
            if (iid not in by_page.get(candidate['page'], set()) or
                    iid not in by_page.get(candidate['lastPage'], set()) or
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
        advanced = isinstance(setting,dict) and setting.get('profile')=='2.7'
        result['profile'] = '2.7' if advanced else '2.6'
        if not isinstance(setting, dict) or set(setting) != ({'required','profile'} if advanced else {'required'}) or setting['required'] is not True:
            issue('新制资料需要 sourceIntegrity.required 为 true')
        _parts(course.get('partSolutions', {}), questions, sources, result, issue, advanced)
        _pages(course, inventory, questions, sources, inventory.get('pageEvidence'), result, issue, advanced)
    except (KeyError, ValueError, TypeError, AttributeError, RecursionError) as exc:
        issue('新校验输入无效 ' + str(exc))
    result['status'] = 'fail' if result['errors'] else 'pass'
    return result


if __name__ == '__main__':
    main()
