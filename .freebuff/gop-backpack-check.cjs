'use strict';
const fs=require('fs'),path=require('path');
const PANELS_DIR=path.join(__dirname,'..','src','panels');
const t=fs.readFileSync(path.join(PANELS_DIR,'panel-content.tests.js'),'utf8');
const harness=t.slice(t.indexOf("const fs = require('fs')"),t.indexOf('// ─── Test runner'));
const H=new Function('__dirname','require','process','console',harness+'\n; return { loadPanel: loadPanel };')(PANELS_DIR,require,process,console);
for(const style of ['day','overnight']){
  for(const mode of ['recommended','ultralight']){
    const win=H.loadPanel('GearOptimizerPanel.mjs',{
      localStorage:{getItem:(k)=>({td_gop_cat:'Other',td_gop_view:'table',td_gop_mode:mode,td_gop_sim:'1',td_gop_temp:'10',td_gop_weather:'clear',td_gop_style:style,td_gop_act:'hiking'}[k]||null),setItem(){},removeItem(){}},
      cachedGearItems:[{name:'T-Shirt',category:'Clothing 🧥',subcategory:'Clothing 🧥>Active Layer',bestForTemp:'any',bestForActivity:'any',weight:140}],
      globalShowToast(){},globalShowConfirmDialogV2(){},globalShowAddGearModalWithPrefilledItem(){},API:null,
    });
    const html=win.GearOptimizerPanel.getContent({});
    const i=html.indexOf('Backpack');
    console.log('style='+style+' mode='+mode+'  Backpack mentioned: '+(i!==-1)+'  ctx: '+(i===-1?'-':html.slice(Math.max(0,i-160),i+60).replace(/\s+/g,' ').slice(-190)));
  }
}
