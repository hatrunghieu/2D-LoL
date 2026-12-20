import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer as createHttpServer, type Server as HttpServer } from 'node:http';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { C2SMessage } from '@glasswake/shared';
import { WebSocketServer } from 'ws';
import { RoomManager } from './RoomManager.js';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

export interface GlasswakeServer {
  httpServer: HttpServer;
  wss: WebSocketServer;
  roomManager: RoomManager;
  listen: (port: number, host?: string) => Promise<number>;
  close: () => Promise<void>;
}

export function createServer(options?: { staticDir?: string; tickMs?: number }): GlasswakeServer {
  const defaultStatic = resolve(fileURLToPath(new URL('../../client/dist', import.meta.url)));
  const staticDir = options?.staticDir ?? defaultStatic;
  const roomManager = new RoomManager(options?.tickMs);

  const httpServer = createHttpServer((req, res) => {
    const reqUrl = (req.url ?? '/').split('?')[0] ?? '/';
    if (reqUrl === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    const safePath = reqUrl === '/' ? 'index.html' : reqUrl.replace(/^\/+/, '').replace(/\.\./g, '');
    let filePath = join(staticDir, safePath);
    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
      filePath = join(staticDir, 'index.html');
    }
    if (!existsSync(filePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Client build not found. Run npm run build.');
      return;
    }

    const ext = extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
    res.end(readFileSync(filePath));
  });

  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });

  // Keep idle WebSocket connections alive behind reverse proxies (e.g. Render)
  const keepalive = setInterval(() => {
    for (const client of wss.clients) {
      if (client.readyState === 1) client.ping();
    }
  }, 25_000);
  keepalive.unref();

  wss.on('connection', (ws) => {
    ws.on('message', (data) => {
      let msg: C2SMessage;
      try {
        msg = JSON.parse(String(data)) as C2SMessage;
      } catch {
        return;
      }
      roomManager.handleMessage(ws, msg);
    });
    ws.on('close', () => {
      roomManager.handleClose(ws);
    });
  });

  return {
    httpServer,
    wss,
    roomManager,
    listen: (port: number, host = '127.0.0.1') =>
      new Promise<number>((resolvePort, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, host, () => {
          const addr = httpServer.address();
          resolvePort(typeof addr === 'object' && addr ? addr.port : port);
        });
      }),
    close: () =>
      new Promise<void>((resolveClose) => {
        clearInterval(keepalive);
        roomManager.disposeAll();
        wss.close(() => {
          httpServer.close(() => resolveClose());
        });
      })
  };
}

// Only auto-start when invoked directly as main module (not when imported by tests)
const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 3001;
  const host = process.env.HOST || '0.0.0.0';
  const srv = createServer();
  void srv.listen(port, host).then((actualPort) => {
    console.log(`Glasswake server listening on http://${host}:${actualPort} (WS /ws)`);
  });
}
