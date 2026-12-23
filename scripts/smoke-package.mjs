import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readSafeZip } from '../src/core/backup.ts';

const releases = path.resolve(import.meta.dirname, '../releases');
const { version } = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../package.json'), 'utf8'));
const tmp = fs.mkdtempSync(path.join(releases, 'smoke-'));

try {
  for (const [name, data] of readSafeZip(fs.readFileSync(path.join(releases, `v${version}`, `CreatorDesk-v${version}-portable.zip`)))) {
    fs.mkdirSync(path.dirname(path.join(tmp, name)), { recursive: true });
    fs.writeFileSync(path.join(tmp, name), data);
  }
  const out = execFileSync(process.execPath, ['src/server/index.ts', '--self-check'], { cwd: tmp, encoding: 'utf8', timeout: 15000 });
  if (!out.includes('CREATORDESK_SELF_CHECK_OK')) throw new Error(`Unexpected smoke output: ${out}`);
  console.log('SMOKE PASS: unpacked into an empty folder and verified /api/state');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
