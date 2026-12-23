import crypto from 'node:crypto';
import zlib from 'node:zlib';
import type { CreatorDeskStore, StudioSnapshot } from './store.ts';

// Minimal, zero-dependency, standards-compliant ZIP writer/reader (Store & Deflate) with SHA-256 verification & Zip Slip guards.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function buildZip(entries: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const raw = entry.data;
    const compressed = zlib.deflateRawSync(raw);
    const crc = crc32(raw);

    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0); // local file header signature
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 flag
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x0021, 12); // 1980-01-01, the first day a ZIP can name
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    nameBuf.copy(local, 30);

    localParts.push(local, compressed);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0); // central dir header
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x0021, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centralParts.push(central);

    offset += local.length + compressed.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

/** More than a studio with thousands of scripts. The server accepts a request of this size too. */
export const MAX_BACKUP_BYTES = 64 * 1024 * 1024;

export function readSafeZip(zipBuf: Buffer, maxTotalBytes = MAX_BACKUP_BYTES): Map<string, Buffer> {
  if (zipBuf.length < 22) throw new Error('Invalid ZIP archive: too small.');
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65557); i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) throw new Error('Invalid ZIP archive: missing EOCD signature.');

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdSize = zipBuf.readUInt32LE(eocdOffset + 12);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  if (totalEntries > 200) throw new Error('ZIP archive exceeds entry limit.');
  if (cdOffset + cdSize > zipBuf.length) throw new Error('Corrupt ZIP central directory.');

  const files = new Map<string, Buffer>();
  let pos = cdOffset;
  let totalUncompressed = 0;

  for (let i = 0; i < totalEntries; i++) {
    if (pos + 46 > zipBuf.length) throw new Error('Corrupt ZIP central directory entry.');
    if (zipBuf.readUInt32LE(pos) !== 0x02014b50) throw new Error('Corrupt ZIP central directory entry.');
    const method = zipBuf.readUInt16LE(pos + 10);
    const expectedCrc = zipBuf.readUInt32LE(pos + 16);
    const compSize = zipBuf.readUInt32LE(pos + 20);
    const uncompSize = zipBuf.readUInt32LE(pos + 24);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const localOffset = zipBuf.readUInt32LE(pos + 42);
    const name = zipBuf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;

    // Zip Slip & path traversal validation
    if (!name || name.startsWith('/') || name.startsWith('\\') || name.includes('..') || name.includes(':')) {
      throw new Error(`Unsafe ZIP entry path blocked: ${name}`);
    }

    totalUncompressed += uncompSize;
    if (totalUncompressed > maxTotalBytes) {
      throw new Error('ZIP bomb detected: uncompressed size exceeds limit.');
    }

    if (localOffset + 30 > zipBuf.length || zipBuf.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('Corrupt ZIP local header.');
    const lNameLen = zipBuf.readUInt16LE(localOffset + 26);
    const lExtraLen = zipBuf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const compData = zipBuf.subarray(dataStart, dataStart + compSize);

    let raw: Buffer;
    if (method === 0) {
      raw = Buffer.from(compData);
    } else if (method === 8) {
      // The size in the header is only a claim; nothing beyond it is unpacked.
      try {
        raw = zlib.inflateRawSync(compData, { maxOutputLength: uncompSize + 1 });
      } catch {
        throw new Error(`Corrupt ZIP data for ${name}`);
      }
    } else {
      throw new Error(`Unsupported ZIP compression method: ${method}`);
    }

    if (raw.length !== uncompSize || files.has(name)) throw new Error(`Corrupt ZIP data for ${name}`);
    if (crc32(raw) !== expectedCrc) {
      throw new Error(`ZIP CRC-32 mismatch for ${name}`);
    }
    files.set(name, raw);
  }

  return files;
}

export function exportStudioZip(store: CreatorDeskStore): Buffer {
  const snapshot = store.exportSnapshot();
  const studioJson = Buffer.from(JSON.stringify(snapshot, null, 2), 'utf8');
  // Better no backup than one that cannot be restored.
  if (studioJson.length > MAX_BACKUP_BYTES - 1024) throw new Error('The studio is too large for a ZIP backup.');
  const sha = sha256Hex(studioJson);
  const sums = Buffer.from(`${sha}  studio.json\n`, 'ascii');
  return buildZip([
    { name: 'studio.json', data: studioJson },
    { name: 'SHA256SUMS.txt', data: sums },
  ]);
}

export function importStudioZip(
  store: CreatorDeskStore,
  zipBuf: Buffer,
  mode: 'replace' | 'merge' = 'replace'
): { restoredProjects: number; restoredShots: number; restoredSponsors: number; restoredChecklists: number } {
  const files = readSafeZip(zipBuf);
  const studioJson = files.get('studio.json');
  const sumsBuf = files.get('SHA256SUMS.txt');
  if (!studioJson || !sumsBuf) {
    throw new Error('Backup ZIP must contain studio.json and SHA256SUMS.txt.');
  }

  const expectedLine = sumsBuf
    .toString('utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.endsWith('studio.json'));
  if (!expectedLine) throw new Error('SHA256SUMS.txt missing studio.json checksum.');

  const expectedHash = expectedLine.split(/\s+/)[0].toLowerCase();
  const actualHash = sha256Hex(studioJson);
  if (expectedHash !== actualHash) {
    throw new Error(`Backup integrity check failed: SHA-256 mismatch for studio.json.`);
  }

  let parsed: StudioSnapshot;
  try {
    parsed = JSON.parse(studioJson.toString('utf8')) as StudioSnapshot;
  } catch {
    throw new Error('Invalid CreatorDesk backup snapshot format.');
  }
  return store.importSnapshot(parsed, mode);
}
