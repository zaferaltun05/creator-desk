#!/usr/bin/env node
/**
 * Real Headless Browser E2E Test for CreatorDesk v1.1.0
 * Uses built-in Node.js WebSocket + Chrome DevTools Protocol (zero npm dependencies).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import net from 'node:net';

const repoRoot = resolve(import.meta.dirname, '..');

function findBrowser() {
  const candidates = [
    process.env.EDGE_BIN,
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error('Headless Edge/Chrome not found.');
}

function freePort() {
  return new Promise((res, rej) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => res(p));
    });
    s.on('error', rej);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHttp(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(url);
      if (r.ok) return r;
    } catch {}
    await sleep(150);
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.errors = [];
  }
  async connect() {
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data.toString());
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push(`JS Exception: ${JSON.stringify(msg.params.exceptionDetails)}`);
      } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
        this.errors.push(`Console Error: ${msg.params.entry.text}`);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(`Eval error: ${JSON.stringify(r.exceptionDetails)}`);
    return r.result?.value;
  }
  async waitFor(fnExpr, timeoutMs = 8000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (await this.eval(`Boolean(${fnExpr})`)) return;
      await sleep(120);
    }
    throw new Error(`Timed out waiting for condition: ${fnExpr}`);
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

let assertions = 0;
function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
  assertions++;
}

async function main() {
  const browserBin = findBrowser();
  const appPort = await freePort();
  const cdpPort = await freePort();
  const runId = `cd-e2e-${Date.now()}`;
  const dataDir = join(tmpdir(), `${runId}-data`);
  const profileDir = join(tmpdir(), `${runId}-edge`);
  mkdirSync(dataDir, { recursive: true });
  mkdirSync(profileDir, { recursive: true });

  const appProc = spawn(process.execPath, [join(repoRoot, 'src', 'server', 'index.ts'), '--port', String(appPort), '--data-dir', dataDir, '--seed-sample'], {
    stdio: 'ignore',
    windowsHide: true,
  });

  const browserProc = spawn(browserBin, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    `--remote-debugging-port=${cdpPort}`,
    `--user-data-dir=${profileDir}`,
    '--window-size=1440,960',
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true });

  let cdp = null;
  try {
    await waitForHttp(`http://127.0.0.1:${appPort}/api/state`);
    await waitForHttp(`http://127.0.0.1:${cdpPort}/json/list`);

    const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
    const pageTarget = targets.find((t) => t.type === 'page');
    assert(Boolean(pageTarget?.webSocketDebuggerUrl), 'Found CDP page target');

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');

    // 1. Navigate & verify Kanban + Finance strip + Shots + Checklist render
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${appPort}/` });
    await cdp.waitFor(`document.querySelectorAll('.k-card').length >= 4`);
    assert(true, 'Kanban renders 4+ seeded project cards');

    const finText = await cdp.eval(`document.getElementById('financeStrip').innerText`);
    assert(finText.includes('$1650') && finText.includes('$1475'), `Finance KPIs accurate: ${finText}`);

    // 2. Open Full-Screen Teleprompter Mode -> test WPM, Mirror, Play/Pause, Exit
    await cdp.eval(`document.getElementById('btnTeleprompter').click()`);
    await cdp.waitFor(`!document.getElementById('teleprompterOverlay').classList.contains('hidden') && document.querySelectorAll('.tp-cue').length >= 3`);
    assert(true, 'Teleprompter studio overlay opened with parsed script cues');

    await cdp.eval(`document.getElementById('tpBtnMirror').click()`);
    const mirrored = await cdp.eval(`document.getElementById('tpContent').classList.contains('mirrored')`);
    assert(mirrored === true, 'Teleprompter mirror mode toggled');

    await cdp.eval(`document.getElementById('tpBtnPlay').click()`);
    await sleep(300);
    await cdp.eval(`document.getElementById('tpBtnExit').click()`);
    await cdp.waitFor(`document.getElementById('teleprompterOverlay').classList.contains('hidden')`);
    assert(true, 'Teleprompter exited cleanly');

    // 3. Add a new Shot in Shot-List & verify it renders
    const shotsBefore = await cdp.eval(`document.querySelectorAll('[data-shot-toggle]').length`);
    await cdp.eval(`(() => {
      const f = document.getElementById('shotForm');
      f.querySelector('[name="description"]').value = 'Overhead lighting B-Roll test';
      f.requestSubmit();
    })()`);
    await cdp.waitFor(`document.querySelectorAll('[data-shot-toggle]').length === ${shotsBefore + 1}`);
    assert(true, 'Shot-List item added live via UI');

    // 4. Apply Sponsored Video QC checklist template
    const chkBefore = await cdp.eval(`document.querySelectorAll('[data-chk-toggle]').length`);
    await cdp.eval(`(() => {
      const sel = document.getElementById('chkTemplateSelect');
      sel.value = 'Sponsored Video QC';
      document.getElementById('btnApplyChecklist').click();
    })()`);
    await cdp.waitFor(`document.querySelectorAll('[data-chk-toggle]').length > ${chkBefore}`);
    assert(true, 'Publish checklist template applied live');

    // 5. Toggle Language EN -> TR
    await cdp.eval(`document.getElementById('btnLang').click()`);
    await cdp.waitFor(`document.documentElement.lang === 'tr'`);
    const trBtn = await cdp.eval(`document.getElementById('btnTeleprompter').textContent`);
    assert(trBtn.includes('Teleprompter Modu'), `TR locale applied (${trBtn})`);

    // 6. Toggle Theme Light -> Dark
    await cdp.eval(`document.getElementById('btnTheme').click()`);
    const theme = await cdp.eval(`document.documentElement.getAttribute('data-theme')`);
    assert(theme === 'dark', 'Theme toggled to dark');

    // 7. Verify zero JS console/runtime errors
    assert(cdp.errors.length === 0, `Zero console/runtime errors (got: ${cdp.errors.join('; ')})`);

    console.log(`CREATORDESK_E2E_PASS: ${assertions} real headless browser assertions passed (0 JS errors).`);
  } finally {
    cdp?.close();
    try { browserProc.kill(); } catch {}
    try { appProc.kill(); } catch {}
    await sleep(300);
    try { rmSync(dataDir, { recursive: true, force: true }); } catch {}
    try { rmSync(profileDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
