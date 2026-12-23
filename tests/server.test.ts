import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { CreatorDeskStore } from '../src/core/store.ts';
import { createCreatorDeskServer, VERSION, WEB_ROOT } from '../src/server/httpServer.ts';

async function withServer(fn: (base: string, store: CreatorDeskStore, port: number) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-srv-'));
  const store = new CreatorDeskStore(path.join(dir, 'cd.db'));
  const server = createCreatorDeskServer(store);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    await fn(`http://127.0.0.1:${port}`, store, port);
  } finally {
    server.close();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('locales: EN and TR JSON files have 100% key parity and non-empty values', () => {
  const en = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'locales/en.json'), 'utf8')) as Record<string, string>;
  const tr = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'locales/tr.json'), 'utf8')) as Record<string, string>;
  assert.ok(Object.keys(en).length >= 40);
  assert.deepEqual(Object.keys(en).sort(), Object.keys(tr).sort());
  for (const k of Object.keys(en)) {
    assert.ok(en[k].trim().length > 0, `Empty EN key: ${k}`);
    assert.ok(tr[k].trim().length > 0, `Empty TR key: ${k}`);
  }
});

test('server: GET /api/state returns the version and strict security headers', async () => {
  await withServer(async (base) => {
    const r = await fetch(`${base}/api/state`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
    const data = (await r.json()) as { version: string; checklistTemplates: string[] };
    assert.equal(data.version, VERSION);
    assert.ok(data.checklistTemplates.includes('YouTube 16:9 Launch'));
  });
});

test('server: rejects forbidden Host header with 403', async () => {
  await withServer(async (_base, _store, port) => {
    const status = await new Promise<number>((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/api/state', headers: { Host: 'evil.example' } }, (res) => {
        res.resume();
        resolve(res.statusCode || 0);
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(status, 403);
  });
});

test('server: blocks cross-origin POST with 403', async () => {
  await withServer(async (base) => {
    const r = await fetch(`${base}/api/ideas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ title: 'x' }),
    });
    assert.equal(r.status, 403);
  });
});

test('server: rejects non-JSON Content-Type with 415', async () => {
  await withServer(async (base) => {
    const r = await fetch(`${base}/api/ideas`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'plain',
    });
    assert.equal(r.status, 415);
  });
});

test('server: rejects malformed JSON body with 400', async () => {
  await withServer(async (base) => {
    const r = await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{invalid-json',
    });
    assert.equal(r.status, 400);
  });
});

test('server: blocks static path traversal attempts', async () => {
  await withServer(async (base) => {
    const r1 = await fetch(`${base}/%2e%2e/%2e%2e/package.json`);
    assert.ok(r1.status === 400 || r1.status === 404);
    const r2 = await fetch(`${base}/..%5c..%5cpackage.json`);
    assert.ok(r2.status === 400 || r2.status === 404);
  });
});

test('server: full v1.1 API lifecycle (seed -> teleprompter -> shots -> sponsors -> checklists -> ics -> zip backup/restore)', async () => {
  await withServer(async (base) => {
    // Seed
    const seed = await fetch(`${base}/api/seed-sample`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(seed.status, 200);

    const state = (await (await fetch(`${base}/api/state`)).json()) as { projects: Array<{ id: string }> };
    const pid = state.projects[0].id;

    // Teleprompter endpoint
    const tp = await fetch(`${base}/api/projects/${pid}/teleprompter?wpm=160`);
    assert.equal(tp.status, 200);
    const tpJson = (await tp.json()) as { wpm: number; cues: unknown[] };
    assert.equal(tpJson.wpm, 160);
    assert.ok(tpJson.cues.length >= 3);

    // Shot CRUD
    const shotRes = await fetch(`${base}/api/shots`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: pid, sectionKey: 'hook', shotType: 'B-Roll', description: 'API Test Shot' }),
    });
    assert.equal(shotRes.status, 201);
    const shot = (await shotRes.json()) as { id: string };
    const patchShot = await fetch(`${base}/api/shots/${shot.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ completed: true }),
    });
    assert.equal(patchShot.status, 200);

    // Sponsor CRUD
    const spRes = await fetch(`${base}/api/sponsors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId: pid, brand: 'TestBrand', deliverable: 'Mid-roll', feeAmount: 900, expenseAmount: 100, status: 'Contracted', dueDate: '2026-12-30' }),
    });
    assert.equal(spRes.status, 201);

    // Checklist apply + toggle
    const chkApply = await fetch(`${base}/api/projects/${pid}/checklist/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateName: 'Sponsored Video QC' }),
    });
    assert.equal(chkApply.status, 201);

    // .ics export
    const icsRes = await fetch(`${base}/api/export.ics`);
    assert.equal(icsRes.status, 200);
    assert.ok((icsRes.headers.get('content-type') || '').includes('text/calendar'));
    const icsText = await icsRes.text();
    assert.ok(icsText.includes('BEGIN:VCALENDAR'));
    assert.ok(icsText.includes('TestBrand'));

    // ZIP backup + restore roundtrip
    const zipRes = await fetch(`${base}/api/backup.zip`);
    assert.equal(zipRes.status, 200);
    const zipBuf = Buffer.from(await zipRes.arrayBuffer());
    const restoreRes = await fetch(`${base}/api/restore.zip`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ zipBase64: zipBuf.toString('base64'), mode: 'replace' }),
    });
    assert.equal(restoreRes.status, 200);
    const restoreJson = (await restoreRes.json()) as { restored: boolean; restoredProjects: number };
    assert.equal(restoreJson.restored, true);
    assert.ok(restoreJson.restoredProjects >= 4);
  });
});

test('server: JSON backup & restore endpoints work cleanly', async () => {
  await withServer(async (base) => {
    await fetch(`${base}/api/seed-sample`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const bak = await (await fetch(`${base}/api/backup.json`)).json();
    const res = await fetch(`${base}/api/restore.json`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ snapshot: bak, mode: 'replace' }),
    });
    assert.equal(res.status, 200);
  });
});

test('server: returns 404 on unknown API routes and missing project teleprompter', async () => {
  await withServer(async (base) => {
    assert.equal((await fetch(`${base}/api/unknown`)).status, 404);
    assert.equal((await fetch(`${base}/api/projects/nope/teleprompter`)).status, 404);
  });
});

test('server: handles 15 concurrent GET /api/state requests cleanly', async () => {
  await withServer(async (base) => {
    await fetch(`${base}/api/seed-sample`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const responses = await Promise.all(Array.from({ length: 15 }, () => fetch(`${base}/api/state`)));
    assert.ok(responses.every((r) => r.status === 200));
  });
});
