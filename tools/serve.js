/**
 * Zero-dependency static dev server for the project root.
 * Usage: node tools/serve.js [port]
 * Binds 0.0.0.0 so the game is reachable on the local network (LAN).
 * @module tools/serve
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = Number(process.argv[2] ?? process.env.PORT ?? 8080);
const HOST = process.env.HOST ?? '0.0.0.0';

/** First non-internal IPv4 address (for the LAN URL printout). */
function lanAddress() {
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family === 'IPv4' && !a.internal) return a.address;
    }
  }
  return 'localhost';
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.map': 'application/json; charset=utf-8',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
    let path = normalize(decodeURIComponent(url.pathname));
    if (path.includes('..')) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    if (path === '/' || path === '\\') path = '/index.html';
    const file = join(ROOT, path.slice(1).split(sep).join('/'));
    if (!file.startsWith(normalize(ROOT))) {
      res.writeHead(403).end('Forbidden');
      return;
    }
    const data = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
});

server.listen(PORT, HOST, () => {
  const ip = lanAddress();
  console.log(`Serpentine dev server:`);
  console.log(`  local: http://localhost:${PORT}/`);
  if (ip !== 'localhost') {
    console.log(`  LAN:   http://${ip}:${PORT}/`);
    console.log(`  (first run on a network? allow inbound TCP ${PORT} in Windows Firewall —`);
    console.log(`   admin PowerShell: New-NetFirewallRule -DisplayName "Serpentine Dev" -Direction Inbound -Protocol TCP -LocalPort ${PORT} -Action Allow -Profile Private)`);
  }
});