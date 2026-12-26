"""Teaching supplements are optional. They do not contribute to source coverage."""
import deep_reading
from experiments import validate_experiment
from labs import validate_lab
from story import validate_story, story_math

TONES = ('definition', 'method', 'condition', 'mistake', 'connection')
FIELDS = {'origin', 'question', 'lead', 'lab', 'story', 'experiment', 'terms', 'check'}

def text(value):
    return isinstance(value, str) and bool(value.strip())

def pair(obj, keys):
    return isinstance(obj,dict) and set(obj)==set(keys) and all(text(obj[k]) for k in keys)

def validate_teaching(obj):
    if not isinstance(obj,dict):
        return ['object required']
    errors=[]
    if set(obj)-FIELDS:
        errors.append('unexpected fields')
    if obj.get('origin') not in ('ai','adapted'):
        errors.append('origin must be ai or adapted')
    if not text(obj.get('question')) or not text(obj.get('lead')):
        errors.append('opening question and concrete lead required')
    if 'terms' in obj:
        terms=obj['terms']
        if not isinstance(terms,list) or not terms or not all(pair(t,('label','meaning')) for t in terms):
            errors.append('each term needs a label and meaning')
        elif len({t['label'].strip() for t in terms})!=len(terms):
            errors.append('duplicate term')
    if 'check' in obj and not pair(obj['check'],('prompt','reason')):
        errors.append('reflection needs a prompt and reason')
    if 'experiment' in obj:
        if 'lab' in obj:
            errors.append('experiment requires its own section without a second lab')
        errors.extend('experiment: '+message for message in validate_experiment(obj['experiment']))
    if 'lab' in obj:
        errors.extend(validate_lab(obj['lab']))
    if 'story' in obj:
        errors.extend(validate_story(obj['story']))
    return errors

def sections(course):
    for chapter in course.get('chapters',[]):
        yield from chapter.get('sections',[])

def reading_errors(course,blocks):
    errors=deep_reading.validate(course)+deep_reading.validate_transfer(course)
    for s in sections(course):
        if 'teaching' in s:
            errors.extend(str(s.get('id'))+'.teaching: '+error for error in validate_teaching(s['teaching']))
    for block in blocks:
        if 'tone' in block and (block.get('type')!='paragraph' or block['tone'] not in TONES):
            errors.append('invalid paragraph tone')
    return errors

def teaching_math(course):
    yield from deep_reading.formulas(course)
    for s in sections(course):
        t=s.get('teaching',{})
        if 'story' in t:
            yield from story_math(t['story'])

def reading_report(course):
    """Prompts for visual review, never a generated approval."""
    rows=[]
    for s in sections(course):
        t=s.get('teaching',{})
        blocks=s.get('blocks',[])
        flags=[]
        run=longest=0
        for b in blocks:
            if b.get('type')!='paragraph' or b.get('tone'):
                run=0
            if b.get('type')=='paragraph':
                length=len(b.get('text',''))+sum(len(r.get('text',r.get('tex',''))) for r in b.get('runs',[]))
                run+=length
                longest=max(run,longest)
        if longest>420:
            flags.append('连续文字较长，检查分节、示例和推理停顿，保留原文条件。')
        if not t and sum(b['type'] in ('matrix','math') for b in blocks)>=3:
            flags.append('核对符号说明与运算过渡，考虑使用分步演示。')
        rows.append({'sectionId':s.get('id'),'lab':t.get('lab',{}).get('kind'),
                     'experiment':t.get('experiment',{}).get('kind'),
                     'story':t.get('story',{}).get('kind'),'hasLead':bool(t),
                     'terms':len(t.get('terms',[])),'reflection':bool(t.get('check')),
                     'longestParagraphRun':longest,'reviewHints':flags})
    return {'sections':rows,'deepSections':list(course['deepReading']) if isinstance(course.get('deepReading'),dict) else [],'note':'仅统计教学组件与排版复查线索，不证明内容正确、图文一致或已完成视觉核查。'}
