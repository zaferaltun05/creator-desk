import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CreatorDeskStore } from '../src/core/store.ts';
import { exportScheduleIcs } from '../src/core/icsExporter.ts';
import { buildZip, exportStudioZip, importStudioZip, readSafeZip } from '../src/core/backup.ts';

function withStore(fn: (store: CreatorDeskStore) => void): void {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-bak-'));
  const store = new CreatorDeskStore(path.join(dir, 'cd.db'));
  try {
    fn(store);
  } finally {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

// --- iCalendar (.ics) Export Tests ---
test('ics: exports valid RFC 5545 VCALENDAR with CRLF line endings for projects and sponsors', () => {
  withStore((store) => {
    store.seedSampleStudio();
    const ics = exportScheduleIcs(store.listProjects(), store.listSponsors());
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.includes('VERSION:2.0\r\n'));
    assert.ok(ics.includes('END:VCALENDAR\r\n'));
    assert.ok(ics.includes('BEGIN:VEVENT\r\n'));
    assert.ok(ics.includes('DTSTART;VALUE=DATE:20261226\r\n'));
    assert.ok(ics.includes('DTEND;VALUE=DATE:20261227\r\n'));
    assert.ok(ics.includes('[Sponsor] NordicAudio Labs'));
  });
});

test('ics: skips projects with invalid or empty scheduledDate', () => {
  withStore((store) => {
    store.addProject({ title: 'No Date', scheduledDate: '' });
    // Version 1.1.0 stored such dates.
    const old = { ...store.addProject({ title: 'Bad Date' }), scheduledDate: '2026-02-31' };
    const ics = exportScheduleIcs([...store.listProjects(), old]);
    assert.equal(ics.includes('BEGIN:VEVENT'), false);
  });
});

test('ics: properly escapes commas, semicolons, backslashes, and preserves Turkish UTF-8', () => {
  withStore((store) => {
    store.addProject({
      title: 'Işık, Ses; Kamera \\ Türkçe Şölen',
      platform: 'YouTube',
      scheduledDate: '2026-12-31',
      hook: 'Satır 1\nSatır 2; özel, karakter',
    });
    const ics = exportScheduleIcs(store.listProjects());
    const unfolded = ics.replace(/\r\n /g, '');
    assert.ok(unfolded.includes('Işık\\, Ses\\; Kamera \\\\ Türkçe Şölen'));
    assert.ok(unfolded.includes('Satır 1\\nSatır 2\\; özel\\, karakter'));
    // Leap/year rollover 2026-12-31 -> 2027-01-01
    assert.ok(unfolded.includes('DTEND;VALUE=DATE:20270101'));
  });
});

test('ics: folds lines longer than 75 octets per RFC 5545', () => {
  withStore((store) => {
    store.addProject({
      title: 'Very Long Title '.repeat(12),
      platform: 'YouTube',
      scheduledDate: '2026-12-25',
    });
    const ics = exportScheduleIcs(store.listProjects());
    for (const line of ics.split('\r\n')) {
      if (!line) continue;
      assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `Line exceeded 75 octets: ${line}`);
    }
  });
});

// --- ZIP & JSON Backup/Restore Tests ---
test('backup: buildZip and readSafeZip roundtrip UTF-8 content accurately', () => {
  const zip = buildZip([
    { name: 'hello.txt', data: Buffer.from('Merhaba dünya çğıöşü!', 'utf8') },
    { name: 'nested/data.json', data: Buffer.from('{"ok":true}', 'utf8') },
  ]);
  const map = readSafeZip(zip);
  assert.equal(map.size, 2);
  assert.equal(map.get('hello.txt')?.toString('utf8'), 'Merhaba dünya çğıöşü!');
  assert.equal(map.get('nested/data.json')?.toString('utf8'), '{"ok":true}');
});

test('backup: readSafeZip blocks Zip Slip traversal entries', () => {
  const evil1 = buildZip([{ name: '../evil.txt', data: Buffer.from('bad') }]);
  assert.throws(() => readSafeZip(evil1), /Unsafe ZIP entry/i);

  const evil2 = buildZip([{ name: '/etc/passwd', data: Buffer.from('bad') }]);
  assert.throws(() => readSafeZip(evil2), /Unsafe ZIP entry/i);

  const evil3 = buildZip([{ name: 'C:\\Windows\\pwn.dll', data: Buffer.from('bad') }]);
  assert.throws(() => readSafeZip(evil3), /Unsafe ZIP entry/i);
});

test('backup: readSafeZip blocks zip bomb exceeding maxTotalBytes', () => {
  const bomb = buildZip([{ name: 'huge.txt', data: Buffer.alloc(20000, 'A') }]);
  assert.throws(() => readSafeZip(bomb, 4096), /ZIP bomb/i);
});

