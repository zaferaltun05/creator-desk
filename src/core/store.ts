import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const STAGES = ['Idea', 'Scripting', 'Filming', 'Editing', 'Ready', 'Published'] as const;
export type Stage = (typeof STAGES)[number];

export const SHOT_SECTIONS = ['hook', 'body', 'cta'] as const;
export type ShotSection = (typeof SHOT_SECTIONS)[number];

export const SHOT_TYPES = ['A-Roll', 'B-Roll', 'Screen', 'Audio', 'Overlay'] as const;
export type ShotType = (typeof SHOT_TYPES)[number];

export const SPONSOR_STATUSES = ['Lead', 'Contracted', 'DraftSent', 'Approved', 'Paid'] as const;
export type SponsorStatus = (typeof SPONSOR_STATUSES)[number];

export const PUBLISH_CHECKLIST_TEMPLATES: Record<string, string[]> = {
  'YouTube 16:9 Launch': [
    'Verify 16:9 thumbnail contrast at 320px mobile width',
    'Normalize spoken audio to -14 LUFS integrated',
    'Add chapter timestamps & pinned comment CTA',
    'Review captions/subtitles for proper nouns & timing',
    'Check end-screen & card placements',
  ],
  'Short-Form Vertical': [
    'Verify 9:16 safe zones (no text under bottom UI overlay)',
    'Hook visually within first 1.5 seconds',
    'Burn-in high-contrast captions',
    'Confirm loud & clear audio peak (-1 dBTP)',
  ],
  'Sponsored Video QC': [
    'Confirm sponsor talking points & disclosure banner',
    'Send private unlisted preview link to brand contact',
    'Verify tracked UTM link & promo code in description',
    'Record invoice sent & payment due date',
  ],
};

export interface ContentProject {
  id: string;
  title: string;
  platform: string;
  status: Stage;
  scheduledDate: string;
  hook: string;
  body: string;
  cta: string;
  hashtags: string;
  promptNotes: string;
  wordCount: number;
  estDurationSec: number;
  createdUtc: string;
}

export interface IdeaItem {
  id: string;
  title: string;
  platform: string;
  hookNote: string;
  impactScore: number;
  effortScore: number;
  promotedProjectId: string;
  createdUtc: string;
}

export interface PromptTemplate {
  id: string;
  kind: string;
  name: string;
  platform: string;
  body: string;
}

export interface MediaAsset {
  id: string;
  projectId: string;
  fileName: string;
  mediaType: string;
  widthPx: number;
  heightPx: number;
  sizeBytes: number;
  specStatus: 'Pass' | 'Warning' | 'Fail';
  specNote: string;
  indexedUtc: string;
}

export interface ShotItem {
  id: string;
  projectId: string;
  sectionKey: ShotSection;
  shotType: ShotType;
  description: string;
  cameraNote: string;
  durationSec: number;
  completed: boolean;
  sortOrder: number;
  createdUtc: string;
}

export interface SponsorDeal {
  id: string;
  projectId: string;
  brand: string;
  deliverable: string;
  status: SponsorStatus;
  feeAmount: number;
  expenseAmount: number;
  currency: string;
  dueDate: string;
  notes: string;
  createdUtc: string;
}

export interface ChecklistItem {
  id: string;
  projectId: string;
  templateName: string;
  label: string;
  completed: boolean;
  sortOrder: number;
}

/** Sums of one currency. Amounts in different currencies are never added up. */
export interface FinanceSummary {
  currency: string;
  totalContracted: number;
  totalPaid: number;
  totalExpenses: number;
  netProjected: number;
  dealCount: number;
}

export interface StudioSnapshot {
  format: 'creatordesk-backup-v1';
  exportedUtc: string;
  projects: ContentProject[];
  ideas: IdeaItem[];
  templates: PromptTemplate[];
  media: MediaAsset[];
  shots: ShotItem[];
  sponsors: SponsorDeal[];
  checklists: ChecklistItem[];
}

/** Empty, or a day that exists, as YYYY-MM-DD. */
export function isDateOrEmpty(value: string): boolean {
  if (value === '') return true;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value;
}

function dateField(value: string | undefined): string {
  const date = (value || '').trim();
  if (!isDateOrEmpty(date)) throw new Error('Date must be a real day (YYYY-MM-DD).');
  return date;
}

function amount(value: unknown): number {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) throw new Error('Amount must be a number.');
  return Math.max(0, n);
}

function score(value: number): number {
  if (!Number.isFinite(value)) throw new Error('Scores must be numbers from 1 to 5.');
  return Math.min(5, Math.max(1, Math.round(value)));
}

/** The names of sections in the script, such as [Setup], are not spoken. */
export function spokenText(p: { hook: string; body: string; cta: string }): string {
  return `${p.hook} ${p.body.replace(/^[ \t]*\[[^\]\n]+\]/gm, '')} ${p.cta}`;
}

const LIMIT = Number.MAX_VALUE;

