import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CreatorDeskStore, STAGES, type Stage } from '../core/store.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const WEB_ROOT = path.resolve(__dirname, '../web');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.length),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (c: Buffer) => {
      total += c.length;
      if (total > 1024 * 1024) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function isAllowedHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false;
  const host = hostHeader.split(':')[0].toLowerCase();
  return host === '127.0.0.1' || host === 'localhost';
}

export function createCreatorDeskServer(store: CreatorDeskStore): http.Server {
  const server = http.createServer(async (req, res) => {
    try {
      if (!isAllowedHost(req.headers.host)) {
        return sendJson(res, 403, { error: 'Forbidden host header.' });
      }

      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const method = (req.method || 'GET').toUpperCase();
      const pathname = url.pathname;

      if (pathname.startsWith('/api/')) {
        if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
          const origin = req.headers.origin;
          const addr = server.address();
          const port = typeof addr === 'object' && addr ? addr.port : 0;
          if (origin && origin.toLowerCase() !== `http://127.0.0.1:${port}` && origin.toLowerCase() !== `http://localhost:${port}`) {
            return sendJson(res, 403, { error: 'Forbidden cross-origin request.' });
          }
          const clen = Number(req.headers['content-length'] || 0);
          if (clen > 0) {
            const ctype = String(req.headers['content-type'] || '').toLowerCase();
            if (!ctype.startsWith('application/json')) {
              return sendJson(res, 415, { error: 'Content-Type must be application/json.' });
            }
          }
        }

        if (method === 'GET' && pathname === '/api/state') {
          return sendJson(res, 200, {
            version: '1.0.0',
            stages: STAGES,
            projects: store.listProjects(),
            ideas: store.listIdeas(),
            templates: store.listTemplates(),
            media: store.listMediaAssets(),
          });
        }

        if (method === 'GET' && pathname === '/api/export.csv') {
          const csv = Buffer.from(store.exportScheduleCsv(), 'utf8');
          res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="creatordesk-schedule.csv"',
            'Content-Length': String(csv.length),
          });
          res.end(csv);
          return;
        }

        if (method === 'POST' && pathname === '/api/projects') {
          const b = await readJson(req);
          const created = store.addProject({
            title: String(b.title || ''),
            platform: String(b.platform || 'YouTube'),
            status: (b.status as Stage) || 'Idea',
            scheduledDate: String(b.scheduledDate || ''),
            hook: String(b.hook || ''),
            body: String(b.body || ''),
            cta: String(b.cta || ''),
            hashtags: String(b.hashtags || ''),
            promptNotes: String(b.promptNotes || ''),
          });
          return sendJson(res, 201, created);
        }

        if (method === 'POST' && pathname === '/api/ideas') {
          const b = await readJson(req);
          const idea = store.addIdea(
            String(b.title || ''),
            String(b.platform || 'YouTube'),
            String(b.hookNote || ''),
            Number(b.impactScore || 4),
            Number(b.effortScore || 2)
          );
          return sendJson(res, 201, idea);
        }

        if (method === 'POST' && pathname === '/api/media') {
          const b = await readJson(req);
          const asset = store.addMediaAsset({
            projectId: String(b.projectId || ''),
            fileName: String(b.fileName || ''),
            mediaType: String(b.mediaType || 'video'),
            widthPx: Number(b.widthPx || 0),
            heightPx: Number(b.heightPx || 0),
            sizeBytes: Number(b.sizeBytes || 0),
          });
          return sendJson(res, 201, asset);
        }

        if (method === 'POST' && pathname === '/api/seed-sample') {
          store.seedSampleStudio();
          return sendJson(res, 201, { seeded: true });
        }

        const parts = pathname.split('/').filter(Boolean);
        if (parts.length === 3 && parts[1] === 'projects' && method === 'PATCH') {
          const b = await readJson(req);
          const updated = store.updateProject(parts[2], b as Record<string, string>);
          return updated ? sendJson(res, 200, updated) : sendJson(res, 404, { error: 'Project not found.' });
        }
        if (parts.length === 3 && parts[1] === 'projects' && method === 'DELETE') {
          return sendJson(res, store.deleteProject(parts[2]) ? 200 : 404, { deleted: true });
        }
        if (parts.length === 4 && parts[1] === 'ideas' && parts[3] === 'promote' && method === 'POST') {
          const b = await readJson(req);
          const resObj = store.promoteIdea(parts[2], String(b.scheduledDate || ''));
          return sendJson(res, 201, resObj);
        }

        return sendJson(res, 404, { error: 'Not found.' });
      }

      // Static files with root containment
      const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      const full = path.resolve(WEB_ROOT, rel);
      const rootWithSep = WEB_ROOT.endsWith(path.sep) ? WEB_ROOT : WEB_ROOT + path.sep;
      if (!full.startsWith(rootWithSep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
        return sendJson(res, 404, { error: 'Not found.' });
      }
      const data = fs.readFileSync(full);
      const ext = path.extname(full).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Content-Length': String(data.length),
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Server error';
      if (msg === 'INVALID_JSON') return sendJson(res, 400, { error: 'Invalid JSON body.' });
      if (msg === 'BODY_TOO_LARGE') return sendJson(res, 413, { error: 'Payload too large.' });
      sendJson(res, 400, { error: msg });
    }
  });

  return server;
}
