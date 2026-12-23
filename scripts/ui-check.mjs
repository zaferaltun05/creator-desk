#!/usr/bin/env node
/**
 * Checks CreatorDesk in a real headless browser.
 * node scripts/ui-check.mjs [--app <folder with src/>] [--shots]   EDGE_BIN=<path> selects another Chromium browser.
 * Uses built-in Node.js WebSocket + Chrome DevTools Protocol (zero npm dependencies).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import net from 'node:net';

const repoRoot = resolve(import.meta.dirname, '..');
const appRoot = process.argv.includes('--app') ? resolve(process.argv[process.argv.indexOf('--app') + 1]) : repoRoot;
const shots = process.argv.includes('--shots');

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
  mkdirSync(join(repoRoot, 'releases'), { recursive: true });
  const work = mkdtempSync(join(repoRoot, 'releases', 'ui-'));
  const dataDir = join(work, 'data');
  const profileDir = join(work, 'profile');
  const downloads = join(work, 'downloads');
  for (const dir of [dataDir, profileDir, downloads]) mkdirSync(dir);

  const appProc = spawn(process.execPath, [join(appRoot, 'src', 'server', 'index.ts'), '--port', String(appPort), '--data-dir', dataDir, '--seed-sample'], {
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

    const $ = (id) => `document.getElementById('${id}')`;
    const click = (id) => cdp.eval(`${$(id)}.click()`);
    const count = (selector, n) => cdp.waitFor(`document.querySelectorAll(${JSON.stringify(selector)}).length === ${n}`);
    const text = (id, part) => cdp.waitFor(`${$(id)}.innerText.includes(${JSON.stringify(part)})`);
    const state = async () => (await fetch(`http://127.0.0.1:${appPort}/api/state`)).json();
    const key = async (k, code = k) => {
      const more = k === ' ' ? { text: ' ' } : {};
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, ...more });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code });
    };
    /** Fills fields as a person would, so that the page hears of it. */
    const fill = (form, values) => cdp.eval(`(() => {
      const form = ${$(form)};
      for (const [name, value] of Object.entries(${JSON.stringify(values)})) {
        form.elements[name].value = value;
        form.elements[name].dispatchEvent(new Event('input', { bubbles: true }));
      }
    })()`);
    const submit = (form) => cdp.eval(`${$(form)}.requestSubmit()`);
    const answer = async (value) => {
      await cdp.waitFor(`${$('askModal')}.open`);
      await cdp.eval(`document.querySelector('#askButtons [data-answer="${value}"]').click()`);
    };
    const selected = () => cdp.eval(`document.querySelector('.k-card.active .k-title')?.textContent`);
    async function shot(name) {
      await cdp.waitFor(`${$('toast')}.classList.contains('hidden')`);
      await sleep(300);
      const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(repoRoot, 'docs/screenshots', name), Buffer.from(data, 'base64'));
    }

    // 1. The sample studio
    await cdp.send('Page.navigate', { url: `http://127.0.0.1:${appPort}/` });
    await count('.k-card', 4);
    const finText = await cdp.eval(`${$('financeStrip')}.innerText`);
    assert(finText.includes('$1,650') && finText.includes('$1,475'), `Sums of the sample: ${finText}`);
    await cdp.eval(`[...document.querySelectorAll('.k-card')].find((c) => c.innerText.includes('Zero-Cloud')).click()`);
    if (shots) await shot('creatordesk-light-en.png');

    // 2. Teleprompter: the due words stand at the reading line, at any speed, and unsaved text is used
    await fill('scriptForm', { hook: 'A hook that was never saved by hand' });
    assert(await cdp.eval(`!${$('draftNote')}.classList.contains('hidden')`), 'Unsaved text is marked');
    await click('btnTeleprompter');
    await cdp.waitFor(`!${$('teleprompterOverlay')}.classList.contains('hidden') && document.querySelectorAll('.tp-cue').length === 4`);
    assert(await cdp.eval(`document.querySelector('.tp-cue').innerText.includes('never saved')`), 'The teleprompter shows the text of the form');
    const offset = () => cdp.eval(`(() => {
      const line = ${$('tpGuide')}.getBoundingClientRect().top;
      const box = document.querySelector('.tp-cue.active').getBoundingClientRect();
      return line >= box.top - 3 && line <= box.bottom + 40;
    })()`);
    assert(await offset(), 'The first words start at the reading line');
    await key('m', 'KeyM');
    assert(await cdp.eval(`${$('tpContent')}.classList.contains('mirrored')`), 'M mirrors the text');
    await key('m', 'KeyM');
    for (let i = 0; i < 12; i++) await key('ArrowUp');
    await cdp.waitFor(`${$('tpWpmVal')}.textContent === '260'`);
    await key(' ', 'Space');
    await cdp.waitFor(`document.querySelectorAll('.tp-cue')[1].classList.contains('active')`, 15000);
    assert(await offset(), 'The active words stay at the reading line while it runs');
    if (shots) await shot('creatordesk-teleprompter-en.png');
    await key(' ', 'Space');
    const stopped = await cdp.eval(`${$('tpStage')}.scrollTop`);
    await sleep(400);
    assert(await cdp.eval(`${$('tpStage')}.scrollTop`) === stopped, 'Space pauses');
    const cue = await cdp.eval(`${$('tpActiveSection')}.textContent`);
    await key('ArrowDown');
    await cdp.waitFor(`${$('tpWpmVal')}.textContent === '250'`);
    await sleep(200);
    assert(await cdp.eval(`${$('tpActiveSection')}.textContent`) === cue, 'A new speed keeps the place in the script');
    await key('Escape');
    await cdp.waitFor(`${$('teleprompterOverlay')}.classList.contains('hidden') && !document.querySelector('[inert]')`);

    // 3. Typed text survives other actions, a change of the project and of the language
    await fill('scriptForm', { body: 'typed <b>and</b> not saved' });
    await fill('shotForm', { description: 'Overhead light' });
    const before = await cdp.eval(`document.querySelectorAll('[data-shot-toggle]').length`);
    await submit('shotForm');
    await count('[data-shot-toggle]', before + 1);
    await cdp.eval(`[...document.querySelectorAll('.k-card')].find((c) => !c.classList.contains('active')).click()`);
    await cdp.eval(`[...document.querySelectorAll('.k-card')].find((c) => c.innerText.includes('Zero-Cloud')).click()`);
    assert(await cdp.eval(`${$('scriptForm')}.elements.body.value`) === 'typed <b>and</b> not saved', 'Unsaved text survives a redraw');
    await submit('scriptForm');
    await cdp.waitFor(`${$('draftNote')}.classList.contains('hidden')`);
    assert((await state()).projects.some((p) => p.body === 'typed <b>and</b> not saved'), 'The script is saved');

    // 4. Checklist
    const checks = await cdp.eval(`document.querySelectorAll('[data-chk-toggle]').length`);
    await cdp.eval(`${$('chkTemplateSelect')}.value = 'Sponsored Video QC'`);
    await click('btnApplyChecklist');
    await count('[data-chk-toggle]', checks + 4);
    assert(true, 'A checklist template is applied');

    // 5. A new project and a promoted idea are selected, even while another platform is filtered
    await cdp.eval(`document.querySelector('[data-platform="TikTok"]').click()`);
    await count('.k-card', 1);
    await click('btnNewProject');
    await fill('newProjectForm', { title: 'My first video', platform: 'YouTube' });
    await submit('newProjectForm');
    await count('.k-card', 5);
    assert(await selected() === 'My first video', `The new project is selected (${await selected()})`);
    await cdp.eval(`document.querySelector('[data-platform="Instagram"]').click()`);
    await cdp.eval(`[...document.querySelectorAll('#ideasList .list-row')].find((r) => r.innerText.includes('Turkish')).querySelector('[data-promote]').click()`);
    await count('.k-card', 6);
    assert((await selected()).startsWith('Turkish Subtitles'), `The promoted idea is selected (${await selected()})`);

    // 6. Sponsors: two currencies stay apart; names cannot inject markup
    await click('btnAddSponsor');
    await fill('newSponsorForm', { brand: '<img src=x onerror=alert(1)>', deliverable: 'Mention', feeAmount: '500', currency: 'TRY', status: 'Paid' });
    await submit('newSponsorForm');
    await count('.finance-strip', 2);
    assert(await cdp.eval(`${$('sponsorsList')}.querySelector('img') === null && ${$('sponsorsList')}.innerText.includes('<img')`), 'Names are shown as text');

    // 7. Media: sizes are checked against the platform of the project
    await click('btnAddMedia');
    await fill('newMediaForm', { fileName: 'wide.png', widthPx: '1920', heightPx: '1080' });
    await submit('newMediaForm');
    await text('mediaList', 'Expected 9:16 vertical, got 1920x1080');
    assert(true, 'A wide picture does not fit TikTok');

    // 8. Deleting asks first
    await click('btnDeleteProject');
    await answer('');
    await sleep(200);
    assert((await state()).projects.length === 6, 'Cancel keeps the project');
    await click('btnDeleteProject');
    await answer('yes');
    await count('.k-card', 5);
    await text('ideasList', 'Turkish Subtitles');
    assert(true, 'The idea of a deleted project returns');

    // 9. Backup and restore through the page
    await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
    const backup = join(downloads, 'creatordesk-backup.zip');
    await click('btnBackupZip');
    for (let i = 0; i < 50 && !existsSync(backup); i++) await sleep(100);
    assert(existsSync(backup), 'The backup is downloaded');
    await sleep(300);
    const chooseFile = async (file) => {
      const { root } = await cdp.send('DOM.getDocument');
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#restoreZipInput' });
      await cdp.send('DOM.setFileInputFiles', { nodeId, files: [file] });
    };
    await click('btnDeleteProject');
    await answer('yes');
    await count('.k-card', 4);
    await chooseFile(backup);
    await answer('merge');
    await count('.k-card', 5);
    assert(true, 'Merge brings the deleted project back');
    const broken = join(downloads, 'broken.zip');
    writeFileSync(broken, 'this is no archive at all, only some text');
    await chooseFile(broken);
    await answer('replace');
    await cdp.waitFor(`${$('toast')}.classList.contains('error')`);
    assert((await state()).projects.length === 5, 'A broken backup is refused and changes nothing');

    // 10. Turkish, dark
    await click('btnLang');
    await cdp.waitFor(`document.documentElement.lang === 'tr'`);
    await click('btnTheme');
    assert(await cdp.eval(`document.documentElement.dataset.theme`) === 'dark', 'The theme changes');
    const english = ['Shot', 'Approved', 'Editing', 'Scripting', 'Save', 'Hook (', 'Impact', 'Expected', 'Add ', 'undefined'];
    const shown = await cdp.eval(`(() => {
      const copy = document.body.cloneNode(true);
      copy.querySelectorAll('.k-title, .item-text, #sponsorsList strong, #sponsorsList .muted, #calendarList .grow, #ideasList strong, #mediaList strong, textarea, script').forEach((e) => e.remove());
      return copy.textContent + [...document.querySelectorAll('[placeholder],[aria-label]')].filter((e) => !e.dataset.del && !e.dataset.sponsorStatus).map((e) => (e.placeholder ?? '') + ' ' + e.getAttribute('aria-label')).join(' ');
    })()`);
    assert(!english.some((w) => shown.includes(w)), `Nothing stays English in Turkish: ${english.filter((w) => shown.includes(w))}`);
    if (shots) {
      await cdp.eval(`[...document.querySelectorAll('.k-card')].find((c) => c.innerText.includes('Lighting')).click()`);
      await cdp.eval(`document.querySelector('[data-id="' + ${JSON.stringify((await state()).sponsors.find((s) => s.brand.includes('<img')).id)} + '"]').click()`);
      await answer('yes');
      await count('.finance-strip', 1);
      await shot('creatordesk-dark-tr.png');
    }

    for (const width of [1440, 1000, 390]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
      assert(await cdp.eval(`document.documentElement.scrollWidth <= innerWidth + 1`), `Fits into ${width} px`);
    }

    // Refused requests of the steps above are written to the console by the browser itself
    cdp.errors = cdp.errors.filter((e) => !e.includes('status of 400'));
    assert(cdp.errors.length === 0, `Zero console/runtime errors (got: ${cdp.errors.join('; ')})`);

    console.log(`CREATORDESK_E2E_PASS: ${assertions} real headless browser assertions passed (0 JS errors).`);
  } finally {
    cdp?.close();
    try { browserProc.kill(); } catch {}
    try { appProc.kill(); } catch {}
    await sleep(300);
    rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
