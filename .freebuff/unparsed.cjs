const fs=require('fs'),path=require('path'),acorn=require('acorn');
const files=[];const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){if(e.name.startsWith('.'))continue;const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(/\.(mjs|js)$/.test(e.name)&&!/\.tests\.js$/.test(e.name))files.push(p);}};
for(const d of ['src','js','Utils'])if(fs.existsSync(d))walk(d);
for(const f of files){const s=fs.readFileSync(f,'utf8');if(!s.includes('UL_ICONS'))continue;
 let ok=false;for(const o of [{sourceType:'module'},{sourceType:'script'}]){try{acorn.parse(s,{ecmaVersion:'latest',allowReturnOutsideFunction:true,allowAwaitOutsideFunction:true,...o});ok=true;break;}catch{}}
 if(!ok)console.log('UNPARSED '+f);}
