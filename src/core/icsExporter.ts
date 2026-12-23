import type { ContentProject, SponsorDeal } from './store.ts';

function escapeIcsText(value: string): string {
  return String(value || '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

function foldIcsLine(line: string): string {
  // RFC 5545 section 3.1: lines should not exceed 75 octets
  const bytes = Buffer.from(line, 'utf8');
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let cur = '';
  let curBytes = 0;
  const limitFirst = 75;
  const limitNext = 74;
  for (const ch of line) {
    const chBytes = Buffer.byteLength(ch, 'utf8');
    const limit = parts.length === 0 ? limitFirst : limitNext;
    if (curBytes + chBytes > limit) {
      parts.push(cur);
      cur = ch;
      curBytes = chBytes;
    } else {
      cur += ch;
      curBytes += chBytes;
    }
  }
  if (cur) parts.push(cur);
  return parts.join('\r\n ');
}

function parseIsoDateToIcs(dateStr: string): { start: string; end: string } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (Number.isNaN(dt.getTime()) || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  const next = new Date(Date.UTC(y, mo - 1, d + 1));
  const fmt = (x: Date) =>
    `${x.getUTCFullYear()}${String(x.getUTCMonth() + 1).padStart(2, '0')}${String(x.getUTCDate()).padStart(2, '0')}`;
  return { start: fmt(dt), end: fmt(next) };
}

export function exportScheduleIcs(projects: ContentProject[], sponsors: SponsorDeal[] = []): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CreatorDesk//Editorial Storyboard v1.1//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:CreatorDesk Content Calendar',
  ];

  for (const p of projects) {
    const range = parseIsoDateToIcs(p.scheduledDate);
    if (!range) continue;
    const desc = [
      `Platform: ${p.platform}`,
      `Stage: ${p.status}`,
      `Script: ${p.wordCount} words (~${p.estDurationSec}s)`,
      p.hook ? `Hook: ${p.hook}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    lines.push(
      'BEGIN:VEVENT',
      foldIcsLine(`UID:${p.id}@creatordesk.local`),
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${range.start}`,
      `DTEND;VALUE=DATE:${range.end}`,
      foldIcsLine(`SUMMARY:${escapeIcsText(`[${p.platform}] ${p.title}`)}`),
      foldIcsLine(`DESCRIPTION:${escapeIcsText(desc)}`),
      foldIcsLine(`CATEGORIES:${escapeIcsText(p.platform)},${escapeIcsText(p.status)}`),
      'END:VEVENT'
    );
  }

  for (const s of sponsors) {
    const range = parseIsoDateToIcs(s.dueDate);
    if (!range) continue;
    const desc = `Deliverable: ${s.deliverable}\nStatus: ${s.status}\nFee: ${s.feeAmount} ${s.currency}\nExpense: ${s.expenseAmount} ${s.currency}`;
    lines.push(
      'BEGIN:VEVENT',
      foldIcsLine(`UID:${s.id}@creatordesk.local`),
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${range.start}`,
      `DTEND;VALUE=DATE:${range.end}`,
      foldIcsLine(`SUMMARY:${escapeIcsText(`[Sponsor] ${s.brand} — ${s.deliverable}`)}`),
      foldIcsLine(`DESCRIPTION:${escapeIcsText(desc)}`),
      'CATEGORIES:Sponsor',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
