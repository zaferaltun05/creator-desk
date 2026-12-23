import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { buildZip } from '../src/core/backup.ts';

const root = path.resolve(import.meta.dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const releaseDir = path.join(root, 'releases', `v${version}`);
const zipPath = path.join(releaseDir, `CreatorDesk-v${version}-portable.zip`);

const files = ['package.json', 'README.md', 'README.tr.md', 'LICENSE', 'CHANGELOG.md', 'CONTRIBUTING.md', 'SECURITY.md', 'THIRD_PARTY_NOTICES.md', 'src', 'assets', 'docs']
  .flatMap((rel) => {
    const full = path.join(root, rel);
    if (!fs.statSync(full).isDirectory()) return [rel];
    return fs.readdirSync(full, { recursive: true }).map((f) => path.join(rel, f)).filter((f) => fs.statSync(path.join(root, f)).isFile());
  })
  .map((f) => f.replaceAll('\\', '/'))
  .sort();

const zip = buildZip(files.map((name) => ({ name, data: fs.readFileSync(path.join(root, name)) })));
const hash = crypto.createHash('sha256').update(zip).digest('hex');
fs.mkdirSync(releaseDir, { recursive: true });
fs.writeFileSync(zipPath, zip);
fs.writeFileSync(path.join(releaseDir, 'SHA256SUMS.txt'), `${hash}  ${path.basename(zipPath)}\n`, 'ascii');
console.log(`PACKAGED: releases/v${version}/${path.basename(zipPath)} (${files.length} files, ${(zip.length / 1024).toFixed(1)} KB)`);
console.log(`SHA256: ${hash}`);
