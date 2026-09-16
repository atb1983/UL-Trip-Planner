const fs=require('fs');
const {execSync}=require('child_process');
// reuse the tokenizer from the verify script by importing its source text
const src=fs.readFileSync('.freebuff/chrome-icon-verify.cjs','utf8');
const tokenize=new Function('return '+src.slice(src.indexOf('function tokenize'),src.indexOf('const files = [];')).replace(/\/\*[\s\S]*?\*\//g,''))();
const f=process.argv[2];
const text=fs.readFileSync(f,'utf8');
const st=tokenize(text,/\.html$/.test(f));
const lines=text.split('\n');
const from=+process.argv[3],to=+process.argv[4];
let off=0;
for(let i=0;i<lines.length;i++){
  if(i+1>=from&&i+1<=to)console.log(String(i+1).padStart(5)+'  ['+st[off]+']  '+lines[i].trim().slice(0,90));
  off+=lines[i].length+1;
}