test('backup: readSafeZip rejects corrupt or non-ZIP buffer', () => {
  assert.throws(() => readSafeZip(Buffer.from('NOT A ZIP FILE AT ALL')), /Invalid ZIP/i);
  assert.throws(() => readSafeZip(Buffer.from('tiny')), /too small/i);
});

test('backup: full studio ZIP export & replace restore preserves projects, shots, sponsors, and checklists', () => {
  withStore((src) => {
    src.seedSampleStudio();
    const zipBuf = exportStudioZip(src);
    assert.ok(zipBuf.length > 200);

    withStore((dst) => {
      dst.addProject({ title: 'Temporary To Be Replaced' });
      const res = importStudioZip(dst, zipBuf, 'replace');
      assert.equal(res.restoredProjects, src.listProjects().length);
      assert.equal(res.restoredShots, src.listShots().length);
      assert.equal(res.restoredSponsors, src.listSponsors().length);
      assert.equal(res.restoredChecklists, src.listChecklistItems().length);
      assert.equal(dst.listProjects().some((p) => p.title === 'Temporary To Be Replaced'), false);
    });
  });
});

test('backup: merge mode preserves existing projects while importing backup items', () => {
  withStore((src) => {
    src.addProject({ title: 'From Backup', platform: 'YouTube' });
    const zipBuf = exportStudioZip(src);

    withStore((dst) => {
      dst.addProject({ title: 'Local Existing', platform: 'TikTok' });
      importStudioZip(dst, zipBuf, 'merge');
      const titles = dst.listProjects().map((p) => p.title);
      assert.ok(titles.includes('Local Existing'));
      assert.ok(titles.includes('From Backup'));
    });
  });
});

test('backup: importStudioZip rejects tampered studio.json SHA-256 mismatch', () => {
  withStore((store) => {
    store.seedSampleStudio();
    const snap = store.exportSnapshot();
    const tamperedZip = buildZip([
      { name: 'studio.json', data: Buffer.from(JSON.stringify(snap), 'utf8') },
      { name: 'SHA256SUMS.txt', data: Buffer.from('0000000000000000000000000000000000000000000000000000000000000000  studio.json\n', 'ascii') },
    ]);
    assert.throws(() => importStudioZip(store, tamperedZip, 'replace'), /SHA-256 mismatch/i);
  });
});

test('backup: importStudioZip rejects ZIP missing SHA256SUMS.txt', () => {
  withStore((store) => {
    const incompleteZip = buildZip([{ name: 'studio.json', data: Buffer.from('{}') }]);
    assert.throws(() => importStudioZip(store, incompleteZip), /must contain studio.json and SHA256SUMS.txt/i);
  });
});

test('backup: importSnapshot rejects wrong format version cleanly', () => {
  withStore((store) => {
    assert.throws(
      () => store.importSnapshot({ format: 'wrong' as never, exportedUtc: '', projects: [], ideas: [], templates: [], media: [], shots: [], sponsors: [], checklists: [] }),
      /Invalid CreatorDesk backup/i
    );
  });
});

test('ics: handles leap year date rollover accurately (2028-02-29 -> 2028-03-01)', () => {
  withStore((store) => {
    store.addProject({ title: 'Leap Day Special', platform: 'YouTube', scheduledDate: '2028-02-29' });
    const ics = exportScheduleIcs(store.listProjects());
    assert.ok(ics.includes('DTSTART;VALUE=DATE:20280229'));
    assert.ok(ics.includes('DTEND;VALUE=DATE:20280301'));
  });
});

test('backup: readSafeZip rejects archive with corrupted CRC-32', () => {
  const zip = buildZip([{ name: 'note.txt', data: Buffer.from('original data', 'utf8') }]);
  // Flip a byte in the central directory CRC-32 field
  const cdPos = zip.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  assert.ok(cdPos > 0);
  zip[cdPos + 16] ^= 0xff;
  assert.throws(() => readSafeZip(zip), /CRC-32 mismatch/i);
});

test('backup: full JSON exportSnapshot and importSnapshot preserves Turkish UTF-8 across all tables', () => {
  withStore((src) => {
    const p = src.addProject({ title: 'Çekim Planı Şablonu', platform: 'YouTube', hook: 'İyi günler!' });
    src.addShot({ projectId: p.id, sectionKey: 'hook', shotType: 'A-Roll', description: 'Giriş ışığı ölçümü' });
    src.addSponsor({ projectId: p.id, brand: 'Örnek Marka', deliverable: 'Türkçe inceleme', feeAmount: 500, status: 'Approved' });
    const snap = src.exportSnapshot();

    withStore((dst) => {
      const r = dst.importSnapshot(snap, 'replace');
      assert.equal(r.restoredProjects, 1);
      assert.equal(r.restoredShots, 1);
      assert.equal(r.restoredSponsors, 1);
      assert.equal(dst.listProjects()[0].title, 'Çekim Planı Şablonu');
      assert.equal(dst.listSponsors()[0].brand, 'Örnek Marka');
    });
  });
});
