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

  // A header names everything up to the next one, whether text follows on its line or below it.
  // The header itself is not spoken.
  let section = '';
  bodyParas.forEach((para, idx) => {
    const header = /^\[([^\]]+)\]\s*(.*)$/.exec(para);
    if (header) section = header[1].trim().toUpperCase();
    const text = header ? header[2].trim() : para;
    if (text) rawCues.push({ section: 'body', label: section || (bodyParas.length > 1 ? `BODY ${idx + 1}` : 'BODY'), text });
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