/** Checks the values of one backup record. Everything in a backup is foreign input. */
class RecordReader {
  private readonly record: Record<string, unknown>;
  private readonly kind: string;
  constructor(record: unknown, kind: string) {
    if (typeof record !== 'object' || record === null) throw new Error(`Invalid CreatorDesk backup: ${kind}.`);
    this.record = record as Record<string, unknown>;
    this.kind = kind;
  }
  private fail(name: string): never {
    throw new Error(`Invalid CreatorDesk backup: ${this.kind}.${name}.`);
  }
  id(name: string, optional = false): string {
    const v = this.record[name] ?? '';
    if (typeof v !== 'string' || !(optional && v === '') && !/^[A-Za-z0-9_-]{1,64}$/.test(v)) this.fail(name);
    return v as string;
  }
  text(name: string, fallback?: string): string {
    const v = this.record[name] ?? fallback;
    if (typeof v !== 'string' || (fallback === undefined && v.trim() === '')) this.fail(name);
    return v as string;
  }
  date(name: string): string {
    const v = this.text(name, '');
    // Version 1.1.0 stored dates unchecked. Such a date is kept out instead of making the backup useless.
    return isDateOrEmpty(v) ? v : '';
  }
  time(name: string): string {
    const v = this.text(name, new Date().toISOString());
    return Number.isNaN(Date.parse(v)) ? this.fail(name) : v;
  }
  number(name: string, min: number, max: number, fallback: number): number {
    const v = this.record[name] ?? fallback;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) this.fail(name);
    return v as number;
  }
  oneOf(name: string, values: readonly string[]): string {
    const v = this.record[name];
    if (typeof v !== 'string' || !values.includes(v)) this.fail(name);
    return v as string;
  }
  flag(name: string): number {
    return this.record[name] === true ? 1 : 0;
  }
}

export function estimateSpokenDuration(text: string, wpm = 145): { wordCount: number; seconds: number } {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  const seconds = Math.round((words / Math.max(80, wpm)) * 60);
  return { wordCount: words, seconds };
}

export function checkPlatformSpec(
  platform: string,
  widthPx: number,
  heightPx: number
): { status: 'Pass' | 'Warning' | 'Fail'; note: string } {
  if (widthPx <= 0 || heightPx <= 0) {
    return { status: 'Fail', note: 'Invalid dimensions (must be > 0 px).' };
  }
  const ratio = widthPx / heightPx;
  const p = platform.toLowerCase();

  if (p.includes('tiktok') || p.includes('reels') || p.includes('shorts')) {
    const target = 9 / 16;
    if (Math.abs(ratio - target) < 0.03 && widthPx >= 1080 && heightPx >= 1920) {
      return { status: 'Pass', note: `9:16 vertical HD (${widthPx}x${heightPx})` };
    }
    if (Math.abs(ratio - target) < 0.05) {
      return { status: 'Warning', note: `9:16 ratio OK, below 1080x1920 (${widthPx}x${heightPx})` };
    }
    return { status: 'Fail', note: `Expected 9:16 vertical, got ${widthPx}x${heightPx}` };
  }

  if (p.includes('instagram')) {
    const target45 = 4 / 5;
    if ((Math.abs(ratio - target45) < 0.03 || Math.abs(ratio - 1) < 0.03) && widthPx >= 1080) {
      return { status: 'Pass', note: `Instagram feed spec OK (${widthPx}x${heightPx})` };
    }
    return { status: 'Warning', note: `Prefer 1080x1350 (4:5) or 1080x1080, got ${widthPx}x${heightPx}` };
  }

  const target169 = 16 / 9;
  if (Math.abs(ratio - target169) < 0.03 && widthPx >= 1280 && heightPx >= 720) {
    return { status: 'Pass', note: `16:9 widescreen HD (${widthPx}x${heightPx})` };
  }
  return { status: 'Fail', note: `Expected 16:9 >=1280x720, got ${widthPx}x${heightPx}` };
}

export class CreatorDeskStore {
  private db: DatabaseSync;

