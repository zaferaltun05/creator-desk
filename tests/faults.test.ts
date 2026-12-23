/** Tests written in the review of 1.1.0. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import * as storeModule from '../src/core/store.ts';
import { CreatorDeskStore, PUBLISH_CHECKLIST_TEMPLATES, type StudioSnapshot } from '../src/core/store.ts';
import { buildZip, exportStudioZip, importStudioZip, readSafeZip } from '../src/core/backup.ts';
import { parseScriptCues } from '../src/core/teleprompter.ts';
import { createCreatorDeskServer, WEB_ROOT } from '../src/server/httpServer.ts';

async function withStore(fn: (store: CreatorDeskStore, dir: string) => void | Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-fault-'));
  const store = new CreatorDeskStore(path.join(dir, 'cd.db'));
  try {
    await fn(store, dir);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function withServer(fn: (send: (method: string, url: string, body?: unknown) => Promise<{ status: number; data: Record<string, any>; headers: Headers }>, store: CreatorDeskStore) => Promise<void>): Promise<void> {
  await withStore(async (store) => {
    const server = createCreatorDeskServer(store);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      await fn(async (method, url, body) => {
        const r = await fetch(base + url, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
        const text = await r.text();
        let data = {};
        try { data = JSON.parse(text); } catch { /* not JSON */ }
        return { status: r.status, data, headers: r.headers };
      }, store);
    } finally {
      server.close();
      server.closeAllConnections();
    }
  });
}

const copy = (s: StudioSnapshot): any => JSON.parse(JSON.stringify(s));

// --- Backup and restore ---
test('merge keeps the shots, media and checklists that the backup does not know', () =>
  withStore((store) => {
    const p = store.addProject({ title: 'A' });
    const older = store.exportSnapshot();
    store.addShot({ projectId: p.id, description: 'local shot' });
    store.addMediaAsset({ projectId: p.id, fileName: 'a.png', mediaType: 'image', widthPx: 1920, heightPx: 1080, sizeBytes: 1 });
    store.applyChecklistTemplate(p.id, 'Short-Form Vertical');
    store.importSnapshot(older, 'merge');
    assert.equal(store.listShots().length, 1);
    assert.equal(store.listMediaAssets().length, 1);
    assert.equal(store.listChecklistItems().length, 4);
  }));

test('own templates come back from a backup', () =>
  withStore((a) => {
    a.addTemplate('prompt', 'Mine', 'YouTube', 'x');
    return withStore((b) => {
      b.importSnapshot(a.exportSnapshot(), 'replace');
      assert.deepEqual(b.listTemplates(), a.listTemplates());
    });
  }));

test('merging the backup of another studio does not double the built-in templates', () =>
  withStore((a) => withStore((b) => {
    a.addTemplate('prompt', 'Mine', 'YouTube', 'x');
    b.importSnapshot(a.exportSnapshot(), 'merge');
    assert.equal(b.listTemplates().length, 4);
  })));

test('a backup with foreign ids, stages or amounts is refused and changes nothing', () =>
  withStore((store) => {
    store.seedSampleStudio();
    const good = store.exportSnapshot();
    const spoil: Array<(s: any) => void> = [
      (s) => { s.projects[0].id = '"><img src=x onerror=alert(1)>'; },
      (s) => { s.projects[0].status = 'Nope'; },
      (s) => { s.projects[0].title = 7; },
      (s) => { s.shots[0].projectId = 'prj-missing'; },
      (s) => { s.shots[0].durationSec = 'x'; },
      (s) => { s.sponsors[0].feeAmount = -1; },
      (s) => { s.sponsors[0].status = null; },
      (s) => { s.shots = {}; },
      (s) => { s.projects[0] = null; },
    ];
    for (const change of spoil) {
      const bad = copy(good);
      change(bad);
      assert.throws(() => store.importSnapshot(bad, 'replace'), /Invalid CreatorDesk backup/, String(change));
      assert.deepEqual({ ...store.exportSnapshot(), exportedUtc: '' }, { ...good, exportedUtc: '' });
    }
  }));

test('everything that version 1.1.0 stored can be backed up and restored', () =>
  withStore((store, dir) => {
    const p = store.addProject({ title: 'Old' });
    store.addSponsor({ projectId: p.id, brand: 'B', deliverable: 'D' });
    store.addMediaAsset({ projectId: p.id, fileName: 'a.png', mediaType: 'image', widthPx: 1920, heightPx: 1080, sizeBytes: 1 });
    const db = new DatabaseSync(path.join(dir, 'cd.db'));
    db.exec("UPDATE projects SET scheduled_date = 'soon'; UPDATE sponsors SET currency = 'TL 1', fee_amount = 1e15, due_date = '2026-02-31'; UPDATE media_assets SET size_bytes = -5, width_px = 0");
    db.close();
    return withStore((other) => {
      importStudioZip(other, exportStudioZip(store), 'replace');
      assert.equal(other.listProjects()[0].scheduledDate, '');
      assert.equal(other.listSponsors()[0].currency, 'TL 1');
      assert.equal(other.listSponsors()[0].feeAmount, 1e15);
    });
  }));

