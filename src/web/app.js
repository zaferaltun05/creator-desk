(() => {
  const qs = new URLSearchParams(location.search);
  let state = null;
  let selectedId = null;
  let platformFilter = '';
  let lang = qs.get('lang') || localStorage.getItem('cd_lang') || 'en';
  let theme = qs.get('theme') || localStorage.getItem('cd_theme') || 'light';
  let dict = {};

  const $ = (id) => document.getElementById(id);
  const t = (k) => dict[k] || k;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    setTimeout(() => el.classList.add('hidden'), 2800);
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

  function render() {
    if (!state) return;
    const { stages, projects, ideas, media } = state;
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

    // Script workspace
    const active = projects.find((p) => p.id === selectedId);
    const sw = $('scriptWorkspace');
    if (!active) {
      $('scriptStats').textContent = '';
      sw.innerHTML = `<div class="empty-state">${esc(t('emptyProjects'))}</div>`;
    } else {
      const mins = Math.floor(active.estDurationSec / 60);
      const secs = active.estDurationSec % 60;
      $('scriptStats').textContent = `${active.wordCount} words · ~${mins}m ${String(secs).padStart(2, '0')}s @145 WPM`;
      const stageIdx = stages.indexOf(active.status);
      const nextStage = stageIdx >= 0 && stageIdx < stages.length - 1 ? stages[stageIdx + 1] : null;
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
            hashtags: fd.get('hashtags')
          })
        });
        await refresh();
        toast('Script saved.');
      });
      if ($('btnAdvance')) {
        $('btnAdvance').addEventListener('click', async () => {
          await api(`/api/projects/${active.id}`, { method: 'PATCH', body: JSON.stringify({ status: nextStage }) });
          await refresh();
          toast(`Moved to ${nextStage}.`);
        });
      }
    }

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
        hook: fd.get('hook')
      })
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
      body: JSON.stringify({ title: fd.get('title'), platform: fd.get('platform'), hookNote: fd.get('hookNote') })
    });
    $('newIdeaModal').close();
    e.target.reset();
    await refresh();
    toast('Idea added.');
  });

  (async () => {
    await loadLocale();
    await refresh();
  })();
})();
