import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const releaseDir = path.join(root, 'releases', `v${version}`);
const zipPath = path.join(releaseDir, `CreatorDesk-v${version}-portable.zip`);
const sumsPath = path.join(releaseDir, 'SHA256SUMS.txt');

fs.mkdirSync(releaseDir, { recursive: true });
const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'creatordesk-pkg-'));

try {
  for (const rel of ['package.json', 'README.md', 'README.tr.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md', 'src', 'assets']) {
    const src = path.join(root, rel);
    const dst = path.join(stage, rel);
    fs.cpSync(src, dst, { recursive: true });
  }
  if (fs.existsSync(zipPath)) fs.unlinkSync(zipPath);

  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `Add-Type -AssemblyName System.IO.Compression.FileSystem; [System.IO.Compression.ZipFile]::CreateFromDirectory('${stage.replace(/'/g, "''")}', '${zipPath.replace(/'/g, "''")}', [System.IO.Compression.CompressionLevel]::Optimal, $false)`,
    ],
    { stdio: 'inherit' }
  );

  const hash = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
  fs.writeFileSync(sumsPath, `${hash}  ${path.basename(zipPath)}\n`, 'ascii');
  console.log(`PACKAGED: ${zipPath} (${(fs.statSync(zipPath).size / 1024).toFixed(1)} KB)`);
  console.log(`SHA256: ${hash}`);
} finally {
  fs.rmSync(stage, { recursive: true, force: true });
}
