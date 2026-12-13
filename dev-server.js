// Local dev server: serves public/ and routes /api/<name> to api/<name>.js,
// mimicking Vercel. Run: npm run dev  → http://localhost:3000
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve('public');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };

http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname.startsWith('/api/')) {
    const name = pathname.slice(5).replace(/[^a-z0-9-]/gi, '');
    try {
      const mod = await import(`./api/${name}.js`);
      return mod.default(req, res);
    } catch (e) { res.statusCode = 404; return res.end('no such api'); }
  }
  let file = path.join(root, pathname === '/' ? 'index.html' : pathname);
  if (!file.startsWith(root)) { res.statusCode = 403; return res.end(); }
  try {
    const data = await fs.readFile(file);
    res.setHeader('content-type', types[path.extname(file)] || 'application/octet-stream');
    res.end(data);
  } catch {
    // SPA fallback
    res.setHeader('content-type', 'text/html');
    res.end(await fs.readFile(path.join(root, 'index.html')));
  }
}).listen(process.env.PORT || 3000, () => console.log('Lighthouse dev on http://localhost:' + (process.env.PORT || 3000)));
