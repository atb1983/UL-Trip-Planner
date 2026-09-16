const fs=require('fs'),path=require('path');
const PICTO=/[\u{1F5D1}\u{1F441}\u{1F321}\u{1F3D4}\u{26F0}\u{1F5FA}\u{1F648}\u{1F5DC}\u{1F3D5}\u{1F3D6}]/u;
const files=[];const walk=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){if(e.name.startsWith('.'))continue;const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(/\.(mjs|js|html)$/.test(e.name)&&!/\.tests\.js$/.test(e.name))files.push(p);}};
for(const d of ['src','js','Utils'])if(fs.existsSync(d))walk(d);
const re=new RegExp('>\\s*'+PICTO.source+'\\uFE0F?\\s*<','gu');
let n=0;
for(const f of files){const src=fs.readFileSync(f,'utf8');
 if(!re.test(src))continue;re.lastIndex=0;
 const lines=src.split('\n');
 lines.forEach((ln,i)=>{const g=new RegExp(re.source,'gu');if(g.test(ln)){n++;console.log(f+':'+(i+1)+'  '+ln.trim().slice(0,120));}});
}
console.log('REMAINING icon positions: '+n);