  constructor(dbPath: string) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        platform TEXT NOT NULL,
        status TEXT NOT NULL,
        scheduled_date TEXT NOT NULL DEFAULT '',
        hook TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL DEFAULT '',
        cta TEXT NOT NULL DEFAULT '',
        hashtags TEXT NOT NULL DEFAULT '',
        prompt_notes TEXT NOT NULL DEFAULT '',
        created_utc TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS ideas (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        platform TEXT NOT NULL,
        hook_note TEXT NOT NULL DEFAULT '',
        impact_score INTEGER NOT NULL DEFAULT 4,
        effort_score INTEGER NOT NULL DEFAULT 2,
        promoted_project_id TEXT NOT NULL DEFAULT '',
        created_utc TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS templates (
        id TEXT PRIMARY KEY,
        kind TEXT NOT NULL,
        name TEXT NOT NULL,
        platform TEXT NOT NULL,
        body TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS media_assets (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        file_name TEXT NOT NULL,
        media_type TEXT NOT NULL,
        width_px INTEGER NOT NULL,
        height_px INTEGER NOT NULL,
        size_bytes INTEGER NOT NULL,
        spec_status TEXT NOT NULL,
        spec_note TEXT NOT NULL,
        indexed_utc TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS shots (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        section_key TEXT NOT NULL DEFAULT 'body',
        shot_type TEXT NOT NULL DEFAULT 'B-Roll',
        description TEXT NOT NULL,
        camera_note TEXT NOT NULL DEFAULT '',
        duration_sec INTEGER NOT NULL DEFAULT 5,
        completed INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 1,
        created_utc TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sponsors (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL DEFAULT '',
        brand TEXT NOT NULL,
        deliverable TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Lead',
        fee_amount REAL NOT NULL DEFAULT 0,
        expense_amount REAL NOT NULL DEFAULT 0,
        currency TEXT NOT NULL DEFAULT 'USD',
        due_date TEXT NOT NULL DEFAULT '',
        notes TEXT NOT NULL DEFAULT '',
        created_utc TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS checklist_items (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        template_name TEXT NOT NULL DEFAULT 'Custom',
        label TEXT NOT NULL,
        completed INTEGER NOT NULL DEFAULT 0,
        sort_order INTEGER NOT NULL DEFAULT 1
      );
    `);

    if (this.listTemplates().length === 0) {
      this.seedBuiltinTemplates();
    }
  }

  close(): void {
    this.db.close();
  }

  private seedBuiltinTemplates(): void {
    const builtins: Array<Omit<PromptTemplate, 'id'>> = [
      {
        kind: 'prompt',
        name: 'Hook Generator (3 Angles)',
        platform: 'YouTube',
        body: 'Write 3 punchy 5-second opening hooks for "{{title}}": (1) contrarian myth-buster, (2) measurable result preview, (3) relatable mistake.',
      },
      {
        kind: 'description',
        name: 'YouTube Chapter Description',
        platform: 'YouTube',
        body: '{{title}}\n\n00:00 Hook\n00:45 Problem & Setup\n03:10 Live Walkthrough\n07:30 Takeaways\n\n#creator #workflow #tutorial',
      },
      {
        kind: 'hashtag',
        name: 'Short-Form Vertical Pack',
        platform: 'TikTok',
        body: '#shorts #contentcreator #behindthescenes #filmmaking #productivity',
      },
    ];
    for (const tpl of builtins) {
      this.addTemplate(tpl.kind, tpl.name, tpl.platform, tpl.body);
    }
  }

  addProject(input: {
    id?: string;
    title: string;
    platform?: string;
    status?: Stage;
    scheduledDate?: string;
    hook?: string;
    body?: string;
    cta?: string;
    hashtags?: string;
    promptNotes?: string;
    createdUtc?: string;
  }): ContentProject {
    const title = (input.title || '').trim();
    if (!title) throw new Error('Project title is required.');
    const status: Stage = STAGES.includes(input.status as Stage) ? (input.status as Stage) : 'Idea';
    const id = input.id?.trim() || `prj-${crypto.randomBytes(4).toString('hex')}`;
    const now = input.createdUtc || new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO projects (id, title, platform, status, scheduled_date, hook, body, cta, hashtags, prompt_notes, created_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        title,
        (input.platform || '').trim() || 'YouTube',
        status,
        dateField(input.scheduledDate),
        input.hook || '',
        input.body || '',
        input.cta || '',
        input.hashtags || '',
        input.promptNotes || '',
        now
      );
    return this.getProject(id)!;
  }

  updateProject(
    id: string,
    patch: Partial<{
      title: string;
      platform: string;
      status: Stage;
      scheduledDate: string;
      hook: string;
      body: string;
      cta: string;
      hashtags: string;
      promptNotes: string;
    }>
  ): ContentProject | null {
    const cur = this.getProject(id);
    if (!cur) return null;
    for (const [name, value] of Object.entries(patch)) if (typeof value !== 'string') throw new Error(`Field must be text: ${name}`);
    if (patch.status !== undefined && !STAGES.includes(patch.status)) throw new Error('Unknown stage.');
    const nextStatus = patch.status ?? cur.status;
    this.db
      .prepare(
        `UPDATE projects
         SET title = ?, platform = ?, status = ?, scheduled_date = ?, hook = ?, body = ?, cta = ?, hashtags = ?, prompt_notes = ?
         WHERE id = ?`
      )
      .run(
        patch.title?.trim() || cur.title,
        patch.platform?.trim() || cur.platform,
        nextStatus,
        patch.scheduledDate === undefined ? cur.scheduledDate : dateField(patch.scheduledDate),
        patch.hook ?? cur.hook,
        patch.body ?? cur.body,
        patch.cta ?? cur.cta,
        patch.hashtags ?? cur.hashtags,
        patch.promptNotes ?? cur.promptNotes,
        id
      );
    return this.getProject(id);
  }

  deleteProject(id: string): boolean {
    const r = this.db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    // The idea behind it goes back to the backlog. Otherwise it would stay hidden for good.
    this.db.prepare("UPDATE ideas SET promoted_project_id = '' WHERE promoted_project_id = ?").run(id);
    return Number(r.changes) > 0;
  }

  getProject(id: string): ContentProject | null {
    const r = this.db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    return r ? this.mapProject(r) : null;
  }

  listProjects(): ContentProject[] {
    const rows = this.db.prepare('SELECT * FROM projects ORDER BY scheduled_date ASC, created_utc DESC').all() as Record<string, unknown>[];
    return rows.map((r) => this.mapProject(r));
  }

  private mapProject(r: Record<string, unknown>): ContentProject {
    const hook = String(r.hook || '');
    const body = String(r.body || '');
    const cta = String(r.cta || '');
    const dur = estimateSpokenDuration(spokenText({ hook, body, cta }));
    return {
      id: String(r.id),
      title: String(r.title),
      platform: String(r.platform),
      status: String(r.status) as Stage,
      scheduledDate: String(r.scheduled_date || ''),
      hook,
      body,
      cta,
      hashtags: String(r.hashtags || ''),
      promptNotes: String(r.prompt_notes || ''),
      wordCount: dur.wordCount,
      estDurationSec: dur.seconds,
      createdUtc: String(r.created_utc),
    };
  }

  // --- Ideas ---
  addIdea(title: string, platform: string, hookNote: string, impactScore = 4, effortScore = 2): IdeaItem {
    if (!title.trim()) throw new Error('Idea title is required.');
    const id = `idea-${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO ideas (id, title, platform, hook_note, impact_score, effort_score, promoted_project_id, created_utc)
         VALUES (?, ?, ?, ?, ?, ?, '', ?)`
      )
      .run(id, title.trim(), platform.trim() || 'YouTube', hookNote || '', score(impactScore), score(effortScore), now);
    return this.listIdeas().find((x) => x.id === id)!;
  }

  promoteIdea(ideaId: string, scheduledDate = ''): { idea: IdeaItem; project: ContentProject } {
    const idea = this.listIdeas().find((x) => x.id === ideaId);
    if (!idea) throw new Error('Idea not found.');
    if (idea.promotedProjectId && this.getProject(idea.promotedProjectId)) throw new Error('This idea is a project already.');
    const project = this.addProject({
      title: idea.title,
      platform: idea.platform,
      status: 'Scripting',
      scheduledDate,
      hook: idea.hookNote,
    });
    this.db.prepare('UPDATE ideas SET promoted_project_id = ? WHERE id = ?').run(project.id, ideaId);
    return { idea: { ...idea, promotedProjectId: project.id }, project };
  }

  listIdeas(): IdeaItem[] {
    const rows = this.db.prepare('SELECT * FROM ideas ORDER BY created_utc DESC').all() as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title),
      platform: String(r.platform),
      hookNote: String(r.hook_note || ''),
      impactScore: Number(r.impact_score),
      effortScore: Number(r.effort_score),
      promotedProjectId: String(r.promoted_project_id || ''),
      createdUtc: String(r.created_utc),
    }));
  }

  deleteIdea(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM ideas WHERE id = ?').run(id).changes) > 0;
  }

  // --- Templates ---
  addTemplate(kind: string, name: string, platform: string, body: string): PromptTemplate {
    if (!name.trim()) throw new Error('Template name is required.');
    const id = `tpl-${crypto.randomBytes(4).toString('hex')}`;
    this.db
      .prepare('INSERT INTO templates (id, kind, name, platform, body) VALUES (?, ?, ?, ?, ?)')
      .run(id, kind.trim() || 'prompt', name.trim(), platform.trim() || 'YouTube', body || '');
    return { id, kind, name: name.trim(), platform: platform.trim() || 'YouTube', body };
  }

  listTemplates(): PromptTemplate[] {
    const rows = this.db.prepare('SELECT * FROM templates ORDER BY name ASC').all() as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      kind: String(r.kind),
      name: String(r.name),
      platform: String(r.platform),
      body: String(r.body),
    }));
  }

  // --- Media Assets ---
  addMediaAsset(input: {
    projectId: string;
    fileName: string;
    mediaType: string;
    widthPx: number;
    heightPx: number;
    sizeBytes: number;
  }): MediaAsset {
    const proj = this.getProject(input.projectId);
    if (!proj) throw new Error('Project not found.');
    if (!input.fileName.trim()) throw new Error('File name is required.');
    if (![input.widthPx, input.heightPx, input.sizeBytes].every((n) => Number.isSafeInteger(n) && n >= 0)) throw new Error('Width, height and size must be whole numbers.');
    const check = checkPlatformSpec(proj.platform, input.widthPx, input.heightPx);
    const id = `med-${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO media_assets (id, project_id, file_name, media_type, width_px, height_px, size_bytes, spec_status, spec_note, indexed_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, input.projectId, input.fileName.trim(), input.mediaType.trim() || 'video', input.widthPx, input.heightPx, input.sizeBytes, check.status, check.note, now);
    return this.listMediaAssets().find((x) => x.id === id)!;
  }

  listMediaAssets(): MediaAsset[] {
    const rows = this.db.prepare('SELECT * FROM media_assets ORDER BY indexed_utc DESC').all() as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      fileName: String(r.file_name),
      mediaType: String(r.media_type),
      widthPx: Number(r.width_px),
      heightPx: Number(r.height_px),
      sizeBytes: Number(r.size_bytes),
      specStatus: String(r.spec_status) as 'Pass' | 'Warning' | 'Fail',
      specNote: String(r.spec_note),
      indexedUtc: String(r.indexed_utc),
    }));
  }

  deleteMediaAsset(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM media_assets WHERE id = ?').run(id).changes) > 0;
  }

  // --- Shot-List & B-Roll Checklist ---
  addShot(input: {
    projectId: string;
    sectionKey?: ShotSection;
    shotType?: ShotType;
    description: string;
    cameraNote?: string;
    durationSec?: number;
    completed?: boolean;
  }): ShotItem {
    if (!this.getProject(input.projectId)) throw new Error('Project not found.');
    const desc = (input.description || '').trim();
    if (!desc) throw new Error('Shot description is required.');
    const sectionKey: ShotSection = SHOT_SECTIONS.includes(input.sectionKey as ShotSection) ? (input.sectionKey as ShotSection) : 'body';
    const shotType: ShotType = SHOT_TYPES.includes(input.shotType as ShotType) ? (input.shotType as ShotType) : 'B-Roll';
    const dur = Math.max(1, Math.min(3600, Math.round(Number(input.durationSec) || 5)));
    // Not the count: after a deletion it would repeat a number.
    const nextOrder = Math.max(0, ...this.listShots(input.projectId).map((s) => s.sortOrder)) + 1;
    const id = `sht-${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO shots (id, project_id, section_key, shot_type, description, camera_note, duration_sec, completed, sort_order, created_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, input.projectId, sectionKey, shotType, desc, (input.cameraNote || '').trim(), dur, input.completed ? 1 : 0, nextOrder, now);
    return this.listShots(input.projectId).find((s) => s.id === id)!;
  }

  updateShot(id: string, patch: Partial<{ completed: boolean; description: string; cameraNote: string; shotType: ShotType; sectionKey: ShotSection; durationSec: number }>): ShotItem | null {
    const cur = this.listShots().find((s) => s.id === id);
    if (!cur) return null;
    const nextSection = patch.sectionKey && SHOT_SECTIONS.includes(patch.sectionKey) ? patch.sectionKey : cur.sectionKey;
    const nextType = patch.shotType && SHOT_TYPES.includes(patch.shotType) ? patch.shotType : cur.shotType;
    const nextDur = patch.durationSec !== undefined ? Math.max(1, Math.min(3600, Math.round(Number(patch.durationSec) || cur.durationSec))) : cur.durationSec;
    this.db
      .prepare('UPDATE shots SET section_key = ?, shot_type = ?, description = ?, camera_note = ?, duration_sec = ?, completed = ? WHERE id = ?')
      .run(
        nextSection,
        nextType,
        patch.description?.trim() || cur.description,
        patch.cameraNote !== undefined ? patch.cameraNote.trim() : cur.cameraNote,
        nextDur,
        patch.completed !== undefined ? (patch.completed ? 1 : 0) : (cur.completed ? 1 : 0),
        id
      );
    return this.listShots().find((s) => s.id === id) || null;
  }

  deleteShot(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM shots WHERE id = ?').run(id).changes) > 0;
  }

  listShots(projectId?: string): ShotItem[] {
    const rows = (
      projectId
        ? this.db.prepare('SELECT * FROM shots WHERE project_id = ? ORDER BY sort_order ASC, created_utc ASC').all(projectId)
        : this.db.prepare('SELECT * FROM shots ORDER BY sort_order ASC, created_utc ASC').all()
    ) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      sectionKey: String(r.section_key) as ShotSection,
      shotType: String(r.shot_type) as ShotType,
      description: String(r.description),
      cameraNote: String(r.camera_note || ''),
      durationSec: Number(r.duration_sec),
      completed: Number(r.completed) === 1,
      sortOrder: Number(r.sort_order),
      createdUtc: String(r.created_utc),
    }));
  }

  // --- Sponsorships & Revenue/Budget ---
  addSponsor(input: {
    projectId?: string;
    brand: string;
    deliverable: string;
    status?: SponsorStatus;
    feeAmount?: number;
    expenseAmount?: number;
    currency?: string;
    dueDate?: string;
    notes?: string;
  }): SponsorDeal {
    const brand = (input.brand || '').trim();
    const deliverable = (input.deliverable || '').trim();
    if (!brand) throw new Error('Sponsor brand is required.');
    if (!deliverable) throw new Error('Deliverable description is required.');
    const fee = amount(input.feeAmount);
    const exp = amount(input.expenseAmount);
    const status: SponsorStatus = SPONSOR_STATUSES.includes(input.status as SponsorStatus) ? (input.status as SponsorStatus) : 'Lead';
    const currency = (input.currency || 'USD').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error('Currency must have three letters.');
    const projectId = (input.projectId || '').trim();
    if (projectId && !this.getProject(projectId)) throw new Error('Project not found.');
    const id = `spn-${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO sponsors (id, project_id, brand, deliverable, status, fee_amount, expense_amount, currency, due_date, notes, created_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, projectId, brand, deliverable, status, fee, exp, currency, dateField(input.dueDate), (input.notes || '').trim(), now);
    return this.listSponsors().find((s) => s.id === id)!;
  }

  updateSponsor(id: string, patch: Partial<{ status: SponsorStatus; feeAmount: number; expenseAmount: number; deliverable: string; dueDate: string; notes: string }>): SponsorDeal | null {
    const cur = this.listSponsors().find((s) => s.id === id);
    if (!cur) return null;
    const nextStatus = patch.status && SPONSOR_STATUSES.includes(patch.status) ? patch.status : cur.status;
    this.db
      .prepare('UPDATE sponsors SET status = ?, fee_amount = ?, expense_amount = ?, deliverable = ?, due_date = ?, notes = ? WHERE id = ?')
      .run(
        nextStatus,
        patch.feeAmount !== undefined ? amount(patch.feeAmount) : cur.feeAmount,
        patch.expenseAmount !== undefined ? amount(patch.expenseAmount) : cur.expenseAmount,
        patch.deliverable?.trim() || cur.deliverable,
        patch.dueDate !== undefined ? dateField(patch.dueDate) : cur.dueDate,
        patch.notes !== undefined ? patch.notes.trim() : cur.notes,
        id
      );
    return this.listSponsors().find((s) => s.id === id) || null;
  }

  deleteSponsor(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM sponsors WHERE id = ?').run(id).changes) > 0;
  }

  listSponsors(): SponsorDeal[] {
    const rows = this.db.prepare('SELECT * FROM sponsors ORDER BY due_date ASC, created_utc DESC').all() as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id || ''),
      brand: String(r.brand),
      deliverable: String(r.deliverable),
      status: String(r.status) as SponsorStatus,
      feeAmount: Number(r.fee_amount),
      expenseAmount: Number(r.expense_amount),
      currency: String(r.currency || 'USD'),
      dueDate: String(r.due_date || ''),
      notes: String(r.notes || ''),
      createdUtc: String(r.created_utc),
    }));
  }

