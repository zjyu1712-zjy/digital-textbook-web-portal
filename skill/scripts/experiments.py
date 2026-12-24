"""Select only bundled implementations. Data cannot choose an asset path."""
from contexts import validate_context
from quant import validate_quant

MODULES = {'basis':'quant','sample':'quant','ledger':'contexts','evidence':'contexts','multiplier':'multiplier'}

def validate_experiment(obj):
    if not isinstance(obj,dict) or not isinstance(obj.get('kind'),str) or obj['kind'] not in MODULES:
        return ['unrecognized experiment kind']
    module=MODULES[obj['kind']]
    if module=='quant':
        return validate_quant(obj)
    if module=='contexts':
        return validate_context(obj)
    limits={'consumption':(0,500),'investment':(1,500),'mpc':(0,95),'delta':(-100,100)}
    if set(obj)!={'kind',*limits}:
        return ['multiplier requires exactly consumption, investment, mpc and delta']
    errors=[]
    for k,(low,high) in limits.items():
        if type(obj[k]) is not int or not low<=obj[k]<=high:
            errors.append(f'{k} must be an integer in [{low},{high}]')
    if not errors and obj['investment']+obj['delta']<0:
        errors.append('investment after adjustment must be nonnegative')
    return errors

def bundles(report):
    needed={MODULES[s['experiment']] for s in report['sections'] if s.get('experiment')}
    return ['experiments',*sorted(needed)] if needed else []
