// Fill Check demo server. GET / serves the page, GET /api/report?wallet=...&limit=... streams progress (SSE) then the report.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../src/deps.js';
import { buildReport } from '../src/report.js';
import { allow } from './ratelimit.js';

const here = dirname(fileURLToPath(import.meta.url));
const isAddr = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s || '');

createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(readFileSync(join(here, 'index.html')));
  }
  if (u.pathname === '/healthz') { res.writeHead(200); return res.end('ok'); }
  if (u.pathname === '/api/report') {
    if (!allow(req, 4)) { res.writeHead(429); return res.end('Too many reports, wait a minute.'); }
    const wallet = u.searchParams.get('wallet');
    const limit = Math.min(Number(u.searchParams.get('limit')) || 10, 50);
    if (!isAddr(wallet)) { res.writeHead(400); return res.end('bad wallet'); }
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const send = (ev, data) => res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
    try {
      const r = await buildReport(wallet, { limit, onProgress: (m) => send('progress', m) });
      send('report', r);
    } catch (e) { send('fail', e.message); }
    return res.end();
  }
  res.writeHead(404); res.end();
}).listen(config.port, () => console.log(`Fill Check: http://localhost:${config.port}`));