  getFinanceSummaries(): FinanceSummary[] {
    const sums = new Map<string, FinanceSummary>();
    for (const d of this.listSponsors()) {
      const sum = sums.get(d.currency) ?? { currency: d.currency, totalContracted: 0, totalPaid: 0, totalExpenses: 0, netProjected: 0, dealCount: 0 };
      sums.set(d.currency, sum);
      if (d.status !== 'Lead') sum.totalContracted += d.feeAmount;
      if (d.status === 'Paid') sum.totalPaid += d.feeAmount;
      sum.totalExpenses += d.expenseAmount;
      sum.dealCount++;
    }
    const cents = (n: number) => Math.round(n * 100) / 100;
    return [...sums.values()]
      .sort((a, b) => a.currency.localeCompare(b.currency))
      .map((s) => ({
        ...s,
        totalContracted: cents(s.totalContracted),
        totalPaid: cents(s.totalPaid),
        totalExpenses: cents(s.totalExpenses),
        netProjected: cents(s.totalContracted - s.totalExpenses),
      }));
  }

  // --- Publish Checklist Templates ---
  applyChecklistTemplate(projectId: string, templateName: string): ChecklistItem[] {
    if (!this.getProject(projectId)) throw new Error('Project not found.');
    const items = Object.hasOwn(PUBLISH_CHECKLIST_TEMPLATES, templateName) ? PUBLISH_CHECKLIST_TEMPLATES[templateName] : undefined;
    if (!items) throw new Error(`Unknown checklist template: ${templateName}`);
    const existing = this.listChecklistItems(projectId);
    let order = Math.max(0, ...existing.map((e) => e.sortOrder)) + 1;
    const stmt = this.db.prepare(
      'INSERT INTO checklist_items (id, project_id, template_name, label, completed, sort_order) VALUES (?, ?, ?, ?, 0, ?)'
    );
    for (const label of items) {
      if (existing.some((e) => e.label === label)) continue;
      stmt.run(`chk-${crypto.randomBytes(4).toString('hex')}`, projectId, templateName, label, order++);
    }
    return this.listChecklistItems(projectId);
  }

