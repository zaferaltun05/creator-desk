import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CreatorDeskStore,
  PUBLISH_CHECKLIST_TEMPLATES,
  SHOT_SECTIONS,
  SHOT_TYPES,
  SPONSOR_STATUSES,
  STAGES,
  type ShotSection,
  type ShotType,
  type SponsorStatus,
  type Stage,
  type StudioSnapshot,
} from '../core/store.ts';
import { parseScriptCues } from '../core/teleprompter.ts';
import { exportScheduleIcs } from '../core/icsExporter.ts';
import { exportStudioZip, importStudioZip, MAX_BACKUP_BYTES } from '../core/backup.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const WEB_ROOT = path.resolve(__dirname, '../web');
export const VERSION: string = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../package.json'), 'utf8')).version;

const MAX_BODY = 6 * 1024 * 1024;
/** Base64 makes a backup a third larger. */
const MAX_RESTORE_BODY = Math.ceil(MAX_BACKUP_BYTES * 1.4);
const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:; media-src blob:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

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
    ...SECURITY_HEADERS,
  });
  res.end(body);
}

function sendDeleted(res: http.ServerResponse, deleted: boolean): void {
  sendJson(res, deleted ? 200 : 404, deleted ? { deleted } : { error: 'Not found.' });
}

function readJson(req: http.IncomingMessage, maxBytes = MAX_BODY): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (c: Buffer) => {
      total += c.length;
      if (total <= maxBytes) return void chunks.push(c);
      // The rest is read and dropped, otherwise the browser never sees the answer.
      chunks.length = 0;
      reject(new Error('BODY_TOO_LARGE'));
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error();
        resolve(value as Record<string, unknown>);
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
          if (clen > (pathname.startsWith('/api/restore.') ? MAX_RESTORE_BODY : MAX_BODY)) {
            req.resume();
            return sendJson(res, 413, { error: 'Payload too large.' });
          }
          if (clen > 0 || req.headers['transfer-encoding'] !== undefined) {
            const ctype = String(req.headers['content-type'] || '').toLowerCase();
            if (!ctype.startsWith('application/json')) {
              return sendJson(res, 415, { error: 'Content-Type must be application/json.' });
            }
          }
        }

        if (method === 'GET' && pathname === '/api/state') {
          return sendJson(res, 200, {
            version: VERSION,
            stages: STAGES,
            shotSections: SHOT_SECTIONS,
            shotTypes: SHOT_TYPES,
            sponsorStatuses: SPONSOR_STATUSES,
            checklistTemplates: Object.keys(PUBLISH_CHECKLIST_TEMPLATES),
            projects: store.listProjects(),
            ideas: store.listIdeas(),
            templates: store.listTemplates(),
            media: store.listMediaAssets(),
            shots: store.listShots(),
            sponsors: store.listSponsors(),
            checklists: store.listChecklistItems(),
            finance: store.getFinanceSummaries(),
          });
        }

        if (method === 'GET' && pathname === '/api/export.csv') {
          const csv = Buffer.from(store.exportScheduleCsv(), 'utf8');
          res.writeHead(200, {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="creatordesk-schedule.csv"',
            'Content-Length': String(csv.length),
            ...SECURITY_HEADERS,
          });
          res.end(csv);
          return;
        }

        if (method === 'GET' && pathname === '/api/export.ics') {
          const ics = Buffer.from(exportScheduleIcs(store.listProjects(), store.listSponsors()), 'utf8');
          res.writeHead(200, {
            'Content-Type': 'text/calendar; charset=utf-8',
            'Content-Disposition': 'attachment; filename="creatordesk-schedule.ics"',
            'Content-Length': String(ics.length),
            ...SECURITY_HEADERS,
          });
          res.end(ics);
          return;
        }

        if (method === 'GET' && pathname === '/api/backup.json') {
          const buf = Buffer.from(JSON.stringify(store.exportSnapshot(), null, 2), 'utf8');
          res.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': 'attachment; filename="creatordesk-backup.json"',
            'Content-Length': String(buf.length),
            ...SECURITY_HEADERS,
          });
          res.end(buf);
          return;
        }

        if (method === 'POST' && pathname === '/api/restore.json') {
          const b = await readJson(req, MAX_RESTORE_BODY);
          const mode = b.mode === 'merge' ? 'merge' : 'replace';
          const snapshot = (b.snapshot || b) as StudioSnapshot;
          const result = store.importSnapshot(snapshot, mode);
          return sendJson(res, 200, { restored: true, ...result });
        }

        if (method === 'GET' && pathname === '/api/backup.zip') {
          const zip = exportStudioZip(store);
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': 'attachment; filename="creatordesk-backup.zip"',
            'Content-Length': String(zip.length),
            ...SECURITY_HEADERS,
          });
          res.end(zip);
          return;
        }

        if (method === 'POST' && pathname === '/api/restore.zip') {
          const b = await readJson(req, MAX_RESTORE_BODY);
          const b64 = String(b.zipBase64 || '');
          if (!b64) return sendJson(res, 400, { error: 'zipBase64 is required.' });
          const mode = b.mode === 'merge' ? 'merge' : 'replace';
          const result = importStudioZip(store, Buffer.from(b64, 'base64'), mode);
          return sendJson(res, 200, { restored: true, ...result });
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

        if (method === 'POST' && pathname === '/api/shots') {
          const b = await readJson(req);
          const shot = store.addShot({
            projectId: String(b.projectId || ''),
            sectionKey: (b.sectionKey as ShotSection) || 'body',
            shotType: (b.shotType as ShotType) || 'B-Roll',
            description: String(b.description || ''),
            cameraNote: String(b.cameraNote || ''),
            durationSec: Number(b.durationSec || 5),
            completed: Boolean(b.completed),
          });
          return sendJson(res, 201, shot);
        }

        if (method === 'POST' && pathname === '/api/sponsors') {
          const b = await readJson(req);
          const sponsor = store.addSponsor({
            projectId: String(b.projectId || ''),
            brand: String(b.brand || ''),
            deliverable: String(b.deliverable || ''),
            status: (b.status as SponsorStatus) || 'Lead',
            feeAmount: Number(b.feeAmount || 0),
            expenseAmount: Number(b.expenseAmount || 0),
            currency: String(b.currency || 'USD'),
            dueDate: String(b.dueDate || ''),
            notes: String(b.notes || ''),
          });
          return sendJson(res, 201, sponsor);
        }

        if (method === 'POST' && pathname === '/api/seed-sample') {
          return sendJson(res, 200, { seeded: store.seedSampleStudio() });
        }

        const parts = pathname.split('/').filter(Boolean);
        if (parts.length === 4 && parts[1] === 'projects' && parts[3] === 'teleprompter' && method === 'GET') {
          const proj = store.getProject(parts[2]);
          if (!proj) return sendJson(res, 404, { error: 'Project not found.' });
          const wpm = Number(url.searchParams.get('wpm') || 145);
          return sendJson(res, 200, parseScriptCues(proj, wpm));
        }
        if (parts.length === 5 && parts[1] === 'projects' && parts[3] === 'checklist' && parts[4] === 'apply' && method === 'POST') {
          const b = await readJson(req);
          const items = store.applyChecklistTemplate(parts[2], String(b.templateName || ''));
          return sendJson(res, 201, { items });
        }
        if (parts.length === 3 && parts[1] === 'projects' && method === 'PATCH') {
          const b = await readJson(req);
          const updated = store.updateProject(parts[2], b as Record<string, string>);
          return updated ? sendJson(res, 200, updated) : sendJson(res, 404, { error: 'Project not found.' });
        }
        if (parts.length === 3 && parts[1] === 'projects' && method === 'DELETE') {
          return sendDeleted(res, store.deleteProject(parts[2]));
        }
        if (parts.length === 4 && parts[1] === 'ideas' && parts[3] === 'promote' && method === 'POST') {
          const b = await readJson(req);
          const resObj = store.promoteIdea(parts[2], String(b.scheduledDate || ''));
          return sendJson(res, 201, resObj);
        }
        if (parts.length === 3 && parts[1] === 'ideas' && method === 'DELETE') return sendDeleted(res, store.deleteIdea(parts[2]));
        if (parts.length === 3 && parts[1] === 'media' && method === 'DELETE') return sendDeleted(res, store.deleteMediaAsset(parts[2]));
        if (parts.length === 3 && parts[1] === 'shots' && method === 'PATCH') {
          const b = await readJson(req);
          const updated = store.updateShot(parts[2], b as Record<string, unknown>);
          return updated ? sendJson(res, 200, updated) : sendJson(res, 404, { error: 'Shot not found.' });
        }
        if (parts.length === 3 && parts[1] === 'shots' && method === 'DELETE') {
          return sendDeleted(res, store.deleteShot(parts[2]));
        }
        if (parts.length === 3 && parts[1] === 'sponsors' && method === 'PATCH') {
          const b = await readJson(req);
          const updated = store.updateSponsor(parts[2], b as Record<string, unknown>);
          return updated ? sendJson(res, 200, updated) : sendJson(res, 404, { error: 'Sponsor not found.' });
        }
        if (parts.length === 3 && parts[1] === 'sponsors' && method === 'DELETE') {
          return sendDeleted(res, store.deleteSponsor(parts[2]));
        }
        if (parts.length === 3 && parts[1] === 'checklists' && method === 'PATCH') {
          const b = await readJson(req);
          const updated = store.toggleChecklistItem(parts[2], typeof b.completed === 'boolean' ? b.completed : undefined);
          return updated ? sendJson(res, 200, updated) : sendJson(res, 404, { error: 'Checklist item not found.' });
        }
        if (parts.length === 3 && parts[1] === 'checklists' && method === 'DELETE') {
          return sendDeleted(res, store.deleteChecklistItem(parts[2]));
        }

        return sendJson(res, 404, { error: 'Not found.' });
      }

      // Static files with strict path traversal containment
      let decoded: string;
      try {
        decoded = decodeURIComponent(pathname);
      } catch {
        return sendJson(res, 400, { error: 'Invalid URL encoding.' });
      }
      if (decoded.includes('\0') || decoded.includes('..') || decoded.includes('\\')) {
        return sendJson(res, 400, { error: 'Path traversal blocked.' });
      }
      const rel = decoded === '/' ? 'index.html' : decoded.replace(/^\/+/, '');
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
        ...SECURITY_HEADERS,
      });
      res.end(data);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Server error';
      if (msg === 'INVALID_JSON') return sendJson(res, 400, { error: 'Invalid JSON body.' });
      if (msg === 'BODY_TOO_LARGE') return sendJson(res, 413, { error: 'Payload too large.' });
      if ((err as { code?: string }).code === 'ERR_SQLITE_ERROR') {
        console.error(err);
        return sendJson(res, 500, { error: 'The database could not save this.' });
      }
      sendJson(res, /not found/i.test(msg) ? 404 : 400, { error: msg });
    }
  });

  return server;
}
