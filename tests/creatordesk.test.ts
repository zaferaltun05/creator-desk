import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CreatorDeskStore,
  PUBLISH_CHECKLIST_TEMPLATES,
  checkPlatformSpec,
  estimateSpokenDuration,
} from '../src/core/store.ts';
import { clampWpm, computeScrollSpeedPxPerSec, parseScriptCues } from '../src/core/teleprompter.ts';

function withStore(fn: (store: CreatorDeskStore) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-core-'));
  const store = new CreatorDeskStore(path.join(dir, 'cd.db'));
  try {
    fn(store);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// --- Platform Spec & Spoken Duration ---
test('checkPlatformSpec: YouTube 16:9 HD passes and vertical fails', () => {
  assert.equal(checkPlatformSpec('YouTube', 1920, 1080).status, 'Pass');
  assert.equal(checkPlatformSpec('YouTube', 1280, 720).status, 'Pass');
  assert.equal(checkPlatformSpec('YouTube', 1080, 1920).status, 'Fail');
});

test('checkPlatformSpec: TikTok/Reels/Shorts 9:16 Pass, low-res Warning, landscape Fail', () => {
  assert.equal(checkPlatformSpec('TikTok', 1080, 1920).status, 'Pass');
  assert.equal(checkPlatformSpec('Shorts', 720, 1280).status, 'Warning');
  assert.equal(checkPlatformSpec('Reels', 1920, 1080).status, 'Fail');
});

test('checkPlatformSpec: Instagram 4:5 and 1:1 Pass, odd ratio Warning', () => {
  assert.equal(checkPlatformSpec('Instagram', 1080, 1350).status, 'Pass');
  assert.equal(checkPlatformSpec('Instagram', 1080, 1080).status, 'Pass');
  assert.equal(checkPlatformSpec('Instagram', 1920, 1080).status, 'Warning');
});

test('checkPlatformSpec: rejects zero or negative dimensions', () => {
  assert.equal(checkPlatformSpec('YouTube', 0, 1080).status, 'Fail');
  assert.equal(checkPlatformSpec('YouTube', -100, 720).status, 'Fail');
});

test('estimateSpokenDuration: calculates exact word count and clamps min WPM', () => {
  const d1 = estimateSpokenDuration('one two three four five six seven eight nine ten', 150);
  assert.equal(d1.wordCount, 10);
  assert.equal(d1.seconds, 4);
  assert.equal(estimateSpokenDuration('   ').wordCount, 0);
  assert.equal(estimateSpokenDuration('word '.repeat(80), 10).seconds, 60); // clamped to 80 WPM
});

// --- Teleprompter Engine ---
test('teleprompter: clampWpm enforces 80..260 bounds and handles NaN', () => {
  assert.equal(clampWpm(40), 80);
  assert.equal(clampWpm(500), 260);
  assert.equal(clampWpm(Number.NaN), 145);
  assert.equal(clampWpm(160), 160);
});

test('teleprompter: computeScrollSpeedPxPerSec scales monotonically with WPM', () => {
  const slow = computeScrollSpeedPxPerSec(90, 42);
  const med = computeScrollSpeedPxPerSec(150, 42);
  const fast = computeScrollSpeedPxPerSec(240, 42);
  assert.ok(slow > 0 && med > slow && fast > med);
});

test('teleprompter: parseScriptCues extracts Hook, named [Section] body cues, and CTA with cumulative timestamps', () => {
  const script = parseScriptCues(
    {
      id: 'p1',
      title: 'Demo',
      hook: 'Stop paying for cloud subscriptions today.',
      body: '[Setup] First install the local binary.\n[Walkthrough] Now open the teleprompter in mirror mode.',
      cta: 'Subscribe and star the repository.',
    },
    120
  );
  assert.equal(script.cues.length, 4);
  assert.equal(script.cues[0].label, 'HOOK');
  assert.equal(script.cues[1].label, 'SETUP');
  assert.equal(script.cues[2].label, 'WALKTHROUGH');
  assert.equal(script.cues[3].label, 'CTA / OUTRO');
  assert.equal(script.cues[0].startSec, 0);
  assert.equal(script.cues[3].endSec, script.totalDurationSec);
  assert.ok(script.totalWords >= 20);
});

test('teleprompter: parseScriptCues handles empty script and Turkish UTF-8 characters', () => {
  const empty = parseScriptCues({ id: 'e', title: 'Empty', hook: '', body: '', cta: '' });
  assert.equal(empty.cues.length, 0);
  assert.equal(empty.totalDurationSec, 0);

  const tr = parseScriptCues({
    id: 'tr',
    title: 'Türkçe İçerik',
    hook: 'Şimdi ışıklandırma ayarlarını görelim.',
    body: 'Çekim sırasında gözlüğe yansıma olmaması için açıyı 45 dereceye getirin.',
    cta: 'Beğenmeyi ve paylaşmayı unutmayın.',
  });
  assert.equal(tr.cues.length, 3);
  assert.ok(tr.cues[1].text.includes('yansıma'));
});

// --- Projects, Ideas & Kanban ---
test('store: project CRUD, stage updates, and validation', () => {
  withStore((store) => {
    assert.throws(() => store.addProject({ title: '   ' }), /required/i);
    const p = store.addProject({ title: 'Test Video', platform: 'YouTube', status: 'Idea', scheduledDate: '2026-12-30' });
    assert.equal(p.status, 'Idea');

    const up = store.updateProject(p.id, { status: 'Filming', hook: 'New hook words here' });
    assert.equal(up?.status, 'Filming');
    assert.equal(up?.wordCount, 4);

    assert.equal(store.updateProject('missing', { title: 'X' }), null);
    assert.equal(store.deleteProject(p.id), true);
    assert.equal(store.deleteProject(p.id), false);
  });
});

test('store: idea creation, score clamping, and promotion to Scripting', () => {
  withStore((store) => {
    assert.throws(() => store.addIdea('', 'YouTube', ''), /required/i);
    const idea = store.addIdea('Audio Guide', 'YouTube', 'Hook note', 99, -5);
    assert.equal(idea.impactScore, 5);
    assert.equal(idea.effortScore, 1);

    const { project } = store.promoteIdea(idea.id, '2026-12-28');
    assert.equal(project.status, 'Scripting');
    assert.equal(project.hook, 'Hook note');
    assert.throws(() => store.promoteIdea('nope'), /not found/i);
  });
});

test('store: media asset indexing and cascade delete when project deleted', () => {
  withStore((store) => {
    const p = store.addProject({ title: 'Vid', platform: 'TikTok' });
    const m = store.addMediaAsset({ projectId: p.id, fileName: 'clip.mp4', mediaType: 'video', widthPx: 1080, heightPx: 1920, sizeBytes: 50000 });
    assert.equal(m.specStatus, 'Pass');
    assert.equal(store.listMediaAssets().length, 1);
    store.deleteProject(p.id);
    assert.equal(store.listMediaAssets().length, 0);
  });
});

// --- Shot-List & B-Roll Checklist ---
test('shots: add, update, toggle completion, delete, and cascade on project delete', () => {
  withStore((store) => {
    const p = store.addProject({ title: 'Studio Tour', platform: 'YouTube' });
    assert.throws(() => store.addShot({ projectId: 'missing', description: 'x' }), /not found/i);
    assert.throws(() => store.addShot({ projectId: p.id, description: '  ' }), /required/i);

    const s1 = store.addShot({ projectId: p.id, sectionKey: 'hook', shotType: 'A-Roll', description: 'Opening desk pan', cameraNote: '24mm f/2', durationSec: 7 });
    const s2 = store.addShot({ projectId: p.id, sectionKey: 'body', shotType: 'B-Roll', description: 'Macro lens detail', durationSec: 4 });
    assert.equal(s1.completed, false);
    assert.equal(s2.sortOrder, 2);

    const toggled = store.updateShot(s1.id, { completed: true, durationSec: 9 });
    assert.equal(toggled?.completed, true);
    assert.equal(toggled?.durationSec, 9);

    assert.equal(store.deleteShot(s2.id), true);
    assert.equal(store.listShots(p.id).length, 1);

    store.deleteProject(p.id);
    assert.equal(store.listShots(p.id).length, 0);
  });
});

// --- Sponsorships & Revenue/Budget ---
test('sponsors: CRUD, validation, and finance summary calculation', () => {
  withStore((store) => {
    assert.throws(() => store.addSponsor({ brand: '', deliverable: 'Ad' }), /brand/i);
    assert.throws(() => store.addSponsor({ brand: 'Brand', deliverable: '' }), /deliverable/i);

    const d1 = store.addSponsor({ brand: 'LeadBrand', deliverable: 'Pitch', status: 'Lead', feeAmount: 500, expenseAmount: 20 });
    const d2 = store.addSponsor({ brand: 'AudioCo', deliverable: '60s spot', status: 'Contracted', feeAmount: 1000, expenseAmount: 150, dueDate: '2026-12-28' });
    const d3 = store.addSponsor({ brand: 'LightCo', deliverable: 'Reel tag', status: 'Paid', feeAmount: 600, expenseAmount: 50, dueDate: '2026-12-22' });

    const fin1 = store.getFinanceSummary();
    // Lead is excluded from totalContracted, expenses include all deals
    assert.equal(fin1.totalContracted, 1600);
    assert.equal(fin1.totalPaid, 600);
    assert.equal(fin1.totalExpenses, 220);
    assert.equal(fin1.netProjected, 1380);
    assert.equal(fin1.dealCount, 3);

    // Promote d2 to Paid
    const up = store.updateSponsor(d2.id, { status: 'Paid' });
    assert.equal(up?.status, 'Paid');
    assert.equal(store.getFinanceSummary().totalPaid, 1600);

    assert.equal(store.deleteSponsor(d1.id), true);
    assert.equal(store.deleteSponsor(d3.id), true);
    assert.equal(store.listSponsors().length, 1);
  });
});

test('sponsors: clamps negative fees/expenses to zero', () => {
  withStore((store) => {
    const s = store.addSponsor({ brand: 'SafeBrand', deliverable: 'Spot', feeAmount: -200, expenseAmount: -50 });
    assert.equal(s.feeAmount, 0);
    assert.equal(s.expenseAmount, 0);
  });
});

// --- Publish Checklist Templates ---
test('checklists: apply template, idempotency (no duplicates), toggle, and delete', () => {
  withStore((store) => {
    const p = store.addProject({ title: 'Launch Video', platform: 'YouTube' });
    const tplName = 'YouTube 16:9 Launch';
    const items = store.applyChecklistTemplate(p.id, tplName);
    assert.equal(items.length, PUBLISH_CHECKLIST_TEMPLATES[tplName].length);

    // Re-applying same template does not duplicate items
    const itemsAgain = store.applyChecklistTemplate(p.id, tplName);
    assert.equal(itemsAgain.length, items.length);

    // Toggle item
    const t1 = store.toggleChecklistItem(items[0].id);
    assert.equal(t1?.completed, true);
    const t2 = store.toggleChecklistItem(items[0].id);
    assert.equal(t2?.completed, false);

    // Unknown template throws
    assert.throws(() => store.applyChecklistTemplate(p.id, 'NonExistent'), /Unknown checklist/i);

    assert.equal(store.deleteChecklistItem(items[0].id), true);
    assert.equal(store.listChecklistItems(p.id).length, items.length - 1);
  });
});

test('store: seedSampleStudio populates projects, ideas, media, shots, sponsors, and checklists idempotently', () => {
  withStore((store) => {
    store.seedSampleStudio();
    const firstCount = store.listProjects().length;
    assert.ok(firstCount >= 4);
    assert.ok(store.listShots().length >= 4);
    assert.ok(store.listSponsors().length >= 2);
    assert.ok(store.listChecklistItems().length >= 5);

    // Calling again is a no-op
    store.seedSampleStudio();
    assert.equal(store.listProjects().length, firstCount);
  });
});

test('store: CSV export starts with UTF-8 BOM and escapes quotes properly', () => {
  withStore((store) => {
    store.addProject({ title: 'Türkçe "Özel" Başlık', platform: 'YouTube', scheduledDate: '2026-12-30' });
    const csv = store.exportScheduleCsv();
    assert.ok(csv.startsWith('\uFEFF'));
    assert.ok(csv.includes('"Türkçe ""Özel"" Başlık"'));
  });
});

test('shots: updateShot clamps durationSec and returns null for unknown id', () => {
  withStore((store) => {
    const p = store.addProject({ title: 'Clamp Test', platform: 'YouTube' });
    const s = store.addShot({ projectId: p.id, description: 'Pan', durationSec: 99999 });
    assert.equal(s.durationSec, 3600);
    assert.equal(store.updateShot('missing-shot', { completed: true }), null);
    assert.equal(store.deleteShot('missing-shot'), false);
  });
});

test('sponsors: updateSponsor returns null for unknown id and deleteSponsor returns false', () => {
  withStore((store) => {
    assert.equal(store.updateSponsor('missing-sp', { status: 'Paid' }), null);
    assert.equal(store.deleteSponsor('missing-sp'), false);
  });
});

test('checklists: toggle and delete return null/false for missing id', () => {
  withStore((store) => {
    assert.equal(store.toggleChecklistItem('missing-chk'), null);
    assert.equal(store.deleteChecklistItem('missing-chk'), false);
  });
});

test('media: addMediaAsset throws when projectId does not exist', () => {
  withStore((store) => {
    assert.throws(
      () => store.addMediaAsset({ projectId: 'nope', fileName: 'a.png', mediaType: 'image', widthPx: 1920, heightPx: 1080, sizeBytes: 10 }),
      /Project not found/i
    );
  });
});

test('templates: addTemplate validates non-empty name and persists custom templates', () => {
  withStore((store) => {
    assert.throws(() => store.addTemplate('prompt', '   ', 'YouTube', 'body'), /required/i);
    const tpl = store.addTemplate('prompt', 'Turkish Hook Pack', 'TikTok', 'Türkçe kanca şablonu');
    assert.ok(store.listTemplates().some((t) => t.id === tpl.id && t.body.includes('Türkçe')));
  });
});

test('teleprompter: multi-paragraph body without bracket headers generates BODY 1, BODY 2 cues', () => {
  const res = parseScriptCues({
    id: 'mp',
    title: 'Multi',
    hook: '',
    body: 'First paragraph here.\n\nSecond paragraph here.',
    cta: '',
  });
  assert.equal(res.cues.length, 2);
  assert.equal(res.cues[0].label, 'BODY 1');
  assert.equal(res.cues[1].label, 'BODY 2');
});
