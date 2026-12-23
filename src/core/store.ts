import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const STAGES = ['Idea', 'Scripting', 'Filming', 'Editing', 'Ready', 'Published'] as const;
export type Stage = (typeof STAGES)[number];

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

  // Default: YouTube 16:9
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
    title: string;
    platform?: string;
    status?: Stage;
    scheduledDate?: string;
    hook?: string;
    body?: string;
    cta?: string;
    hashtags?: string;
    promptNotes?: string;
  }): ContentProject {
    const title = (input.title || '').trim();
    if (!title) throw new Error('Project title is required.');
    const status: Stage = STAGES.includes(input.status as Stage) ? (input.status as Stage) : 'Idea';
    const id = `prj-${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO projects (id, title, platform, status, scheduled_date, hook, body, cta, hashtags, prompt_notes, created_utc)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        title,
        (input.platform || 'YouTube').trim(),
        status,
        (input.scheduledDate || '').trim(),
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
    const nextStatus = patch.status && STAGES.includes(patch.status) ? patch.status : cur.status;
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
        patch.scheduledDate ?? cur.scheduledDate,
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
    const dur = estimateSpokenDuration(`${hook} ${body} ${cta}`);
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

  addIdea(title: string, platform: string, hookNote: string, impactScore = 4, effortScore = 2): IdeaItem {
    if (!title.trim()) throw new Error('Idea title is required.');
    const id = `idea-${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO ideas (id, title, platform, hook_note, impact_score, effort_score, promoted_project_id, created_utc)
         VALUES (?, ?, ?, ?, ?, ?, '', ?)`
      )
      .run(id, title.trim(), platform.trim() || 'YouTube', hookNote || '', Math.min(5, Math.max(1, impactScore)), Math.min(5, Math.max(1, effortScore)), now);
    return this.listIdeas().find((x) => x.id === id)!;
  }

  promoteIdea(ideaId: string, scheduledDate = ''): { idea: IdeaItem; project: ContentProject } {
    const idea = this.listIdeas().find((x) => x.id === ideaId);
    if (!idea) throw new Error('Idea not found.');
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

  exportScheduleCsv(): string {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const header = ['ID', 'Title', 'Platform', 'Status', 'ScheduledDate', 'WordCount', 'EstDurationSec'];
    const lines = [header.map(esc).join(',')];
    for (const p of this.listProjects()) {
      lines.push([p.id, p.title, p.platform, p.status, p.scheduledDate, p.wordCount, p.estDurationSec].map(esc).join(','));
    }
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
  }

  seedSampleStudio(): void {
    if (this.listProjects().length > 0) return;
    const p1 = this.addProject({
      title: 'Building a Zero-Cloud Local AI Desk',
      platform: 'YouTube',
      status: 'Editing',
      scheduledDate: '2026-12-26',
      hook: 'What if your entire video studio ran locally with zero subscriptions and zero OAuth risks?',
      body: 'Today we walk through planning our content calendar, drafting structured scripts with live spoken timing, and checking every export resolution offline.',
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
      body: 'Slide 1: Storyboard calendar. Slide 2: Script WPM timer. Slide 3: Batch renamer.',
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
  }
}
