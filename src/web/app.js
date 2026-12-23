(() => {
  const qs = new URLSearchParams(location.search);
  let state = null;
  let selectedId = null;
  let platformFilter = '';
  let lang = qs.get('lang') || localStorage.getItem('cd_lang') || 'en';
  let theme = qs.get('theme') || localStorage.getItem('cd_theme') || 'light';
  let dict = {};

  // Teleprompter runtime state
  const tp = {
    open: false,
    playing: false,
    mirrored: false,
    wpm: 145,
    fontSize: 42,
    elapsedSec: 0,
    totalSec: 0,
    cues: [],
    rafId: null,
    lastFrameTs: 0,
  };

  const $ = (id) => document.getElementById(id);
  const t = (k) => dict[k] || k;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmtSec = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(el._timer);
    el._timer = setTimeout(() => el.classList.add('hidden'), 3000);
  }

  async function api(url, opts = {}) {
    const headers = opts.body ? { 'Content-Type': 'application/json' } : {};
    const res = await fetch(url, { ...opts, headers });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  async function loadLocale() {
    dict = await (await fetch(`/locales/${lang}.json`)).json();
    document.documentElement.lang = lang;
    $('btnLang').textContent = lang.toUpperCase();
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const k = el.getAttribute('data-i18n');
      if (dict[k]) el.textContent = dict[k];
    });
    applyTheme();
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', theme);
    $('btnTheme').textContent = theme === 'dark' ? t('themeDark') : t('themeLight');
  }

  // --- Teleprompter Engine ---
  function updateTpActiveCue() {
    const cuesEls = $('tpContent').querySelectorAll('.tp-cue');
    let activeCue = tp.cues[0];
    for (const c of tp.cues) {
      if (tp.elapsedSec >= c.startSec) activeCue = c;
    }
    cuesEls.forEach((el, idx) => {
      el.classList.toggle('active', activeCue && idx === activeCue.index);
    });
    if (activeCue) $('tpActiveSection').textContent = activeCue.label;
    $('tpTimer').textContent = `${fmtSec(tp.elapsedSec)} / ${fmtSec(tp.totalSec)}`;
  }

  function tpTick(ts) {
    if (!tp.playing || !tp.open) return;
    if (!tp.lastFrameTs) tp.lastFrameTs = ts;
    const dt = Math.min(0.25, (ts - tp.lastFrameTs) / 1000);
    tp.lastFrameTs = ts;
    tp.elapsedSec = Math.min(tp.totalSec, tp.elapsedSec + dt);

    const stage = $('tpStage');
    const maxScroll = Math.max(0, stage.scrollHeight - stage.clientHeight);
    if (tp.totalSec > 0) {
      stage.scrollTop = (tp.elapsedSec / tp.totalSec) * maxScroll;
    }
    updateTpActiveCue();

    if (tp.elapsedSec >= tp.totalSec) {
      tp.playing = false;
      $('tpBtnPlay').textContent = t('tpPlay');
      return;
    }
    tp.rafId = requestAnimationFrame(tpTick);
  }

  function toggleTpPlay() {
    tp.playing = !tp.playing;
    $('tpBtnPlay').textContent = tp.playing ? t('tpPause') : t('tpPlay');
    if (tp.playing) {
      tp.lastFrameTs = 0;
      tp.rafId = requestAnimationFrame(tpTick);
    } else if (tp.rafId) {
      cancelAnimationFrame(tp.rafId);
    }
  }

  function resetTp() {
    tp.playing = false;
    tp.elapsedSec = 0;
    if (tp.rafId) cancelAnimationFrame(tp.rafId);
    $('tpStage').scrollTop = 0;
    $('tpBtnPlay').textContent = t('tpPlay');
    updateTpActiveCue();
  }

  async function openTeleprompter(projectId) {
    const data = await api(`/api/projects/${projectId}/teleprompter?wpm=${tp.wpm}`);
    tp.open = true;
    tp.playing = false;
    tp.elapsedSec = 0;
    tp.totalSec = data.totalDurationSec;
    tp.cues = data.cues;

    $('tpTitle').textContent = data.title;
    $('tpWpm').value = String(tp.wpm);
    $('tpWpmVal').textContent = String(tp.wpm);
    $('tpContent').style.fontSize = `${tp.fontSize}px`;
    $('tpContent').classList.toggle('mirrored', tp.mirrored);
    $('tpContent').innerHTML = data.cues.map((c, idx) => `
      <div class="tp-cue ${idx === 0 ? 'active' : ''}" data-cue="${idx}">
        <div class="tp-cue-label">${esc(c.label)} · ${fmtSec(c.startSec)}</div>
        <div>${esc(c.text)}</div>
      </div>
    `).join('') || '<div class="tp-cue active">Add Hook, Body, or CTA text to use Teleprompter.</div>';

    $('teleprompterOverlay').classList.remove('hidden');
    $('tpStage').scrollTop = 0;
    $('tpBtnPlay').textContent = t('tpPlay');
    updateTpActiveCue();
  }

  function closeTeleprompter() {
    tp.open = false;
    tp.playing = false;
    if (tp.rafId) cancelAnimationFrame(tp.rafId);
    $('teleprompterOverlay').classList.add('hidden');
  }

  function render() {
    if (!state) return;
    const { stages, projects, ideas, media, shots, sponsors, checklists, checklistTemplates, financeSummary } = state;
    const filtered = platformFilter ? projects.filter((p) => p.platform === platformFilter) : projects;

    if (!selectedId && filtered.length) selectedId = filtered[0].id;
    if (selectedId && !projects.some((p) => p.id === selectedId)) selectedId = projects[0]?.id || null;

    // Kanban board
    const board = $('kanbanBoard');
    board.innerHTML = stages.map((st) => {
      const cards = filtered.filter((p) => p.status === st);
      return `
        <div class="kanban-col">
          <div class="kanban-col-head"><span>${esc(st)}</span><span class="badge">${cards.length}</span></div>
          ${cards.map((p) => `
            <div class="k-card ${p.id === selectedId ? 'active' : ''}" data-pid="${p.id}">
              <div class="k-title">${esc(p.title)}</div>
              <div class="k-meta">
                <span class="badge ${p.status === 'Published' ? 'badge-olive' : ''}">${esc(p.platform)}</span>
                <span class="mono">${esc(p.scheduledDate || '-')}</span>
              </div>
            </div>
          `).join('')}
        </div>
      `;
    }).join('');
    board.querySelectorAll('[data-pid]').forEach((el) => {
      el.addEventListener('click', () => { selectedId = el.getAttribute('data-pid'); render(); });
    });

    // Script, Shot-List & Publish Checklist Workspace
    const active = projects.find((p) => p.id === selectedId);
    const sw = $('scriptWorkspace');
    if (!active) {
      $('scriptStats').textContent = '';
      $('btnTeleprompter').classList.add('hidden');
      sw.innerHTML = `<div class="empty-state">${esc(t('emptyProjects'))}</div>`;
    } else {
      $('btnTeleprompter').classList.remove('hidden');
      const mins = Math.floor(active.estDurationSec / 60);
      const secs = active.estDurationSec % 60;
      $('scriptStats').textContent = `${active.wordCount}w · ~${mins}m ${String(secs).padStart(2, '0')}s @145 WPM`;
      const stageIdx = stages.indexOf(active.status);
      const nextStage = stageIdx >= 0 && stageIdx < stages.length - 1 ? stages[stageIdx + 1] : null;

      const projShots = (shots || []).filter((s) => s.projectId === active.id);
      const shotsDone = projShots.filter((s) => s.completed).length;
      const projChk = (checklists || []).filter((c) => c.projectId === active.id);
      const chkDone = projChk.filter((c) => c.completed).length;

      sw.innerHTML = `
        <form id="scriptForm" class="script-form">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <strong>${esc(active.title)}</strong>
            <span class="badge ${active.status === 'Published' ? 'badge-olive' : ''}">${esc(active.platform)} · ${esc(active.status)}</span>
          </div>
          <label><span>Hook (0–5s)</span><textarea name="hook" rows="2">${esc(active.hook)}</textarea></label>
          <label><span>Body / Main Points</span><textarea name="body" rows="3">${esc(active.body)}</textarea></label>
          <label><span>CTA / Outro</span><input name="cta" value="${esc(active.cta)}" /></label>
          <label><span>Hashtags</span><input name="hashtags" value="${esc(active.hashtags)}" /></label>
          <div class="script-actions">
            <button type="submit" class="btn btn-primary">${esc(t('btnSaveScript'))}</button>
            ${nextStage ? `<button type="button" id="btnAdvance" class="btn">${esc(t('btnAdvanceStage'))} ${esc(nextStage)}</button>` : ''}
          </div>
        </form>

        <div class="sub-panel">
          <div class="section-head">
            <h2>${esc(t('shotsTitle'))}</h2>
            <span class="badge badge-olive">${shotsDone}/${projShots.length}</span>
          </div>
          <form id="shotForm" class="inline-form">
            <select name="sectionKey" class="select-sm">
              <option value="hook">Hook</option>
              <option value="body" selected>Body</option>
              <option value="cta">CTA</option>
            </select>
            <select name="shotType" class="select-sm">
              <option>A-Roll</option>
              <option selected>B-Roll</option>
              <option>Screen</option>
              <option>Audio</option>
              <option>Overlay</option>
            </select>
            <input name="description" class="inline-input grow" required placeholder="B-roll closeup or screen capture..." />
            <input name="cameraNote" class="inline-input" style="width:110px" placeholder="50mm f/1.8" />
            <button type="submit" class="btn btn-sm btn-primary">${esc(t('btnAddShot'))}</button>
          </form>
          <div class="stack-list">
            ${projShots.length ? projShots.map((s) => `
              <div class="list-row ${s.completed ? 'done' : ''}">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;flex:1">
                  <input type="checkbox" data-shot-toggle="${s.id}" ${s.completed ? 'checked' : ''} />
                  <span class="badge">${esc(s.sectionKey.toUpperCase())}</span>
                  <span class="badge badge-olive">${esc(s.shotType)}</span>
                  <span class="item-text">${esc(s.description)}</span>
                  ${s.cameraNote ? `<span class="mono muted">(${esc(s.cameraNote)})</span>` : ''}
                </label>
                <button class="btn btn-sm" data-shot-del="${s.id}" aria-label="Delete shot">✕</button>
              </div>
            `).join('') : `<div class="empty-state">${esc(t('emptyShots'))}</div>`}
          </div>
        </div>

        <div class="sub-panel">
          <div class="section-head">
            <h2>${esc(t('checklistTitle'))}</h2>
            <span class="badge badge-olive">${chkDone}/${projChk.length}</span>
          </div>
          <div class="inline-form">
            <select id="chkTemplateSelect" class="select-sm grow">
              ${(checklistTemplates || []).map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join('')}
            </select>
            <button type="button" id="btnApplyChecklist" class="btn btn-sm btn-primary">${esc(t('btnApplyChecklist'))}</button>
          </div>
          <div class="stack-list">
            ${projChk.length ? projChk.map((c) => `
              <div class="list-row ${c.completed ? 'done' : ''}">
                <label style="display:flex;align-items:center;gap:8px;cursor:pointer;flex:1">
                  <input type="checkbox" data-chk-toggle="${c.id}" ${c.completed ? 'checked' : ''} />
                  <span class="item-text">${esc(c.label)}</span>
                </label>
                <button class="btn btn-sm" data-chk-del="${c.id}" aria-label="Delete item">✕</button>
              </div>
            `).join('') : `<div class="empty-state">${esc(t('emptyChecklist'))}</div>`}
          </div>
        </div>
      `;

      $('scriptForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        await api(`/api/projects/${active.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            hook: fd.get('hook'),
            body: fd.get('body'),
            cta: fd.get('cta'),
            hashtags: fd.get('hashtags'),
          }),
        });
        await refresh();
        toast(t('toastSaved'));
      });
      if ($('btnAdvance')) {
        $('btnAdvance').addEventListener('click', async () => {
          await api(`/api/projects/${active.id}`, { method: 'PATCH', body: JSON.stringify({ status: nextStage }) });
          await refresh();
          toast(`Moved to ${nextStage}.`);
        });
      }
      $('shotForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        await api('/api/shots', {
          method: 'POST',
          body: JSON.stringify({
            projectId: active.id,
            sectionKey: fd.get('sectionKey'),
            shotType: fd.get('shotType'),
            description: fd.get('description'),
            cameraNote: fd.get('cameraNote'),
          }),
        });
        e.target.reset();
        await refresh();
        toast(t('toastShotAdded'));
      });
      sw.querySelectorAll('[data-shot-toggle]').forEach((cb) => {
        cb.addEventListener('change', async () => {
          await api(`/api/shots/${cb.getAttribute('data-shot-toggle')}`, {
            method: 'PATCH',
            body: JSON.stringify({ completed: cb.checked }),
          });
          await refresh();
        });
      });
      sw.querySelectorAll('[data-shot-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await api(`/api/shots/${btn.getAttribute('data-shot-del')}`, { method: 'DELETE' });
          await refresh();
        });
      });
      $('btnApplyChecklist').addEventListener('click', async () => {
        const tpl = $('chkTemplateSelect').value;
        await api(`/api/projects/${active.id}/checklist/apply`, {
          method: 'POST',
          body: JSON.stringify({ templateName: tpl }),
        });
        await refresh();
        toast(t('toastChecklistApplied'));
      });
      sw.querySelectorAll('[data-chk-toggle]').forEach((cb) => {
        cb.addEventListener('change', async () => {
          await api(`/api/checklists/${cb.getAttribute('data-chk-toggle')}`, { method: 'PATCH', body: '{}' });
          await refresh();
        });
      });
      sw.querySelectorAll('[data-chk-del]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          await api(`/api/checklists/${btn.getAttribute('data-chk-del')}`, { method: 'DELETE' });
          await refresh();
        });
      });
    }

    // Finance Summary + Sponsors List
    const fin = financeSummary || { totalContracted: 0, totalPaid: 0, totalExpenses: 0, netProjected: 0 };
    $('financeStrip').innerHTML = `
      <div class="fin-pill"><span>${esc(t('finContracted'))}</span><strong class="mono">$${fin.totalContracted}</strong></div>
      <div class="fin-pill"><span>${esc(t('finPaid'))}</span><strong class="mono">$${fin.totalPaid}</strong></div>
      <div class="fin-pill"><span>${esc(t('finExpenses'))}</span><strong class="mono">$${fin.totalExpenses}</strong></div>
      <div class="fin-pill net"><span>${esc(t('finNet'))}</span><strong class="mono">$${fin.netProjected}</strong></div>
    `;

    const spEl = $('sponsorsList');
    spEl.innerHTML = sponsors && sponsors.length
      ? sponsors.map((s) => `
          <div class="list-row">
            <div>
              <strong>${esc(s.brand)}</strong> <span class="mono">$${s.feeAmount}</span>
              <div class="muted" style="font-size:0.73rem">${esc(s.deliverable)} · ${esc(s.dueDate || '-')}</div>
            </div>
            <div style="display:flex;gap:5px;align-items:center">
              <select class="select-sm" data-sponsor-status="${s.id}">
                ${(state.sponsorStatuses || []).map((st) => `<option value="${esc(st)}" ${s.status === st ? 'selected' : ''}>${esc(st)}</option>`).join('')}
              </select>
              <button class="btn btn-sm" data-sponsor-del="${s.id}">✕</button>
            </div>
          </div>
        `).join('')
      : `<div class="empty-state">${esc(t('emptySponsors'))}</div>`;

    spEl.querySelectorAll('[data-sponsor-status]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        await api(`/api/sponsors/${sel.getAttribute('data-sponsor-status')}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: sel.value }),
        });
        await refresh();
      });
    });
    spEl.querySelectorAll('[data-sponsor-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/sponsors/${btn.getAttribute('data-sponsor-del')}`, { method: 'DELETE' });
        await refresh();
      });
    });

    // Calendar agenda
    const cal = $('calendarList');
    const scheduled = projects.filter((p) => p.scheduledDate).slice(0, 5);
    cal.innerHTML = scheduled.length
      ? scheduled.map((p) => `
          <div class="list-row">
            <div><strong class="mono">${esc(p.scheduledDate)}</strong> · ${esc(p.title)}</div>
            <span class="badge ${p.status === 'Published' ? 'badge-olive' : ''}">${esc(p.platform)}</span>
          </div>
        `).join('')
      : `<div class="empty-state">${esc(t('emptyProjects'))}</div>`;

    // Ideas backlog
    const il = $('ideasList');
    const openIdeas = ideas.filter((i) => !i.promotedProjectId);
    il.innerHTML = openIdeas.length
      ? openIdeas.map((i) => `
          <div class="list-row">
            <div><strong>${esc(i.title)}</strong><div class="muted" style="font-size:0.74rem">${esc(i.platform)} · Impact ${i.impactScore}/5</div></div>
            <button class="btn btn-sm btn-primary" data-promote="${i.id}">${esc(t('btnPromote'))}</button>
          </div>
        `).join('')
      : '<div class="empty-state">No pending ideas.</div>';
    il.querySelectorAll('[data-promote]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await api(`/api/ideas/${btn.getAttribute('data-promote')}/promote`, { method: 'POST', body: '{}' });
        selectedId = res.project.id;
        await refresh();
        toast('Idea promoted to Scripting.');
      });
    });

    // Media spec checker
    const ml = $('mediaList');
    ml.innerHTML = media.length
      ? media.slice(0, 5).map((m) => `
          <div class="list-row">
            <div><strong class="mono">${esc(m.fileName)}</strong><div class="muted" style="font-size:0.73rem">${esc(m.specNote)}</div></div>
            <span class="badge ${m.specStatus === 'Pass' ? 'badge-olive' : ''}">${esc(m.specStatus)}</span>
          </div>
        `).join('')
      : '<div class="empty-state">No media indexed yet.</div>';
  }

  async function refresh() {
    state = await api('/api/state');
    render();
  }

  // Event listeners
  $('platformFilters').querySelectorAll('.pill-filter').forEach((btn) => {
    btn.addEventListener('click', () => {
      $('platformFilters').querySelectorAll('.pill-filter').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      platformFilter = btn.getAttribute('data-platform') || '';
      render();
    });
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
    await api('/api/seed-sample', { method: 'POST', body: '{}' });
    await refresh();
    toast('Sample studio loaded.');
  });
  $('btnTeleprompter').addEventListener('click', () => {
    if (selectedId) openTeleprompter(selectedId);
  });
  $('tpBtnPlay').addEventListener('click', toggleTpPlay);
  $('tpBtnMirror').addEventListener('click', () => {
    tp.mirrored = !tp.mirrored;
    $('tpContent').classList.toggle('mirrored', tp.mirrored);
  });
  $('tpBtnReset').addEventListener('click', resetTp);
  $('tpBtnExit').addEventListener('click', closeTeleprompter);
  $('tpWpm').addEventListener('input', async (e) => {
    tp.wpm = Number(e.target.value);
    $('tpWpmVal').textContent = String(tp.wpm);
    if (tp.open && selectedId) {
      const data = await api(`/api/projects/${selectedId}/teleprompter?wpm=${tp.wpm}`);
      tp.totalSec = data.totalDurationSec;
      tp.cues = data.cues;
      updateTpActiveCue();
    }
  });
  $('tpFont').addEventListener('input', (e) => {
    tp.fontSize = Number(e.target.value);
    $('tpContent').style.fontSize = `${tp.fontSize}px`;
  });

  window.addEventListener('keydown', (e) => {
    if (!tp.open) return;
    if (e.code === 'Space') { e.preventDefault(); toggleTpPlay(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeTeleprompter(); }
    else if (e.key === 'm' || e.key === 'M') { e.preventDefault(); $('tpBtnMirror').click(); }
    else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); resetTp(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); $('tpWpm').value = String(Math.min(260, tp.wpm + 10)); $('tpWpm').dispatchEvent(new Event('input')); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); $('tpWpm').value = String(Math.max(80, tp.wpm - 10)); $('tpWpm').dispatchEvent(new Event('input')); }
  });

  $('btnRestoreZip').addEventListener('click', () => $('restoreZipInput').click());
  $('restoreZipInput').addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    try {
      await api('/api/restore.zip', { method: 'POST', body: JSON.stringify({ zipBase64: btoa(bin), mode: 'replace' }) });
      await refresh();
      toast(t('toastRestored'));
    } catch (err) { toast(err.message); }
    ev.target.value = '';
  });

  $('btnNewProject').addEventListener('click', () => $('newProjectModal').showModal());
  $('btnCancelProject').addEventListener('click', () => $('newProjectModal').close());
  $('newProjectForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const created = await api('/api/projects', {
      method: 'POST',
      body: JSON.stringify({
        title: fd.get('title'),
        platform: fd.get('platform'),
        scheduledDate: fd.get('scheduledDate'),
        hook: fd.get('hook'),
      }),
    });
    selectedId = created.id;
    $('newProjectModal').close();
    e.target.reset();
    await refresh();
    toast('Project created.');
  });

  $('btnAddIdea').addEventListener('click', () => $('newIdeaModal').showModal());
  $('btnCancelIdea').addEventListener('click', () => $('newIdeaModal').close());
  $('newIdeaForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    await api('/api/ideas', {
      method: 'POST',
      body: JSON.stringify({ title: fd.get('title'), platform: fd.get('platform'), hookNote: fd.get('hookNote') }),
    });
    $('newIdeaModal').close();
    e.target.reset();
    await refresh();
    toast('Idea added.');
  });

  $('btnAddSponsor').addEventListener('click', () => $('newSponsorModal').showModal());
  $('btnCancelSponsor').addEventListener('click', () => $('newSponsorModal').close());
  $('newSponsorForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    await api('/api/sponsors', {
      method: 'POST',
      body: JSON.stringify({
        projectId: selectedId || '',
        brand: fd.get('brand'),
        deliverable: fd.get('deliverable'),
        feeAmount: Number(fd.get('feeAmount') || 0),
        expenseAmount: Number(fd.get('expenseAmount') || 0),
        status: fd.get('status'),
        dueDate: fd.get('dueDate'),
      }),
    });
    $('newSponsorModal').close();
    e.target.reset();
    await refresh();
    toast(t('toastSponsorAdded'));
  });

  (async () => {
    await loadLocale();
    await refresh();
  })();
})();
