import { estimateSpokenDuration, type ContentProject } from './store.ts';

export type CueSection = 'hook' | 'body' | 'cta';

export interface TeleprompterCue {
  index: number;
  section: CueSection;
  label: string;
  text: string;
  wordCount: number;
  durationSec: number;
  startSec: number;
  endSec: number;
}

export interface TeleprompterScript {
  projectId: string;
  title: string;
  wpm: number;
  totalWords: number;
  totalDurationSec: number;
  cues: TeleprompterCue[];
}

export function clampWpm(wpm: number): number {
  if (!Number.isFinite(wpm)) return 145;
  return Math.max(80, Math.min(260, Math.round(wpm)));
}

export function computeScrollSpeedPxPerSec(wpm: number, fontSizePx = 42): number {
  const safeWpm = clampWpm(wpm);
  const safeFont = Math.max(24, Math.min(72, fontSizePx));
  // Approx 8 words per line at 42px on 1000px stage; line-height ~1.55
  const wordsPerLine = Math.max(4, (1000 / (safeFont * 0.58)) / 5.5);
  const linesPerSec = (safeWpm / 60) / wordsPerLine;
  return Math.round(linesPerSec * safeFont * 1.55 * 10) / 10;
}

export function parseScriptCues(project: Pick<ContentProject, 'id' | 'title' | 'hook' | 'body' | 'cta'>, wpm = 145): TeleprompterScript {
  const safeWpm = clampWpm(wpm);
  const rawCues: Array<{ section: CueSection; label: string; text: string }> = [];

  if (project.hook.trim()) {
    rawCues.push({ section: 'hook', label: 'HOOK', text: project.hook.trim() });
  }

  const bodyParas = project.body
    .split(/\r?\n\s*\r?\n|\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  bodyParas.forEach((para, idx) => {
    const headerMatch = para.match(/^\[([^\]]+)\]\s*(.*)$/);
    if (headerMatch) {
      rawCues.push({
        section: 'body',
        label: headerMatch[1].trim().toUpperCase(),
        text: (headerMatch[2] || headerMatch[1]).trim(),
      });
    } else {
      rawCues.push({
        section: 'body',
        label: bodyParas.length > 1 ? `BODY ${idx + 1}` : 'BODY',
        text: para,
      });
    }
  });

  if (project.cta.trim()) {
    rawCues.push({ section: 'cta', label: 'CTA / OUTRO', text: project.cta.trim() });
  }

  let cursorSec = 0;
  let totalWords = 0;
  const cues: TeleprompterCue[] = rawCues.map((c, index) => {
    const { wordCount, seconds } = estimateSpokenDuration(c.text, safeWpm);
    const dur = Math.max(1, seconds);
    const startSec = cursorSec;
    cursorSec += dur;
    totalWords += wordCount;
    return {
      index,
      section: c.section,
      label: c.label,
      text: c.text,
      wordCount,
      durationSec: dur,
      startSec,
      endSec: cursorSec,
    };
  });

  return {
    projectId: project.id,
    title: project.title,
    wpm: safeWpm,
    totalWords,
    totalDurationSec: cursorSec,
    cues,
  };
}
