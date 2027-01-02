/**
 * Serves a build of the browser tests: `node e2e/web/serve.mjs <mode> <port> [address of the API]`.
 * Any path that is not a file is the app. With an API, /v1 is passed on to it, so that page and API have one
 * address and the API needs no CORS setting.
 */
import { createReadStream, statSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [mode, port, api] = process.argv.slice(2);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.dist', mode ?? '');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.json': 'application/json',
  '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ttf': 'font/ttf', '.ico': 'image/x-icon',
};
const isFile = (file) => statSync(file, { throwIfNoEntry: false })?.isFile() ?? false;

function passOn(req, res) {
  const to = http.request(new URL(req.url, api), { method: req.method, headers: req.headers }, (answer) => {
    res.writeHead(answer.statusCode ?? 502, answer.headers);
    answer.pipe(res);
  });
  to.on('error', () => res.writeHead(502, { 'Content-Type': 'text/plain' }).end('The API does not answer.'));
  req.pipe(to);
}

http
  .createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname.startsWith('/v1/')) return api ? passOn(req, res) : res.writeHead(404).end();
    const asked = path.join(root, path.normalize(decodeURIComponent(pathname)));
    const found = asked.startsWith(root + path.sep) && isFile(asked);
    if (!found && path.extname(pathname)) return res.writeHead(404).end();
    const file = found ? asked : path.join(root, 'index.html');
    if (!isFile(file)) return res.writeHead(503, { 'Content-Type': 'text/plain' }).end(`No build: run node e2e/web/build.mjs ${mode}`);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
    createReadStream(file).pipe(res);
  })
  .listen(Number(port), '127.0.0.1', () => console.log(`${mode} on http://127.0.0.1:${port}`));
