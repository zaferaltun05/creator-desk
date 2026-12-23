import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const zipPath = path.join(root, 'releases', `v${version}`, `CreatorDesk-v${version}-portable.zip`);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'creatordesk-smoke-'));

try {
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::ExtractToDirectory('${zipPath.replace(/'/g, "''")}', '${tmp.replace(/'/g, "''")}')`,
    ],
    { stdio: 'inherit' }
  );
  const out = execFileSync(process.execPath, ['src/server/index.ts', '--self-check', '--data-dir', path.join(tmp, 'smoke-data')], {
    cwd: tmp,
    encoding: 'utf8',
    timeout: 15000,
  });
  if (!out.includes('CREATORDESK_SELF_CHECK_OK')) {
    throw new Error(`Unexpected smoke output: ${out}`);
  }
  console.log('SMOKE PASS: unpacked into empty dir and verified /api/state');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
