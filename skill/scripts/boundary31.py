"""Private page-seam observations for scan v6. Never store extracted text here."""
import re
from coverage29 import explanation

_HEADER=re.compile(r'^\s*(?:第\s*)?[-—–]?\s*\d{1,5}\s*(?:页|[-—–])?\s*$')
_UNFINISHED=re.compile(r'[,，、：:（(【\[=≈≤≥+×÷−/→⇒\\-]$|(?:其中|例如|分别为|可得|可知|由于|若|根据|则有)$')
_NEXT=re.compile(r'^(?:其中|且|求(?:出|解)?|计算|试证|试求|试述|试分析|由此|从而|因此|所以|故|则|并|假设|请|已知|若|问[：:]|[=+−×÷≤≥≈→⇒])')
_FIGURE=re.compile(r'^(?:图中|表中|注[：:]|由图|由表|图示|图注|表注|如图|如表)')
_OCR=re.compile(r'(?<=\d)[ＯOoIl丨]+(?=\d)|[\ue000-\uf8ff]|[\u200b\u202a-\u202e\u2066-\u2069]')
_COLUMNS=re.compile(r'\S(?:\t+| {4,}|　{2,})\S')


def page_number(heading):
    return _HEADER.fullmatch(heading) and ('页' in heading or '第' in heading)


def observe_page(page,body):
    warnings=[]
    if _COLUMNS.search(body):
        warnings.append('分栏或表格间隔，核对阅读顺序、表头及行列')
    if _OCR.search(body):
        warnings.append('疑似识别混字、私用字形或不可见控制字符，核对原页')
    page['layoutWarnings']=warnings


class Seams:
    def __init__(self,extended=False):
        self.extended=extended
        self.rows=[]
        self.previous=None
        self.context=None

    def line(self,page,line_no,column,line,hit,stop,fragment,explicit,candidates,active):
        text=line.strip()
        # Page-number separators are not discarded from the source inventory.
        # Handle ambiguous isolated numbers as candidates when part of a formula.
        if not text or (_HEADER.fullmatch(text) and not
                        (text.isdigit() and self.previous and _UNFINISHED.search(self.previous[1]))):
            return
        here=(page,line_no,column)
        if self.previous and page!=self.previous[0][0] and not hit and not stop:
            where,last=self.previous
            visual=self.context in ('图','表','图表')
            if explicit:
                why='续页标记'
            elif _UNFINISHED.search(last):
                why='页末语句或公式未完'
            elif _NEXT.match(text):
                why='页首疑似承接题设或推导'
            elif visual and (_FIGURE.match(text) or self.context!='图' and re.search(r'\d',text)):
                why='疑似跨页图注、数据或续表'
            elif self.context=='证明' and not last.endswith(('。','∎','□','证毕')):
                why='证明可能跨页'
            elif active and not last.endswith(('。','？','?','！','!','；',';')):
                why='题干可能跨页'
            elif self.extended and active:
                from sources32 import possible_stem
                why=possible_stem(last,text)
            else:
                why=None
            if why:
                row={'from':list(where),'to':list(here),'reason':why}
                if active:
                    row['candidate']=len(candidates)-1
                    active['lastPage']=page
                    if not explicit:
                        active['warnings'].append(f'疑似未标注续题，核对第{page}页')
                self.rows.append(row)
        if hit or stop or fragment:
            self.context=fragment or None
        elif text.endswith(('。','证毕','∎','□')):
            self.context=None
        self.previous=(here,text)


def check(ev,result,issue):
    sid=ev['sourceId']
    for page in ev['pages']:
        if page['layoutWarnings'] and not explanation(page.get('layoutReview')):
            issue(f"{sid} 第{page['page']}页 版面待对读 "+'、'.join(page['layoutWarnings']),source=sid)
    paragraphs={(p['page'],p['line'],p['column']):p for p in ev['paragraphs']}
    for row in ev['boundaries']:
        target=paragraphs[tuple(row['to'])]
        label=f"{sid} 第{row['from'][0]}至{row['to'][0]}页 跨页核对 {row['reason']}"
        result['pageSeams']=result.get('pageSeams',0)+1
        if 'candidate' not in row:
            if not explanation(row.get('review')):
                issue(label+'，须核实前后内容、连续性与去向',source=sid)
            continue
        c=ev['candidates'][row['candidate']]
        if not c.get('questionId') and c.get('excludedReason'):
            continue
        if row.get('separate') is True:
            if row['reason']=='续页标记' or not explanation(row.get('review')):
                issue(label+'，独立段落须核实并记录依据，明确续题不能拆分',source=sid)
            continue
        if row['reason']!='续页标记' and not explanation(c.get('checkedReason')):
            issue(label+'，补核题设、数据、小问及续页位置',source=sid)
        if (target.get('sourceItemId')!=c.get('sourceItemId') or target.get('targetId')!=c.get('questionId')
                or target.get('excludedReason')):
            issue(label+'，续题原段未归入同一题',c.get('questionId'),sid)
        for point in row.get('followups',[]):
            p=paragraphs[tuple(point)]
            if p.get('sourceItemId')!=c.get('sourceItemId') or p.get('targetId')!=c.get('questionId') or p.get('excludedReason'):
                issue(label+f'，续题第{point[0]}页第{point[1]}行数据或设问未归入同一题',c.get('questionId'),sid)
