'use strict';
// Explicit scalar/choice rules only. Formula equivalence remains self-assessment.
((root)=>{
 const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
 const finite=x=>typeof x==='number'&&Number.isFinite(x)&&(!Number.isInteger(x)||Number.isSafeInteger(x));
 const options=f=>Array.isArray(f.options)?f.options.map((o,i)=>object(o)?o.value:typeof o==='string'?String(i):null):[];
 function validate(q){
  if(!object(q))return ['题目格式无效'];
  const g=q.grading===undefined?{kind:'self'}:q.grading;
  if(!object(g))return ['判分规则格式无效'];
  if(g.kind==='self')return [];
  if(!['numeric','choice','mixed'].includes(g.kind))return ['不支持的自动判分类型'];
  const errors=[],fields=new Map(),seen=new Set();
  if(q.answer?.status!=='ready')errors.push('参考答案尚未就绪');
  if(typeof g.rationale!=='string'||!g.rationale.trim())errors.push('缺少判分依据');
  if(!Array.isArray(q.parts))return [...errors,'缺少作答字段'];
  for(const p of q.parts){
   if(!Array.isArray(p?.fields)){errors.push('作答字段格式无效');continue}
   for(const f of p.fields){if(!object(f)||typeof f.id!=='string'||!f.id){errors.push('作答字段身份无效');continue}if(fields.has(f.id))errors.push('重复作答字段');fields.set(f.id,f)}
  }
  if(g.kind==='mixed'){
   const specs=new Map();
   if('rules' in g||!Array.isArray(g.parts)||!g.parts.length||g.parts.length!==q.parts.length)return [...errors,'需逐问设置判分类型'];
   for(const spec of g.parts){
    if(!object(spec)||typeof spec.partId!=='string'||!spec.partId||specs.has(spec.partId)||
      !['numeric','choice','self'].includes(spec.kind)||!['original','teacher','ai','unconfirmed'].includes(spec.provenance)||
      (spec.kind==='self'&&'rules'in spec))return [...errors,'小问判分配置不完整或重复'];
    specs.set(spec.partId,spec);
   }
   for(const p of q.parts){
    const spec=specs.get(p?.id);
    if(!spec){errors.push('小问判分与题目编号不匹配');continue}
    specs.delete(p.id);
    errors.push(...validate(partQuestion(q,p,spec)));
   }
   return [...new Set(errors)];
  }
  if(!Array.isArray(g.rules)||!g.rules.length)return [...errors,'缺少判分规则'];
  for(const r of g.rules){
   if(!object(r)||typeof r.fieldId!=='string'){errors.push('判分规则格式无效');continue}
   if(seen.has(r.fieldId))errors.push('同一字段存在重复规则');seen.add(r.fieldId);
   const f=fields.get(r.fieldId);if(!f){errors.push('判分规则引用了不存在的字段');continue}
   if('allowPercent'in r||'units'in r){
    if(g.kind!=='numeric'||('allowPercent'in r&&typeof r.allowPercent!=='boolean')||
       ('units'in r&&(!object(r.units)||!Object.keys(r.units).length||Object.entries(r.units).some(
        ([k,v])=>!/^[a-zA-Z\u4e00-\u9fffμ°²³]{1,12}$/.test(k)||!finite(v)||v<=0))))errors.push('请核对单位与百分数规则');
   }
   if(g.kind==='numeric'){
    if(!['number','fill'].includes(f.kind))errors.push('数值判分只支持数值或填空字段');
    if('allowFraction' in r&&typeof r.allowFraction!=='boolean')errors.push('分数开关须为布尔值');
    if(!finite(r.expected)&&!(r.allowFraction===true&&fraction(r.expected)))errors.push('参考值应为有效数值或明确启用的分数');
    if('tolerance'in r&&(!finite(r.tolerance)||r.tolerance<0))errors.push('容差必须非负、有限，整数须在安全精度范围内');
   }else{
    if('allowFraction' in r)errors.push('选择题不能使用分数规则');
    if(!['choice','multiple'].includes(f.kind)){errors.push('选择题规则与输入类型不符');continue}
    const values=options(f);if(!values.length||values.some(v=>typeof v!=='string'||!v)||new Set(values).size!==values.length){errors.push('选项值必须是唯一字符串');continue}
    if(f.kind==='choice'){if(typeof r.expected!=='string'||!values.includes(r.expected))errors.push('参考选项不存在')}
    else if(!Array.isArray(r.expected)||!r.expected.length||r.expected.some(v=>typeof v!=='string'||!values.includes(v))||new Set(r.expected).size!==r.expected.length)errors.push('参考多选项无效或重复');
   }
  }
  if(!fields.size||fields.size!==seen.size||[...fields.keys()].some(id=>!seen.has(id)))errors.push('自动规则必须覆盖所有作答字段；混合主观内容须自评');
  return [...new Set(errors)];
 }
 function decimal(text){
  const [mantissa,exp='0']=text.toLowerCase().split('e'),negative=mantissa.startsWith('-'),unsigned=mantissa.replace(/^[+-]/,''),point=unsigned.indexOf('.');
  let digits=unsigned.replace('.','').replace(/^0+/,''),power=Number(exp)-(point<0?0:unsigned.length-point-1);
  if(!digits)return {digits:'0',power:0,negative:false};
  const tail=digits.length-digits.replace(/0+$/,'').length;digits=digits.slice(0,digits.length-tail);power+=tail;
  return {digits,power,negative};
 }
 const decimalKey=p=>(p.negative?'-':'')+p.digits+'e'+p.power;
 function withinTolerance(value,expected,tolerance){
  const parts=[value,expected,tolerance].map(v=>decimal(String(v))),power=Math.min(...parts.map(p=>p.power));
  const integers=parts.map(p=>(p.negative?-1n:1n)*BigInt(p.digits)*10n**BigInt(p.power-power)),difference=integers[0]-integers[1];
  return (difference<0n?-difference:difference)<=integers[2];
 }
 // Parse only a signed integer ratio. Never evaluate learner expressions.
 const normalize=text=>text.replace(/[０-９Ａ-Ｚａ-ｚ＋－．，／]/g,c=>String.fromCharCode(c.charCodeAt(0)-0xfee0)).replace(/−/g,'-').trim();
 function fraction(input){
  if(typeof input!=='string'||input.length>450)return null;
  const m=/^([+-]?\d{1,200}) *\/ *([+-]?\d{1,200})$/.exec(normalize(input));
  if(!m)return null;
  const n=BigInt(m[1]),d=BigInt(m[2]);
  return d===0n?null:d<0n?[-n,-d]:[n,d];
 }
 function ratio(value){
  if(Array.isArray(value))return value;
  if(typeof value==='string')return fraction(value);
  const {digits,power,negative}=decimal(String(value)),n=BigInt(digits)*(negative?-1n:1n);
  return power<0?[n,10n**BigInt(-power)]:[n*10n**BigInt(power),1n];
 }
 function equivalent(value,expected,tolerance){
  if(typeof value==='number'&&typeof expected==='number')return withinTolerance(value,expected,tolerance);
  const [a,b]=ratio(value),[c,d]=ratio(expected),[u,v]=ratio(tolerance),delta=a*d-b*c;
  return (delta<0n?-delta:delta)*v<=u*b*d;
 }
 function parseNumeric(input,allowFraction=false){
  if(typeof input!=='string')return {ok:false,message:'请填写数字；不要附带单位或算式。'};
  const text=normalize(input);
  if(allowFraction===true&&text.includes('/'))return fraction(text)?{ok:true,value:text,normalized:text}:
    {ok:false,message:'请写成整数分子/整数分母，分母不能为零。'};
  // Commas must group thousands, never decimal separators or arbitrary punctuation.
  if(!/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text))return {ok:false,message:'请填十进制数字，可用科学计数法或规范千分位；不要附带单位、百分号或算式。'};
  const normalized=text.replace(/,/g,''),value=Number(normalized);
  if(!finite(value)||decimalKey(decimal(normalized))!==decimalKey(decimal(String(value))))return {ok:false,message:'数字超出可判定精度或范围，请核对数值或参考答案。'};
  return {ok:true,value,normalized};
 }
 function parseField(input,r){
  if(typeof input!=='string'||(!r.allowPercent&&!r.units))return parseNumeric(input,r.allowFraction);
  let s=input.trim(),factor=null;
  if(r.allowPercent&&/[%％]$/.test(s)){factor=0.01;s=s.slice(0,-1)}
  else if(r.units){
   const suffix=Object.keys(r.units).sort((a,b)=>b.length-a.length).find(k=>s.endsWith(k));
   if(suffix){factor=r.units[suffix];s=s.slice(0,-suffix.length)}
  }
  const parsed=parseNumeric(s,r.allowFraction);
  if(!parsed.ok)return {ok:false,message:'请核对数字格式和题目允许的单位。'};
  if(factor===null)return parsed;
  const [a,b]=ratio(parsed.value),[c,d]=ratio(factor);
  return {ok:true,value:[a*c,b*d]};
 }
 function partQuestion(q,p,spec){
  const g=q.grading||{kind:'self'};
  if(spec)return {...q,parts:[p],answer:{...q.answer,provenance:spec.provenance},
   grading:{kind:spec.kind,rules:spec.rules,rationale:g.rationale}};
  return {...q,parts:[p],grading:g.kind==='self'?g:{...g,rules:g.rules.filter(r=>p.fields.some(f=>f.id===r.fieldId))}};
 }
 function parts(q,answers){
  const invalid=validate(q),g=q?.grading;
  if(!Array.isArray(q?.parts))return [];
  const specs=new Map(!invalid.length&&g?.kind==='mixed'?g.parts.map(s=>[s.partId,s]):[]);
  return q.parts.map((p,i)=>{
   const label=p?.label||'第 '+(i+1)+' 问',id=p?.id;
   if(invalid.length)return {id,label,kind:'self',status:'unavailable',result:'判分规则待核查',basis:'未判分',errors:invalid};
   const spec=specs.get(id),item=partQuestion(q,p,spec),mark=grade(item,answers);
   const basis=spec?{teacher:'教师提供答案',original:'原资料答案',unconfirmed:'来源未确认，仅供对照',ai:'AI 非官方参考判定'}[spec.provenance]:mark.basis;
   return {...mark,id,label,basis};
  });
 }
 // Read-only diagnostics. Never replace the saved whole-paper or part verdict.
 // Only a complete, validated set of independent scalar/choice rules may be
 // projected to individual fields. A multiple selection is a single answer.
 function diagnostics(q,answers){
  const marks=parts(q,answers),g=q.grading,independent=new Set(['fieldId','expected','tolerance','units','allowPercent','allowFraction']);
  return marks.map((mark,i)=>{
   if(!['numeric','choice'].includes(mark.kind))return {...mark,fields:[]};
   const part=q.parts[i],spec=g.kind==='mixed'?g.parts.find(r=>r.partId===part.id):g;
   const rules=new Map(spec.rules.map(rule=>[rule.fieldId,rule]));
   const fields=part.fields.map(field=>{
    const id=field.id,input=answers?.[id],rule=rules.get(id);
    const blank=input==null||typeof input==='string'&&!input.trim()||Array.isArray(input)&&!input.length;
    let status='uncertain';
    if(blank)status='blank';
    else if(Object.keys(rule).every(k=>independent.has(k))){
     const single={...q,parts:[{...part,fields:[field]}],
      grading:{kind:mark.kind,rationale:g.rationale,rules:[rule]}};
     const result=grade(single,answers);
     if(['incorrect','correct'].includes(result.status))status=result.status;
    }
    return {id,label:field.label||id,status};
   });
   const partial=mark.status==='invalid-input'&&fields.some(f=>f.status==='incorrect');
   return {...mark,fields,partial,status:partial?'incorrect':mark.status};
  });
 }
 function grade(q,answers){
  const basis=q?.answer?.provenance==='ai'?'非官方参考判定':'按来源所列规则判定';
  const invalid=validate(q);if(invalid.length)return {kind:'self',status:'unavailable',result:'判分规则待修复，未作正确性判定',basis,errors:invalid};
  const g=q.grading||{kind:'self'};if(g.kind==='self')return {kind:'self',status:'self',result:'待参考对照 / 自评',basis};
  if(g.kind==='mixed'){
   const rows=parts(q,answers),errors=rows.flatMap(x=>x.errors||[]);
   if(errors.length)return {kind:'mixed',status:'invalid-input',result:'请核对客观小问的输入格式',errors,basis:'尚未判分'};
   const wrong=rows.filter(p=>p.status==='incorrect').length,manual=rows.filter(p=>p.status==='self').length;
   return {kind:'mixed',status:'self',parts:rows,basis:rows.some(p=>p.basis.includes('非官方'))?'含 AI 非官方参考判定，请逐问核对':'各问分别核对',
    result:'客观小问 '+(rows.length-manual-wrong)+' / '+(rows.length-manual)+' 符合规则'+(manual?' · '+manual+' 问待自评':' · 整题待自评')};
  }
  const fields=new Map(q.parts.flatMap(p=>p.fields).map(f=>[f.id,f])),errors=[];let correct=true;
  for(const r of g.rules){const value=answers?.[r.fieldId],f=fields.get(r.fieldId);
   if(g.kind==='numeric'){const parsed=parseField(value,r);if(!parsed.ok){errors.push({fieldId:r.fieldId,message:(f.label||r.fieldId)+'：'+parsed.message});continue}if(!equivalent(parsed.value,r.expected,r.tolerance??0))correct=false}
   else{const values=options(f);if(f.kind==='choice'){if(typeof value!=='string'||!values.includes(value)){errors.push({fieldId:r.fieldId,message:(f.label||r.fieldId)+'：请选择一个有效选项。'});continue}if(value!==r.expected)correct=false}
    else{if(!Array.isArray(value)||!value.length||value.some(v=>!values.includes(v))||new Set(value).size!==value.length){errors.push({fieldId:r.fieldId,message:(f.label||r.fieldId)+'：请选择有效且不重复的选项。'});continue}if(value.length!==r.expected.length||value.some(v=>!r.expected.includes(v)))correct=false}}
  }
  if(errors.length)return {kind:g.kind,status:'invalid-input',result:'请先调整输入格式，尚未判分',basis,errors};
  return {kind:g.kind,status:correct?'correct':'incorrect',result:correct?'符合参考规则':'与参考规则不一致',basis};
 }
 // A 2.7 quiz with a mathematical minus legitimately recorded 'uncertain'.
 // Preserve that snapshot only on backup validation, never for new submissions.
 function legacyGrade(q,answers){
  if(q?.grading?.kind==='numeric'&&!validate(q).length&&!q.grading.rules.some(r=>Object.hasOwn(r,'allowFraction'))&&
     q.grading.rules.some(r=>typeof answers?.[r.fieldId]==='string'&&answers[r.fieldId].includes('−'))){
   return {kind:'numeric',status:'invalid-input',result:'旧版不支持数学负号'};
  }
  return grade(q,answers);
 }
 // Diagnostic values are exact in the reference unit, independent of scoring tolerance.
 function matchesValue(input,rule,value){
  const parsed=parseField(input,rule),known=parseNumeric(value);
  return parsed.ok&&known.ok&&equivalent(parsed.value,known.value,0);
 }
 const api={validate,parseNumeric,grade,parts,diagnostics,legacyGrade,matchesValue};if(typeof module==='object'&&module.exports)module.exports=api;else root.DTHGrading=api;
})(typeof window==='object'?window:globalThis);
