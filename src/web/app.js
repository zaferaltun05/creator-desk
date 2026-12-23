(() => {
  'use strict';
  const qs = new URLSearchParams(location.search);
  const pick = (value, allowed) => (allowed.includes(value) ? value : null);
  let state = null;
  let selectedId = null;
  let platformFilter = '';
  let lang = pick(qs.get('lang'), ['en', 'tr']) || pick(localStorage.getItem('cd_lang'), ['en', 'tr']) || 'en';
  let theme = pick(qs.get('theme'), ['light', 'dark']) || pick(localStorage.getItem('cd_theme'), ['light', 'dark']) || 'light';
  let dict = {};
  /** Script fields that were typed but not saved, by project. They survive every redraw. */
  const drafts = new Map();

  const tp = { open: false, playing: false, mirrored: false, wpm: 145, fontSize: 42, elapsedSec: 0, totalSec: 0, cues: [], projectId: null, rafId: null, lastFrameTs: 0, request: 0 };

  const $ = (id) => document.getElementById(id);
  /** Texts of the program that come from the server (stages, states, checklists, errors) are their own keys. */
  const t = (k, values = {}) => (dict[k] ?? k).replace(/\{(\w+)\}/g, (all, name) => values[name] ?? all);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtSec = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const money = (n, currency) => {
    try {
      return new Intl.NumberFormat(lang, { style: 'currency', currency, maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
    } catch {
      return `${n} ${currency}`;
    }
  };
  /** The note of the size check ends with the measured size; the rest is a fixed sentence. */
  const specNote = (note) => {
    const m = /^(.*?)(-?\d+x-?\d+)(\)?)$/.exec(note);
    return m ? t(`${m[1]}{size}${m[3]}`, { size: m[2] }) : t(note);
  };

  function toast(msg, isError = false) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.toggle('error', isError);
    el.classList.remove('hidden');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add('hidden'), isError ? 7000 : 3000);
  }

  async function api(url, method = 'GET', body = undefined) {
    let res;
    try {
      res = await fetch(url, method === 'GET' ? {} : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
    } catch {
      throw new Error(t('errOffline'));
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const text = data.error || `HTTP ${res.status}`;
      throw new Error(url.startsWith('/api/restore') && !(text in dict) ? t('errRestore', { detail: text }) : t(text));
    }
    return data;
  }
  // No action may fail without a word.
  window.addEventListener('unhandledrejection', (e) => {
    e.preventDefault();
    toast(e.reason?.message || String(e.reason), true);
  });

  /** Asks before something is lost. Resolves with the value of the pressed button, '' when cancelled. */
  function ask(title, text, buttons) {
    const dialog = $('askModal');
    $('askTitle').textContent = title;
    $('askText').textContent = text;
    $('askButtons').innerHTML = `<button type="button" class="btn" data-answer="">${esc(t('btnCancel'))}</button>` +
      buttons.map(([value, label]) => `<button type="button" class="btn btn-primary" data-answer="${esc(value)}">${esc(label)}</button>`).join('');
    dialog.returnValue = '';
    $('askButtons').onclick = (e) => {
      const button = e.target.closest('[data-answer]');
      if (button) dialog.close(button.dataset.answer);
    };
    dialog.showModal();
    return new Promise((resolve) => dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true }));
  }

  async function loadLocale() {
    dict = await (await fetch(`/locales/${lang}.json`)).json();
    document.documentElement.lang = lang;
    document.title = t('pageTitle');
    $('btnLang').textContent = lang === 'en' ? 'TR' : 'EN';
    document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nLabel)); });
    document.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
    applyTheme();
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', theme);
    $('btnTheme').textContent = theme === 'dark' ? t('themeLight') : t('themeDark');
  }

  // --- Teleprompter ---
  function activeCueIndex() {
    let index = 0;
    tp.cues.forEach((c, i) => { if (tp.elapsedSec >= c.startSec) index = i; });
    return index;
  }

  /** Puts the words that are due now at the reading line. */
  function showTpPosition() {
    const index = activeCueIndex();
    const cue = tp.cues[index];
    const els = [...$('tpContent').querySelectorAll('[data-cue]')];
    els.forEach((el, i) => el.classList.toggle('active', i === index));
    $('tpActiveSection').textContent = cue ? t(cue.label) : '';
    $('tpTimer').textContent = `${fmtSec(tp.elapsedSec)} / ${fmtSec(tp.totalSec)}`;
    if (!cue || !els[index]) return;
    const stage = $('tpStage');
    const top = (el) => el.getBoundingClientRect().top - stage.getBoundingClientRect().top + stage.scrollTop;
    const start = top(els[index]);
    const end = els[index + 1] ? top(els[index + 1]) : start + els[index].offsetHeight;
    const done = Math.min(1, (tp.elapsedSec - cue.startSec) / (cue.endSec - cue.startSec));
    const line = $('tpGuide').getBoundingClientRect().top - stage.getBoundingClientRect().top;
    stage.scrollTop = start + (end - start) * done - line;
  }

  function setTpPlaying(playing) {
    tp.playing = playing;
    $('tpBtnPlay').textContent = playing ? t('tpPause') : t('tpPlay');
    cancelAnimationFrame(tp.rafId);
    tp.lastFrameTs = 0;
    if (playing) tp.rafId = requestAnimationFrame(tpTick);
  }

  function tpTick(ts) {
    if (!tp.playing) return;
    if (tp.lastFrameTs) tp.elapsedSec = Math.min(tp.totalSec, tp.elapsedSec + Math.min(0.25, (ts - tp.lastFrameTs) / 1000));
    tp.lastFrameTs = ts;
    showTpPosition();
    if (tp.elapsedSec >= tp.totalSec) return setTpPlaying(false);
    tp.rafId = requestAnimationFrame(tpTick);
  }

  function toggleTpPlay() {
    if (!tp.cues.length) return;
    if (!tp.playing && tp.elapsedSec >= tp.totalSec) tp.elapsedSec = 0;
    setTpPlaying(!tp.playing);
  }

  function resetTp() {
    setTpPlaying(false);
    tp.elapsedSec = 0;
    showTpPosition();
  }

  async function openTeleprompter(projectId) {
    // What is read out is what stands in the form.
    if (drafts.has(projectId)) await saveScript(projectId);
    const data = await api(`/api/projects/${encodeURIComponent(projectId)}/teleprompter?wpm=${tp.wpm}`);
    Object.assign(tp, { open: true, projectId, elapsedSec: 0, totalSec: data.totalDurationSec, cues: data.cues });
    $('tpTitle').textContent = data.title;
    $('tpWpm').value = String(tp.wpm);
    $('tpWpmVal').textContent = String(tp.wpm);
    $('tpContent').style.fontSize = `${tp.fontSize}px`;
    $('tpContent').innerHTML = data.cues.map((c, i) => `
      <div class="tp-cue" data-cue="${i}">
        <div class="tp-cue-label">${esc(t(c.label))}</div>
        <div>${esc(c.text)}</div>
      </div>`).join('') || `<div class="tp-cue active">${esc(t('tpEmpty'))}</div>`;
    $('teleprompterOverlay').classList.remove('hidden');
    document.querySelectorAll('body > header, body > section, body > main').forEach((el) => { el.inert = true; });
    setTpPlaying(false);
    showTpPosition();
    $('tpBtnPlay').focus();
  }

  function closeTeleprompter() {
    setTpPlaying(false);
    tp.open = false;
    document.querySelectorAll('[inert]').forEach((el) => { el.inert = false; });
    $('teleprompterOverlay').classList.add('hidden');
    $('btnTeleprompter').focus();
  }

  async function setTpWpm(wpm) {
    tp.wpm = Math.max(80, Math.min(260, wpm));
    $('tpWpm').value = String(tp.wpm);
    $('tpWpmVal').textContent = String(tp.wpm);
    const request = ++tp.request;
    const data = await api(`/api/projects/${encodeURIComponent(tp.projectId)}/teleprompter?wpm=${tp.wpm}`);
    // An answer that was overtaken by a newer one is dropped.
    if (request !== tp.request || !tp.open) return;
    // The speaker stays at the same word; only the time to it changes.
    const index = activeCueIndex();
    const old = tp.cues[index];
    const next = data.cues[index];
    if (old && next) {
      const done = (tp.elapsedSec - old.startSec) / (old.endSec - old.startSec);
      tp.elapsedSec = next.startSec + Math.min(1, done) * (next.endSec - next.startSec);
    }
    tp.totalSec = data.totalDurationSec;
    tp.cues = data.cues;
    showTpPosition();
  }

  // --- Page ---
  /** Redraws replace the elements; the focus, the cursor and a half-written shot must not get lost. */
  function keepInput(draw) {
    const el = document.activeElement;
    const form = el?.closest?.('form');
    const at = el?.id ? `#${el.id}` : el?.dataset?.key ? `[data-key="${CSS.escape(el.dataset.key)}"]` : el?.name && form?.id ? `#${form.id} [name="${el.name}"]` : null;
    let range = null;
    try { range = [el.selectionStart, el.selectionEnd]; } catch { /* no text field */ }
    const shot = $('shotForm') ? { project: $('shotForm').dataset.project, values: [...new FormData($('shotForm'))] } : null;
    draw();
    if (shot && $('shotForm')?.dataset.project === shot.project) for (const [name, value] of shot.values) $('shotForm').elements[name].value = value;
    const next = at && document.querySelector(at);
    if (!next || next === document.activeElement) return;
    next.focus({ preventScroll: true });
    if (range && range[0] !== null && range[0] !== undefined) try { next.setSelectionRange(...range); } catch { /* no text field */ }
  }

  const options = (values, selected) => values.map((v) => `<option value="${esc(v)}" ${v === selected ? 'selected' : ''}>${esc(t(v))}</option>`).join('');
  const platforms = (selected) => options([...new Set(['YouTube', 'TikTok', 'Instagram', selected].filter(Boolean))], selected);
  const removeButton = (kind, id, name) => `<button type="button" class="btn btn-sm" data-key="del-${esc(id)}" data-del="${kind}" data-id="${esc(id)}" aria-label="${esc(t('deleteItem', { name }))}">✕</button>`;
  const empty = (key) => `<div class="empty-state">${esc(t(key))}</div>`;

  function render() {
    if (state) keepInput(draw);
  }

  function draw() {
    const { stages, projects } = state;
    const shown = platformFilter ? projects.filter((p) => p.platform === platformFilter) : projects;
    if (!shown.some((p) => p.id === selectedId)) selectedId = shown[0]?.id ?? null;
    const active = projects.find((p) => p.id === selectedId);

    $('kanbanBoard').innerHTML = stages.map((stage) => {
      const cards = shown.filter((p) => p.status === stage);
      return `
        <div class="kanban-col">
          <div class="kanban-col-head"><span>${esc(t(stage))}</span><span class="badge">${cards.length}</span></div>
          ${cards.map((p) => `
            <button type="button" class="k-card ${p.id === selectedId ? 'active' : ''}" data-key="card-${esc(p.id)}" data-pid="${esc(p.id)}" aria-pressed="${p.id === selectedId}">
              <span class="k-title">${esc(p.title)}${drafts.has(p.id) ? ` <span class="badge">${esc(t('unsaved'))}</span>` : ''}</span>
              <span class="k-meta">
                <span class="badge ${p.status === 'Published' ? 'badge-olive' : ''}">${esc(p.platform)}</span>
                <span class="mono">${esc(p.scheduledDate || '–')}</span>
              </span>
            </button>`).join('')}
        </div>`;
    }).join('');

    $('btnTeleprompter').classList.toggle('hidden', !active);
    $('scriptStats').textContent = active ? t('scriptStats', { words: active.wordCount, time: fmtSec(active.estDurationSec) }) : '';
    $('scriptWorkspace').innerHTML = active ? workspace(active) : empty(projects.length ? 'emptyFilter' : 'emptyProjects');
    if (active && $('chkTemplateSelect').dataset.value) $('chkTemplateSelect').value = $('chkTemplateSelect').dataset.value;

    drawSide();
  }

  function workspace(active) {
    const v = { ...active, ...drafts.get(active.id) };
    const next = state.stages[state.stages.indexOf(active.status) + 1];
    const shots = state.shots.filter((s) => s.projectId === active.id);
    const checks = state.checklists.filter((c) => c.projectId === active.id);
    const done = (list) => `${list.filter((x) => x.completed).length}/${list.length}`;
    return `
      <form id="scriptForm" class="script-form" data-project="${esc(active.id)}">
        <div class="form-row">
          <label class="grow"><span>${esc(t('fieldTitle'))}</span><input name="title" required maxlength="300" value="${esc(v.title)}" /></label>
          <label><span>${esc(t('fieldPlatform'))}</span><select name="platform">${platforms(v.platform)}</select></label>
          <label><span>${esc(t('fieldDate'))}</span><input name="scheduledDate" type="date" value="${esc(v.scheduledDate)}" /></label>
          <label><span>${esc(t('fieldStage'))}</span><select id="stageSelect">${options(state.stages, active.status)}</select></label>
        </div>
        <label><span>${esc(t('fieldHook'))}</span><textarea name="hook" rows="2">${esc(v.hook)}</textarea></label>
        <label><span>${esc(t('fieldBody'))}</span><textarea name="body" rows="5">${esc(v.body)}</textarea></label>
        <label><span>${esc(t('fieldCta'))}</span><input name="cta" value="${esc(v.cta)}" /></label>
        <label><span>${esc(t('fieldHashtags'))}</span><input name="hashtags" value="${esc(v.hashtags)}" /></label>
        <label><span>${esc(t('fieldNotes'))}</span><textarea name="promptNotes" rows="2">${esc(v.promptNotes)}</textarea></label>
        <div class="script-actions">
          <button type="submit" id="btnSave" class="btn btn-primary">${esc(t('btnSaveScript'))}</button>
          <span id="draftNote" class="muted ${drafts.has(active.id) ? '' : 'hidden'}">${esc(t('unsaved'))}</span>
          <span class="grow"></span>
          <button type="button" id="btnDeleteProject" class="btn">${esc(t('btnDeleteProject'))}</button>
          ${next ? `<button type="button" id="btnAdvance" class="btn">${esc(t('btnAdvanceStage', { stage: t(next) }))}</button>` : ''}
        </div>
      </form>

      <div class="sub-panel">
        <div class="section-head"><h2>${esc(t('shotsTitle'))}</h2><span class="badge badge-olive">${done(shots)}</span></div>
        <form id="shotForm" class="inline-form" data-project="${esc(active.id)}">
          <select name="sectionKey" class="select-sm" aria-label="${esc(t('fieldSection'))}">${options(state.shotSections, 'body')}</select>
          <select name="shotType" class="select-sm" aria-label="${esc(t('fieldShotType'))}">${options(state.shotTypes, 'B-Roll')}</select>
          <input name="description" class="inline-input grow" required aria-label="${esc(t('fieldShot'))}" placeholder="${esc(t('fieldShot'))}" />
          <input name="cameraNote" class="inline-input short" aria-label="${esc(t('fieldCamera'))}" placeholder="${esc(t('fieldCamera'))}" />
          <input name="durationSec" class="inline-input tiny" type="number" min="1" max="3600" value="5" required aria-label="${esc(t('fieldSeconds'))}" title="${esc(t('fieldSeconds'))}" />
          <button type="submit" id="btnShot" class="btn btn-sm btn-primary">${esc(t('btnAddShot'))}</button>
        </form>
        <div class="stack-list">
          ${shots.map((s) => `
            <div class="list-row ${s.completed ? 'done' : ''}">
              <label class="check">
                <input type="checkbox" data-key="shot-${esc(s.id)}" data-shot-toggle="${esc(s.id)}" ${s.completed ? 'checked' : ''} />
                <span class="badge">${esc(t(s.sectionKey))}</span><span class="badge badge-olive">${esc(t(s.shotType))}</span>
                <span class="item-text">${esc(s.description)}</span>
                <span class="mono muted">${esc([s.cameraNote, t('seconds', { n: s.durationSec })].filter(Boolean).join(' · '))}</span>
              </label>
              ${removeButton('shots', s.id, s.description)}
            </div>`).join('') || empty('emptyShots')}
        </div>
      </div>

      <div class="sub-panel">
        <div class="section-head"><h2>${esc(t('checklistTitle'))}</h2><span class="badge badge-olive">${done(checks)}</span></div>
        <div class="inline-form">
          <select id="chkTemplateSelect" class="select-sm grow" aria-label="${esc(t('checklistTitle'))}" data-value="${esc($('chkTemplateSelect')?.value ?? '')}">${options(state.checklistTemplates)}</select>
          <button type="button" id="btnApplyChecklist" class="btn btn-sm btn-primary">${esc(t('btnApplyChecklist'))}</button>
        </div>
        <div class="stack-list">
          ${checks.map((c) => `
            <div class="list-row ${c.completed ? 'done' : ''}">
              <label class="check">
                <input type="checkbox" data-key="chk-${esc(c.id)}" data-chk-toggle="${esc(c.id)}" ${c.completed ? 'checked' : ''} />
                <span class="item-text">${esc(t(c.label))}</span>
              </label>
              ${removeButton('checklists', c.id, t(c.label))}
            </div>`).join('') || empty('emptyChecklist')}
        </div>
      </div>`;
  }

  function drawSide() {
    const { projects, ideas, media, sponsors, finance } = state;
    const title = (id) => projects.find((p) => p.id === id)?.title;

    $('financeStrip').innerHTML = finance.map((f) => `
      <div class="finance-strip" data-currency="${esc(f.currency)}">
        ${[['finContracted', f.totalContracted], ['finPaid', f.totalPaid], ['finExpenses', f.totalExpenses], ['finNet', f.netProjected]].map(([key, n]) => `
          <div class="fin-pill ${key === 'finNet' ? 'net' : ''}"><span>${esc(t(key))}</span><strong class="mono">${esc(money(n, f.currency))}</strong></div>`).join('')}
      </div>`).join('');

    $('sponsorsList').innerHTML = sponsors.map((s) => `
      <div class="list-row">
        <div class="grow">
          <strong>${esc(s.brand)}</strong> <span class="mono">${esc(money(s.feeAmount, s.currency))}</span>
          <div class="muted small">${esc([s.deliverable, s.dueDate, title(s.projectId)].filter(Boolean).join(' · '))}</div>
        </div>
        <select class="select-sm" data-key="sp-${esc(s.id)}" data-sponsor-status="${esc(s.id)}" aria-label="${esc(t('statusOf', { name: s.brand }))}">${options(state.sponsorStatuses, s.status)}</select>
        ${removeButton('sponsors', s.id, s.brand)}
      </div>`).join('') || empty('emptySponsors');

    // What comes next stands at the top; the past follows, newest first.
    const now = today();
    const dated = projects.filter((p) => p.scheduledDate).sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
    $('calendarList').innerHTML = [...dated.filter((p) => p.scheduledDate >= now), ...dated.filter((p) => p.scheduledDate < now).reverse()].map((p) => `
      <div class="list-row ${p.scheduledDate < now ? 'muted' : ''}">
        <div class="grow"><strong class="mono">${esc(p.scheduledDate)}</strong> · ${esc(p.title)}</div>
        <span class="badge ${p.status === 'Published' ? 'badge-olive' : ''}">${esc(p.status === 'Published' ? t('Published') : p.scheduledDate < now ? t('overdue') : p.platform)}</span>
      </div>`).join('') || empty('emptyCalendar');

    $('ideasList').innerHTML = ideas.filter((i) => !i.promotedProjectId).map((i) => `
      <div class="list-row">
        <div class="grow"><strong>${esc(i.title)}</strong><div class="muted small">${esc(i.platform)} · ${esc(t('ideaScores', { impact: i.impactScore, effort: i.effortScore }))}</div></div>
        <button type="button" class="btn btn-sm btn-primary" data-key="pro-${esc(i.id)}" data-promote="${esc(i.id)}">${esc(t('btnPromote'))}</button>
        ${removeButton('ideas', i.id, i.title)}
      </div>`).join('') || empty('emptyIdeas');

    $('btnAddMedia').classList.toggle('hidden', !selectedId);
    $('mediaList').innerHTML = media.map((m) => `
      <div class="list-row">
        <div class="grow"><strong class="mono">${esc(m.fileName)}</strong><div class="muted small">${esc([specNote(m.specNote), title(m.projectId)].filter(Boolean).join(' · '))}</div></div>
        <span class="badge ${m.specStatus === 'Pass' ? 'badge-olive' : ''}">${esc(t(m.specStatus))}</span>
        ${removeButton('media', m.id, m.fileName)}
      </div>`).join('') || empty('emptyMedia');
  }

  async function refresh() {
    state = await api('/api/state');
    render();
  }

  async function saveScript(projectId) {
    const draft = drafts.get(projectId);
    if (!draft) return;
    await api(`/api/projects/${encodeURIComponent(projectId)}`, 'PATCH', draft);
    // Something may have been typed while the request was on its way.
    if (drafts.get(projectId) === draft) drafts.delete(projectId);
    await refresh();
  }

  // --- Events ---
  $('scriptWorkspace').addEventListener('input', (e) => {
    const form = e.target.closest('#scriptForm');
    if (!form || !e.target.name) return;
    const first = !drafts.has(form.dataset.project);
    drafts.set(form.dataset.project, { ...drafts.get(form.dataset.project), [e.target.name]: e.target.value });
    if (first) render();
  });
  window.addEventListener('beforeunload', (e) => { if (drafts.size) e.preventDefault(); });

  $('scriptWorkspace').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.target;
    if (form.id === 'scriptForm') {
      await saveScript(form.dataset.project);
      return toast(t('toastSaved'));
    }
    const shot = Object.fromEntries(new FormData(form));
    await api('/api/shots', 'POST', { ...shot, durationSec: Number(shot.durationSec), projectId: form.dataset.project });
    form.reset();
    await refresh();
    toast(t('toastShotAdded'));
  });

  document.addEventListener('change', async (e) => {
    const { shotToggle, chkToggle, sponsorStatus } = e.target.dataset;
    try {
      if (shotToggle) await api(`/api/shots/${encodeURIComponent(shotToggle)}`, 'PATCH', { completed: e.target.checked });
      else if (chkToggle) await api(`/api/checklists/${encodeURIComponent(chkToggle)}`, 'PATCH', { completed: e.target.checked });
      else if (sponsorStatus) await api(`/api/sponsors/${encodeURIComponent(sponsorStatus)}`, 'PATCH', { status: e.target.value });
      else if (e.target.id === 'stageSelect') return await moveTo(e.target.value);
      else return;
    } catch (err) {
      render(); // back to what is stored
      throw err;
    }
    await refresh();
  });

  /** Does not redraw: a new project is unknown to the page until the next refresh, and drawing would drop its selection. */
  function setFilter(platform) {
    platformFilter = platform;
    document.querySelectorAll('[data-platform]').forEach((b) => {
      b.classList.toggle('active', b.dataset.platform === platform);
      b.setAttribute('aria-pressed', String(b.dataset.platform === platform));
    });
  }

  async function moveTo(stage) {
    await api(`/api/projects/${encodeURIComponent(selectedId)}`, 'PATCH', { status: stage });
    await refresh();
    toast(t('toastMoved', { stage: t(stage) }));
  }

  document.addEventListener('click', async (e) => {
    const el = e.target.closest('button');
    if (!el) return;
    if (el.dataset.pid) {
      selectedId = el.dataset.pid;
      render();
    } else if (el.dataset.platform !== undefined) {
      setFilter(el.dataset.platform);
      render();
    } else if (el.dataset.promote) {
      el.disabled = true;
      const { project } = await api(`/api/ideas/${encodeURIComponent(el.dataset.promote)}/promote`, 'POST').catch((err) => { el.disabled = false; throw err; });
      selectedId = project.id;
      setFilter('');
      await refresh();
      toast(t('toastPromoted'));
    } else if (el.dataset.del) {
      const kept = ['sponsors', 'ideas', 'media'].includes(el.dataset.del);
      if (kept && !(await ask(el.getAttribute('aria-label'), t('askNoUndo'), [['yes', t('btnDelete')]]))) return;
      await api(`/api/${el.dataset.del}/${encodeURIComponent(el.dataset.id)}`, 'DELETE');
      await refresh();
    } else if (el.id === 'btnAdvance') {
      const status = state.projects.find((p) => p.id === selectedId).status;
      await moveTo(state.stages[state.stages.indexOf(status) + 1]);
    } else if (el.id === 'btnDeleteProject') {
      const id = selectedId;
      const name = state.projects.find((p) => p.id === id).title;
      if (!(await ask(t('deleteItem', { name }), t('askDeleteProject'), [['yes', t('btnDelete')]]))) return;
      await api(`/api/projects/${encodeURIComponent(id)}`, 'DELETE');
      drafts.delete(id);
      await refresh();
    } else if (el.id === 'btnApplyChecklist') {
      await api(`/api/projects/${encodeURIComponent(selectedId)}/checklist/apply`, 'POST', { templateName: $('chkTemplateSelect').value });
      await refresh();
      toast(t('toastChecklistApplied'));
    }
  });

  $('btnLang').addEventListener('click', async () => {
    lang = lang === 'en' ? 'tr' : 'en';
    localStorage.setItem('cd_lang', lang);
    await loadLocale();
    render();
  });
  $('btnTheme').addEventListener('click', () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('cd_theme', theme);
    applyTheme();
  });
  $('btnSeedSample').addEventListener('click', async () => {
    const { seeded } = await api('/api/seed-sample', 'POST');
    await refresh();
    toast(t(seeded ? 'toastSample' : 'toastSampleSkipped'));
  });

  $('btnTeleprompter').addEventListener('click', () => openTeleprompter(selectedId));
  $('tpBtnPlay').addEventListener('click', toggleTpPlay);
  $('tpBtnMirror').addEventListener('click', () => {
    tp.mirrored = !tp.mirrored;
    $('tpContent').classList.toggle('mirrored', tp.mirrored);
    $('tpBtnMirror').setAttribute('aria-pressed', String(tp.mirrored));
  });
  $('tpBtnReset').addEventListener('click', resetTp);
  $('tpBtnExit').addEventListener('click', closeTeleprompter);
  $('tpWpm').addEventListener('input', (e) => setTpWpm(Number(e.target.value)));
  $('tpFont').addEventListener('input', (e) => {
    tp.fontSize = Number(e.target.value);
    $('tpContent').style.fontSize = `${tp.fontSize}px`;
    showTpPosition();
  });
  window.addEventListener('resize', () => { if (tp.open) showTpPosition(); });
  // After a click with the mouse the space bar belongs to play and pause again.
  $('teleprompterOverlay').addEventListener('pointerup', () => setTimeout(() => { if (tp.open) $('tpBtnPlay').focus(); }));
  window.addEventListener('keydown', (e) => {
    if (!tp.open || e.ctrlKey || e.altKey || e.metaKey) return;
    const act = {
      ' ': toggleTpPlay, Escape: closeTeleprompter, m: () => $('tpBtnMirror').click(), r: resetTp,
      ArrowUp: () => setTpWpm(tp.wpm + 10), ArrowDown: () => setTpWpm(tp.wpm - 10),
    }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    // A control that was reached with the Tab key keeps its own keys.
    const own = (e.key === ' ' && e.target.matches('button:not(#tpBtnPlay)')) || (e.key.startsWith('Arrow') && e.target.id === 'tpFont');
    if (!act || own || (e.repeat && e.key === ' ')) return;
    e.preventDefault();
    act();
  });

  $('btnRestoreZip').addEventListener('click', () => $('restoreZipInput').click());
  $('restoreZipInput').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const zipBase64 = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    ev.target.value = '';
    const mode = await ask(t('askRestoreTitle', { name: file.name }), t('askRestore', { n: state.projects.length }), [['merge', t('btnMerge')], ['replace', t('btnReplace')]]);
    if (!mode) return;
    const { restoredProjects } = await api('/api/restore.zip', 'POST', { zipBase64, mode });
    if (mode === 'replace') drafts.clear();
    await refresh();
    toast(t('toastRestored', { n: restoredProjects }));
  });

  /** A dialog with a form. `send` stores the values; the dialog stays open when that fails. */
  function formDialog(openButton, dialogId, message, send) {
    const dialog = $(dialogId);
    const form = dialog.querySelector('form');
    let busy = false;
    $(openButton).addEventListener('click', () => {
      form.reset();
      form.querySelector('.form-error').textContent = '';
      dialog.showModal();
    });
    dialog.querySelector('[data-cancel]').addEventListener('click', () => dialog.close());
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (busy) return; // a double click
      busy = true;
      try {
        await send(Object.fromEntries(new FormData(form)));
      } catch (err) {
        form.querySelector('.form-error').textContent = err.message;
        return;
      } finally {
        busy = false;
      }
      dialog.close();
      await refresh();
      toast(t(message));
    });
  }
  formDialog('btnNewProject', 'newProjectModal', 'toastProjectCreated', async (v) => {
    selectedId = (await api('/api/projects', 'POST', v)).id;
    if (platformFilter !== v.platform) setFilter('');
  });
  formDialog('btnAddIdea', 'newIdeaModal', 'toastIdeaAdded', (v) => api('/api/ideas', 'POST', { ...v, impactScore: Number(v.impactScore), effortScore: Number(v.effortScore) }));
  formDialog('btnAddSponsor', 'newSponsorModal', 'toastSponsorAdded', (v) => api('/api/sponsors', 'POST', { ...v, projectId: selectedId || '', feeAmount: Number(v.feeAmount), expenseAmount: Number(v.expenseAmount) }));
  formDialog('btnAddMedia', 'newMediaModal', 'toastMediaAdded', (v) => api('/api/media', 'POST', { ...v, projectId: selectedId, widthPx: Number(v.widthPx), heightPx: Number(v.heightPx) }));

  // The file itself stays where it is; only its name and size are read.
  $('mediaFile').addEventListener('change', (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const form = $('newMediaForm').elements;
    const video = file.type.startsWith('video/');
    form.fileName.value = file.name;
    form.sizeBytes.value = String(file.size);
    form.mediaType.value = video ? 'video' : 'image';
    const url = URL.createObjectURL(file);
    const el = document.createElement(video ? 'video' : 'img');
    const finish = (w, h) => {
      form.widthPx.value = w || '';
      form.heightPx.value = h || '';
      URL.revokeObjectURL(url);
    };
    el.addEventListener(video ? 'loadedmetadata' : 'load', () => finish(el.videoWidth || el.naturalWidth, el.videoHeight || el.naturalHeight));
    el.addEventListener('error', () => finish());
    el.src = url;
  });

  (async () => {
    await loadLocale();
    await refresh();
  })();
})();
