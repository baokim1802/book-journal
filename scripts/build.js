// Builds the website into dist/.
//   npm run build   builds it
//   npm start       builds it and serves it at http://localhost:4341
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'dist');
export const PORT = 4341;
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };

export function readConfig() {
  const { url, publishableKey } = JSON.parse(readFileSync(join(ROOT, 'supabase.config.json'), 'utf8'));
  return url && publishableKey ? { url, publishableKey } : null;
}

export function build(config) {
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(OUT);
  const files = readdirSync(join(ROOT, 'app')).sort();
  const code = files.filter((f) => /\.(js|css)$/.test(f) && f !== 'sw.js');
  // Browsers may keep old files for a while. Every file name gets ?v=<hash of all files>,
  // so a new version always loads as one matching set.
  const version = createHash('sha256').update(code.map((f) => readFileSync(join(ROOT, 'app', f))).join('')).digest('hex').slice(0, 10);
  const stamp = (text) => text.replace(/(['"])(\.\/)?([\w-]+\.(?:js|css))\1/g, (all, q, dot = '', name) => (code.includes(name) ? `${q}${dot}${name}?v=${version}${q}` : all));
  for (const f of files) {
    const from = join(ROOT, 'app', f);
    if (code.includes(f)) writeFileSync(join(OUT, f), stamp(readFileSync(from, 'utf8')));
    else cpSync(from, join(OUT, f), { dereference: true });
  }
  const html = stamp(readFileSync(join(ROOT, 'app/index.html'), 'utf8'));
  writeFileSync(join(OUT, 'index.html'), config ? html.replace('<script type="module"', `<script>window.BOOK_SUPABASE = ${JSON.stringify(config)};</script>\n  <script type="module"`) : html);
  writeFileSync(join(OUT, '.nojekyll'), ''); // GitHub Pages serves the files as they are
}

export function serve(port = PORT) {
  const server = http.createServer((req, res) => {
    const file = join(OUT, decodeURIComponent(new URL(req.url, 'http://localhost').pathname).replace(/\/$/, '/index.html'));
    if (!file.startsWith(OUT) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const config = readConfig();
  build(config);
  console.log(`🍄 Built dist/ ${config ? `(saves to ${config.url})` : '(not connected: fill in supabase.config.json)'}`);
  if (process.argv.includes('--serve')) {
    await serve();
    console.log(`   Open http://localhost:${PORT}`);
  }
}