test('ZIP: false sizes in the header cannot get past the size limit', () => {
  const zip = buildZip([1, 2, 3].map((i) => ({ name: `f${i}`, data: Buffer.alloc(900_000) })));
  const mark = Buffer.from('PK\x01\x02');
  for (let i = zip.indexOf(mark); i >= 0; i = zip.indexOf(mark, i + 4)) zip.writeUInt32LE(1, i + 24);
  assert.throws(() => readSafeZip(zip, 1_000_000), /Corrupt|bomb/);
});

test('ZIP: a cut or changed archive gives a clear error at every place', () => {
  const zip = buildZip([{ name: 'studio.json', data: Buffer.from('{"a":1}') }]);
  for (let i = 0; i < zip.length; i++) {
    const bad = Buffer.from(zip);
    bad[i] ^= 0xff;
    try {
      readSafeZip(bad);
    } catch (err) {
      assert.match((err as Error).message, /ZIP/, `byte ${i}: ${(err as Error).message}`);
    }
  }
});

// --- Input ---
test('dates that do not exist are refused', () =>
  withStore((store) => {
    const p = store.addProject({ title: 'A', scheduledDate: '2028-02-29' });
    for (const bad of ['2026-02-31', 'tomorrow', '2026-1-1']) {
      assert.throws(() => store.addProject({ title: 'B', scheduledDate: bad }), /Date/);
      assert.throws(() => store.updateProject(p.id, { scheduledDate: bad }), /Date/);
      assert.throws(() => store.addSponsor({ brand: 'a', deliverable: 'b', dueDate: bad }), /Date/);
    }
    assert.equal(store.updateProject(p.id, { scheduledDate: '' })?.scheduledDate, '');
  }));

test('an unknown stage is refused instead of ignored', () =>
  withStore((store) => {
    const p = store.addProject({ title: 'A' });
    assert.throws(() => store.updateProject(p.id, { status: 'Done' as never }), /stage/);
  }));

test('values that are no numbers never reach the database', () =>
  withServer(async (send, store) => {
    const p = store.addProject({ title: 'A' });
    const s = store.addSponsor({ brand: 'a', deliverable: 'b' });
    const m = { projectId: p.id, fileName: 'a.png', widthPx: 1920, heightPx: 1080, sizeBytes: 1 };
    assert.equal((await send('POST', '/api/media', { ...m, widthPx: 'wide' })).status, 400);
    assert.equal((await send('POST', '/api/media', { ...m, sizeBytes: -1 })).status, 400);
    assert.equal((await send('POST', '/api/ideas', { title: 'x', impactScore: 'high' })).status, 400);
    assert.equal((await send('POST', '/api/sponsors', { brand: 'a', deliverable: 'b', feeAmount: 'much' })).status, 400);
    assert.equal((await send('PATCH', `/api/sponsors/${s.id}`, { feeAmount: 'much' })).status, 400);
    assert.equal((await send('PATCH', `/api/projects/${p.id}`, { title: 5 })).status, 400);
    assert.equal((await send('POST', '/api/projects', [])).status, 400);
  }));

test('names of built-in object members are no checklist templates', () =>
  withStore((store) => {
    const p = store.addProject({ title: 'A' });
    for (const name of ['constructor', '__proto__', 'toString']) assert.throws(() => store.applyChecklistTemplate(p.id, name), /Unknown checklist/);
  }));

test('a sponsor cannot belong to a project that does not exist', () =>
  withStore((store) => {
    assert.throws(() => store.addSponsor({ projectId: 'prj-x', brand: 'a', deliverable: 'b' }), /not found/);
  }));

// --- Money ---
test('amounts in different currencies are not added up', () =>
  withServer(async (send, store) => {
    store.addSponsor({ brand: 'a', deliverable: 'b', status: 'Paid', feeAmount: 100, currency: 'USD' });
    store.addSponsor({ brand: 'c', deliverable: 'd', status: 'Paid', feeAmount: 200, expenseAmount: 50, currency: 'try' });
    const { data } = await send('GET', '/api/state');
    assert.deepEqual(data.finance.map((f: any) => [f.currency, f.totalPaid, f.netProjected]), [['TRY', 200, 150], ['USD', 100, 100]]);
  }));

