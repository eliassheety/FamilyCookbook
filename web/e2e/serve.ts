// Tiny production-like static server for the e2e build: gzip + caching headers like Firebase Hosting
// (vite preview serves uncompressed files, which would make the Lighthouse numbers meaningless).
// Usage: node e2e/serve.ts [dir] [port]
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { gzipSync } from 'node:zlib';
import { BUILD_DIR, HOST, PORTS } from './env.ts';

const dir = process.argv[2] ?? BUILD_DIR;
const port = Number(process.argv[3] ?? PORTS.preview);
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
const COMPRESS = /^(text\/|application\/(json|manifest)|image\/svg)/;
const cache = new Map<string, { raw: Buffer; gz: Buffer | null }>();

function load(file: string) {
  let hit = cache.get(file);
  if (!hit) {
    const raw = readFileSync(file);
    const type = TYPES[extname(file)] ?? 'application/octet-stream';
    hit = { raw, gz: COMPRESS.test(type) ? gzipSync(raw, { level: 6 }) : null };
    cache.set(file, hit);
  }
  return hit;
}

createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(dir, rel);
  const isFile = existsSync(file) && statSync(file).isFile();
  if (!isFile) {
    // Firebase Hosting serves init.json; here the app must fall back to its build-time emulator config.
    if (rel.startsWith('/__/') || extname(rel)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('not found');
      return;
    }
    file = join(dir, 'index.html'); // SPA rewrite like firebase.json "**" → /index.html
  }
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  const { raw, gz } = load(file);
  const headers: Record<string, string | number> = {
    'Content-Type': type,
    'Cache-Control': rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    Vary: 'Accept-Encoding',
  };
  const useGz = gz && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
  const body = useGz ? gz! : raw;
  if (useGz) headers['Content-Encoding'] = 'gzip';
  headers['Content-Length'] = body.length;
  res.writeHead(200, headers).end(req.method === 'HEAD' ? undefined : body);
}).listen(port, HOST, () => console.log(`[serve] ${dir} on http://${HOST}:${port}`));
