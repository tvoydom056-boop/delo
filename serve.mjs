import http from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createVoiceApi } from './voice-server.mjs';
import { createActivityApi } from './activity/api.mjs';

const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json' };
const outside = (root, file) => { const relative = path.relative(root, file); return relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative); };

export function createServer({ directory = fileURLToPath(new URL('./dist/', import.meta.url)), voiceOptions = {}, activityOptions = {} } = {}) {
  const root = path.resolve(directory), voice = createVoiceApi(voiceOptions), activity = createActivityApi(activityOptions);
  const server = http.createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
      if (await activity.handle(request, response, pathname)) return;
      if (await voice(request, response, pathname)) return;
      if (request.method !== 'GET' && request.method !== 'HEAD') { request.resume(); response.writeHead(405).end(); return; }
      const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
      if (outside(root, file) || outside(await realpath(root), await realpath(file))) { response.writeHead(403).end(); return; }
      const content = await readFile(file);
      response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch { response.writeHead(404).end('Not found'); }
  });
  server.activity = activity;
  server.on('close', () => { void activity.close(); });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  const server = createServer();
  server.listen(port, '127.0.0.1', () => { console.log(`Local: http://127.0.0.1:${port}`); server.activity.start(); });
}
