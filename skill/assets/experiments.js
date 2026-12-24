'use strict';
// Only bundled components register here. Lesson data never supplies markup or code.
window.DTHExperiments=(()=>{
  const modules=new Map(), mounted=new WeakSet();
  const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const invalid='<div class="warning">图解暂时无法显示，请核对数据。原讲解见下文。</div>';
  function register(name,plugin){
    if(modules.has(name))throw Error('Duplicate experiment');
    modules.set(name,plugin);
  }
  function render(obj){
    const plugin=modules.get(obj?.kind);
    if(!plugin||!plugin.valid(obj))return invalid;
    return '<div class="experiment" data-kind="'+esc(obj.kind)+'" data-settings="'+esc(JSON.stringify(obj))+'">'+
           plugin.render(obj,esc)+'</div>';
  }
  function mount(root){
    for(const el of root.querySelectorAll('.experiment')){
      if(mounted.has(el))continue;
      const plugin=modules.get(el.dataset.kind);
      let obj;
      try{obj=JSON.parse(el.dataset.settings)}catch{obj=null}
      if(!plugin||obj?.kind!==el.dataset.kind||!plugin.valid(obj)){
        el.innerHTML=invalid;continue;
      }
      plugin.mount(el,obj,esc);
      mounted.add(el);
    }
  }
  // Subject glyphs identify the interaction, never encode fictitious data points.
  const glyphs=new Map([
    ['basis',['#3556c9','M4 21h16l7-15H11zM4 21 11 6M4 21h24M4 21V3','向量与面积']],
    ['ledger',['#06776d','M3 6h11m-5.5 0v16M18 6h11m-5.5 0v16M3 11h3m12 4h3M11 16h3m12-5h3','分录与账户']],
    ['evidence',['#7751bb','M3 4h11v7H3zM18 17h11v7H18zM8 11v9h7m-3-3 3 3-3 3M18 5h10m-10 5h6','材料与原理']],
    ['multiplier',['#b65425','M4 3v20h25M5 22 26 2M5 15l22-5M5 20l22-5','支出与均衡']],
    ['sample',['#076b92','M3 22h26M6 18v-2m5 2v-2m5 2v-2m0-4v-2m0-4V4m5 14v-2m5 2v-2','样本与统计量']]
  ]);
  function badge(obj){
    if(!obj||!glyphs.has(obj.kind))return '';
    const [color,path,label]=glyphs.get(obj.kind);
    return '<div class="xp-badge" style="--xp-color:'+color+'"><svg viewBox="0 0 32 28" aria-hidden="true"><path d="'+path+'"/></svg>'+label+'</div>';
  }
  return Object.freeze({register,render,mount,badge});
})();
