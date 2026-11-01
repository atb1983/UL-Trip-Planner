/* TEMP harness server (deleted after the visual check). */
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = process.cwd();
const types = { '.mjs': 'text/javascript', '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.json': 'application/json' };
const aliases = [
  [/^\/js\/widgets\//, 'src/views/widgets/'],
  [/^\/js\/views\//, 'src/views/'],
  [/^\/js\/panels\//, 'src/panels/'],
  [/^\/js\/components\//, 'src/components/'],
];
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  let rel = url === '/' ? 'harness-pack.html' : url.replace(/^\//, '');
  const candidates = [rel];
  aliases.forEach(([re, to]) => { if (re.test(url)) candidates.push(url.replace(re, to)); });
  candidates.push('public/' + rel);
  const send = (i) => {
    if (i >= candidates.length) { res.writeHead(404); return res.end('missing'); }
    const file = path.join(root, candidates[i]);
    if (!file.startsWith(root)) { res.writeHead(403); return res.end('no'); }
    fs.readFile(file, (err, buf) => {
      if (err) return send(i + 1);
      res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
      res.end(buf);
    });
  };
  send(0);
}).listen(5300, () => console.log('harness on 5300'));