// --- Script, shots, ideas ---
test('a section name on its own line names the lines below it and is not read out', () => {
  const { cues } = parseScriptCues({ id: 'x', title: '', hook: '', body: '[Setup]\nInstall it first.\nStart it.\n[Demo] Click here.', cta: '' });
  assert.deepEqual(cues.map((c) => [c.label, c.text]), [['SETUP', 'Install it first.'], ['SETUP', 'Start it.'], ['DEMO', 'Click here.']]);
});

test('the word count of the page equals the words of the teleprompter', () =>
  withStore((store) => {
    const p = store.addProject({ title: 'A', hook: 'one two', body: '[Long section name]\nthree [aside] four\n[B] five', cta: 'six' });
    assert.equal(parseScriptCues(p).totalWords, p.wordCount);
    assert.equal(p.wordCount, 7);
  }));

test('a new shot stays last after an earlier one was deleted', () =>
  withStore((store) => {
    const p = store.addProject({ title: 'A' });
    const [a] = ['a', 'b', 'c'].map((description) => store.addShot({ projectId: p.id, description }));
    store.deleteShot(a.id);
    store.addShot({ projectId: p.id, description: 'd' });
    assert.deepEqual(store.listShots(p.id).map((s) => s.sortOrder), [2, 3, 4]);
  }));

test('an idea comes back when its project is deleted, and becomes a project only once', () =>
  withStore((store) => {
    const idea = store.addIdea('I', 'YouTube', '');
    const { project } = store.promoteIdea(idea.id);
    assert.throws(() => store.promoteIdea(idea.id), /already/);
    assert.equal(store.listProjects().length, 1);
    store.deleteProject(project.id);
    assert.equal(store.listIdeas()[0].promotedProjectId, '');
    store.promoteIdea(idea.id);
  }));

test('text that looks like a formula stays text in the CSV file', () =>
  withStore((store) => {
    store.addProject({ title: '=HYPERLINK("http://x")' });
    assert.ok(store.exportScheduleCsv().includes(`"'=HYPERLINK(""http://x"")"`));
  }));

// --- Server ---
test('server: pages carry a content security policy and are not cached', () =>
  withServer(async (send) => {
    const { headers } = await send('GET', '/');
    assert.match(headers.get('content-security-policy') ?? '', /default-src 'none'/);
    assert.equal(headers.get('cache-control'), 'no-store');
  }));

test('server: deleting what does not exist answers 404', () =>
  withServer(async (send) => {
    for (const kind of ['projects', 'ideas', 'media', 'shots', 'sponsors', 'checklists']) {
      assert.equal((await send('DELETE', `/api/${kind}/nope`)).status, 404, kind);
    }
  }));

test('server: a backup larger than an ordinary request can be restored', () =>
  withServer(async (send, store) => {
    store.addProject({ title: 'Long', body: 'word '.repeat(2_000_000) });
    const { status, data } = await send('POST', '/api/restore.json', { mode: 'replace', snapshot: store.exportSnapshot() });
    assert.equal(status, 200, JSON.stringify(data));
  }));

test('server: a request that is too large gets an answer', () =>
  withServer(async (send) => {
    assert.equal((await send('POST', '/api/projects', { title: 'x'.repeat(7 * 1024 * 1024) })).status, 413);
  }));

test('server: a sample is not added to a studio in use, and the answer says so', () =>
  withServer(async (send, store) => {
    store.addProject({ title: 'Mine' });
    assert.equal((await send('POST', '/api/seed-sample', {})).data.seeded, false);
    assert.equal(store.listProjects().length, 1);
  }));

// --- Page ---
test('every text of the program has a Turkish translation', () => {
  const read = (f: string) => fs.readFileSync(path.join(WEB_ROOT, f), 'utf8');
  const tr = JSON.parse(read('locales/tr.json')) as Record<string, string>;
  const keys = new Set<string>([
    ...storeModule.STAGES, ...storeModule.SHOT_SECTIONS, ...storeModule.SHOT_TYPES, ...storeModule.SPONSOR_STATUSES,
    ...Object.keys(PUBLISH_CHECKLIST_TEMPLATES), ...Object.values(PUBLISH_CHECKLIST_TEMPLATES).flat(),
  ]);
  for (const m of read('index.html').matchAll(/data-i18n(?:-label|-placeholder)?="([^"]+)"/g)) keys.add(m[1]);
  for (const m of read('app.js').matchAll(/\bt\('([^']+)'/g)) keys.add(m[1]);
  assert.ok(keys.size > 100);
  assert.deepEqual([...keys].filter((k) => !(k in tr)), []);
});