  toggleChecklistItem(id: string, completed?: boolean): ChecklistItem | null {
    const cur = this.listChecklistItems().find((c) => c.id === id);
    if (!cur) return null;
    this.db.prepare('UPDATE checklist_items SET completed = ? WHERE id = ?').run((completed ?? !cur.completed) ? 1 : 0, id);
    return this.listChecklistItems().find((c) => c.id === id) || null;
  }

  deleteChecklistItem(id: string): boolean {
    return Number(this.db.prepare('DELETE FROM checklist_items WHERE id = ?').run(id).changes) > 0;
  }

  listChecklistItems(projectId?: string): ChecklistItem[] {
    const rows = (
      projectId
        ? this.db.prepare('SELECT * FROM checklist_items WHERE project_id = ? ORDER BY sort_order ASC').all(projectId)
        : this.db.prepare('SELECT * FROM checklist_items ORDER BY sort_order ASC').all()
    ) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      projectId: String(r.project_id),
      templateName: String(r.template_name),
      label: String(r.label),
      completed: Number(r.completed) === 1,
      sortOrder: Number(r.sort_order),
    }));
  }

  // --- Export & Backup/Restore ---
  exportScheduleCsv(): string {
    // A spreadsheet would run text that starts like a formula.
    const esc = (v: string | number) => `"${String(v).replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""')}"`;
    const header = ['ID', 'Title', 'Platform', 'Status', 'ScheduledDate', 'WordCount', 'EstDurationSec'];
    const lines = [header.map(esc).join(',')];
    for (const p of this.listProjects()) {
      lines.push([p.id, p.title, p.platform, p.status, p.scheduledDate, p.wordCount, p.estDurationSec].map(esc).join(','));
    }
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  exportSnapshot(): StudioSnapshot {
    return {
      format: 'creatordesk-backup-v1',
      exportedUtc: new Date().toISOString(),
      projects: this.listProjects(),
      ideas: this.listIdeas(),
      templates: this.listTemplates(),
      media: this.listMediaAssets(),
      shots: this.listShots(),
      sponsors: this.listSponsors(),
      checklists: this.listChecklistItems(),
    };
  }

  importSnapshot(
    snapshot: StudioSnapshot,
    mode: 'replace' | 'merge' = 'replace'
  ): { restoredProjects: number; restoredShots: number; restoredSponsors: number; restoredChecklists: number } {
    if (!snapshot || snapshot.format !== 'creatordesk-backup-v1' || !Array.isArray(snapshot.projects)) {
      throw new Error('Invalid CreatorDesk backup snapshot format.');
    }
    const records = (name: keyof StudioSnapshot): RecordReader[] => {
      const list = snapshot[name] ?? [];
      if (!Array.isArray(list)) throw new Error(`Invalid CreatorDesk backup: ${name}.`);
      return list.map((record) => new RecordReader(record, name));
    };
    // An existing row is updated in place. INSERT OR REPLACE would delete it first, and with it the
    // shots, media and checklists that belong to the project.
    const upsert = (table: string, columns: string[]) => {
      const rest = columns.filter((c) => c !== 'id');
      return this.db.prepare(
        `INSERT INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})
         ON CONFLICT(id) DO UPDATE SET ${rest.map((c) => `${c} = excluded.${c}`).join(', ')}`
      );
    };

    this.db.exec('BEGIN IMMEDIATE');
    try {
      if (mode === 'replace') {
        this.db.exec('DELETE FROM checklist_items; DELETE FROM shots; DELETE FROM media_assets; DELETE FROM sponsors; DELETE FROM ideas; DELETE FROM projects;');
        if (Array.isArray(snapshot.templates)) this.db.exec('DELETE FROM templates;');
      }

      const project = upsert('projects', ['id', 'title', 'platform', 'status', 'scheduled_date', 'hook', 'body', 'cta', 'hashtags', 'prompt_notes', 'created_utc']);
      for (const r of records('projects')) {
        project.run(r.id('id'), r.text('title'), r.text('platform'), r.oneOf('status', STAGES), r.date('scheduledDate'), r.text('hook', ''), r.text('body', ''), r.text('cta', ''), r.text('hashtags', ''), r.text('promptNotes', ''), r.time('createdUtc'));
      }
      const known = new Set(this.listProjects().map((p) => p.id));
      const owner = (r: RecordReader) => {
        const id = r.id('projectId');
        if (!known.has(id)) throw new Error('Invalid CreatorDesk backup: a record belongs to a missing project.');
        return id;
      };

      const idea = upsert('ideas', ['id', 'title', 'platform', 'hook_note', 'impact_score', 'effort_score', 'promoted_project_id', 'created_utc']);
      for (const r of records('ideas')) {
        idea.run(r.id('id'), r.text('title'), r.text('platform'), r.text('hookNote', ''), r.number('impactScore', 1, 5, 4), r.number('effortScore', 1, 5, 2), r.id('promotedProjectId', true), r.time('createdUtc'));
      }
      const template = upsert('templates', ['id', 'kind', 'name', 'platform', 'body']);
      const own = new Set(this.listTemplates().map((x) => JSON.stringify([x.kind, x.name, x.platform, x.body])));
      for (const r of records('templates')) {
        // Every studio starts with the same templates, under ids of its own.
        if (own.has(JSON.stringify([r.text('kind'), r.text('name'), r.text('platform'), r.text('body', '')]))) continue;
        template.run(r.id('id'), r.text('kind'), r.text('name'), r.text('platform'), r.text('body', ''));
      }

      const media = upsert('media_assets', ['id', 'project_id', 'file_name', 'media_type', 'width_px', 'height_px', 'size_bytes', 'spec_status', 'spec_note', 'indexed_utc']);
      for (const r of records('media')) {
        media.run(r.id('id'), owner(r), r.text('fileName', ''), r.text('mediaType', 'video'), r.number('widthPx', -LIMIT, LIMIT, 0), r.number('heightPx', -LIMIT, LIMIT, 0), r.number('sizeBytes', -LIMIT, LIMIT, 0), r.oneOf('specStatus', ['Pass', 'Warning', 'Fail']), r.text('specNote', ''), r.time('indexedUtc'));
      }
      const shot = upsert('shots', ['id', 'project_id', 'section_key', 'shot_type', 'description', 'camera_note', 'duration_sec', 'completed', 'sort_order', 'created_utc']);
      for (const r of records('shots')) {
        shot.run(r.id('id'), owner(r), r.oneOf('sectionKey', SHOT_SECTIONS), r.oneOf('shotType', SHOT_TYPES), r.text('description'), r.text('cameraNote', ''), r.number('durationSec', 1, 3600, 5), r.flag('completed'), r.number('sortOrder', 0, 1e9, 1), r.time('createdUtc'));
      }
      const sponsor = upsert('sponsors', ['id', 'project_id', 'brand', 'deliverable', 'status', 'fee_amount', 'expense_amount', 'currency', 'due_date', 'notes', 'created_utc']);
      for (const r of records('sponsors')) {
        const currency = r.text('currency', 'USD');
        // Version 1.1.0 took any six characters as a currency.
        if (currency.length > 12) throw new Error('Invalid CreatorDesk backup: sponsors.currency.');
        // A deal outlives its project, so its project may be missing.
        sponsor.run(r.id('id'), r.id('projectId', true), r.text('brand'), r.text('deliverable'), r.oneOf('status', SPONSOR_STATUSES), r.number('feeAmount', 0, LIMIT, 0), r.number('expenseAmount', 0, LIMIT, 0), currency, r.date('dueDate'), r.text('notes', ''), r.time('createdUtc'));
      }
      const check = upsert('checklist_items', ['id', 'project_id', 'template_name', 'label', 'completed', 'sort_order']);
      for (const r of records('checklists')) check.run(r.id('id'), owner(r), r.text('templateName', 'Custom'), r.text('label'), r.flag('completed'), r.number('sortOrder', 0, 1e9, 1));

      this.db.exec('COMMIT');
      return {
        restoredProjects: snapshot.projects.length,
        restoredShots: (snapshot.shots || []).length,
        restoredSponsors: (snapshot.sponsors || []).length,
        restoredChecklists: (snapshot.checklists || []).length,
      };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /** False when there are projects already; nothing is added then. */
  seedSampleStudio(): boolean {
    if (this.listProjects().length > 0) return false;
    const p1 = this.addProject({
      title: 'Building a Zero-Cloud Local AI Desk',
      platform: 'YouTube',
      status: 'Editing',
      scheduledDate: '2026-12-26',
      hook: 'What if your entire video studio ran locally with zero subscriptions and zero OAuth risks?',
      body: '[Setup] Today we walk through planning our content calendar and drafting structured scripts with live spoken timing.\n[Walkthrough] Watch how teleprompter cues, shot-lists, and offline resolution checks lock together without cloud lag.',
      cta: 'Download the open-source checklist in the description and share your setup below.',
      hashtags: '#localfirst #opensource #creatorworkflow',
      promptNotes: 'Keep B-roll cuts under 4 seconds during the hardware overview.',
    });
    const p2 = this.addProject({
      title: '60s Lighting Fix for Desk Setups',
      platform: 'TikTok',
      status: 'Filming',
      scheduledDate: '2026-12-27',
      hook: 'Stop pointing your key light straight at your glasses — try this 45-degree bounce instead.',
      body: 'Move the softbox two feet higher and dial warmth to 4500K for instant skin-tone balance.',
      cta: 'Save this clip for your next shoot.',
      hashtags: '#tiktoktips #lighting #desksetup',
    });
    const p3 = this.addProject({
      title: '2027 Gear & Workflow Carousel',
      platform: 'Instagram',
      status: 'Ready',
      scheduledDate: '2026-12-29',
      hook: '5 offline tools that replaced $60/month in creator subscriptions.',
      body: 'Slide 1: Storyboard calendar. Slide 2: Script WPM timer. Slide 3: Shot-list & B-roll tracker.',
      cta: 'Bookmark for Q1 planning.',
      hashtags: '#instagramcarousel #indiecreator',
    });
    this.addProject({
      title: 'Behind the Scenes: Audio Cleanup',
      platform: 'YouTube',
      status: 'Published',
      scheduledDate: '2026-12-20',
      hook: 'Here is how we removed fan noise without paying for cloud plugins.',
      body: 'Spectral subtraction plus gentle 80 Hz high-pass filter.',
      cta: 'Full preset notes linked below.',
    });

    this.addIdea('Color Grading LUTs for Warm Sandstone Look', 'YouTube', 'Show before/after split screen in first 3 seconds.', 5, 2);
    this.addIdea('Turkish Subtitles Workflow in 2 Minutes', 'TikTok', 'Compare manual vs SRT auto-timing.', 4, 1);

    this.addMediaAsset({ projectId: p1.id, fileName: 'yt_thumb_v2.png', mediaType: 'image', widthPx: 1920, heightPx: 1080, sizeBytes: 482000 });
    this.addMediaAsset({ projectId: p2.id, fileName: 'reel_lighting_cut.mp4', mediaType: 'video', widthPx: 1080, heightPx: 1920, sizeBytes: 18400000 });
    this.addMediaAsset({ projectId: p3.id, fileName: 'ig_slide_01.png', mediaType: 'image', widthPx: 1080, heightPx: 1350, sizeBytes: 315000 });

    // Shots for p1
    this.addShot({ projectId: p1.id, sectionKey: 'hook', shotType: 'A-Roll', description: 'Desk wide shot with warm key light', cameraNote: '24mm f/2.0', durationSec: 6, completed: true });
    this.addShot({ projectId: p1.id, sectionKey: 'body', shotType: 'B-Roll', description: 'Close-up keyboard typing on local studio UI', cameraNote: '50mm macro 60fps', durationSec: 4, completed: true });
    this.addShot({ projectId: p1.id, sectionKey: 'body', shotType: 'Screen', description: 'Teleprompter mirror mode screen capture', cameraNote: '1080p60 lossless', durationSec: 8, completed: false });
    this.addShot({ projectId: p1.id, sectionKey: 'cta', shotType: 'Overlay', description: 'Lower-third GitHub repo card', cameraNote: 'Alpha PNG', durationSec: 5, completed: false });

    // Sponsors
    this.addSponsor({ projectId: p1.id, brand: 'NordicAudio Labs', deliverable: '60s mid-roll integration + pinned link', status: 'Approved', feeAmount: 1200, expenseAmount: 140, currency: 'USD', dueDate: '2026-12-26', notes: 'Mention low-noise preamp.' });
    this.addSponsor({ projectId: p2.id, brand: 'LumaKey Studio', deliverable: 'Softbox lighting mention in TikTok', status: 'Paid', feeAmount: 450, expenseAmount: 35, currency: 'USD', dueDate: '2026-12-27', notes: 'Invoice #1042 settled.' });

    // Checklist for p1
    this.applyChecklistTemplate(p1.id, 'YouTube 16:9 Launch');
    const chk = this.listChecklistItems(p1.id);
    if (chk[0]) this.toggleChecklistItem(chk[0].id);
    if (chk[1]) this.toggleChecklistItem(chk[1].id);
    return true;
  }
}
