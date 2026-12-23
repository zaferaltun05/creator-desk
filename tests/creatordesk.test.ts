import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CreatorDeskStore, checkPlatformSpec, estimateSpokenDuration } from '../src/core/store.ts';
import { createCreatorDeskServer, WEB_ROOT } from '../src/server/httpServer.ts';

test('platform spec checker and spoken duration estimator', () => {
  assert.equal(checkPlatformSpec('YouTube', 1920, 1080).status, 'Pass');
  assert.equal(checkPlatformSpec('YouTube', 1080, 1920).status, 'Fail');
  assert.equal(checkPlatformSpec('TikTok', 1080, 1920).status, 'Pass');
  assert.equal(checkPlatformSpec('Instagram', 1080, 1350).status, 'Pass');

  const dur = estimateSpokenDuration('one two three four five six seven eight nine ten', 150);
  assert.equal(dur.wordCount, 10);
  assert.equal(dur.seconds, 4);
});

test('SQLite Kanban workflow, idea promotion, media spec check, and CSV export', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-test-'));
  const store = new CreatorDeskStore(path.join(dir, 'cd.db'));
  try {
    const idea = store.addIdea('Audio Cleanup Workflow', 'YouTube', 'Start with noisy clip', 5, 2);
    const { project } = store.promoteIdea(idea.id, '2026-12-28');
    assert.equal(project.status, 'Scripting');

    const updated = store.updateProject(project.id, { status: 'Editing', body: 'Remove hum and normalize.' });
    assert.equal(updated?.status, 'Editing');

    const asset = store.addMediaAsset({
      projectId: project.id,
      fileName: 'thumb.png',
      mediaType: 'image',
      widthPx: 1920,
      heightPx: 1080,
      sizeBytes: 250000,
    });
    assert.equal(asset.specStatus, 'Pass');

    const csv = store.exportScheduleCsv();
    assert.ok(csv.startsWith('\uFEFF'));
    assert.ok(csv.includes('Audio Cleanup Workflow'));
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('hardened HTTP server enforces Origin/Content-Type and locales match keys', async () => {
  const en = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'locales/en.json'), 'utf8'));
  const tr = JSON.parse(fs.readFileSync(path.join(WEB_ROOT, 'locales/tr.json'), 'utf8'));
  assert.deepEqual(Object.keys(en).sort(), Object.keys(tr).sort());

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-srv-'));
  const store = new CreatorDeskStore(path.join(dir, 'cd.db'));
  const server = createCreatorDeskServer(store);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const base = `http://127.0.0.1:${port}`;
  try {
    const st = await fetch(`${base}/api/state`);
    assert.equal(st.status, 200);

    const evil = await fetch(`${base}/api/ideas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ title: 'x' }),
    });
    assert.equal(evil.status, 403);

    const badCt = await fetch(`${base}/api/ideas`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'hello',
    });
    assert.equal(badCt.status, 415);
  } finally {
    server.close();
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
