const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtTime = (sec) => {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return '—';
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2,'0')}`;
};
const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0,10);
  return d.toLocaleDateString('es-ES');
};

async function fetchJson(url, opts) {
  const res = await fetch(url, { headers: { 'Accept': 'application/json' }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status, data });
  return data;
}

async function loadHome() {
  const summaryEl = $('summary-counters');
  const nextEl = $('next-event');
  if (!summaryEl && !nextEl) return;
  try {
    const data = await fetchJson('/api/5k-verde/summary');
    if (nextEl) {
      const ev = data.latest;
      nextEl.innerHTML = ev
        ? `<h2>Última edición</h2><p><a href="/5k-verde/results/${String(ev.date).slice(0,10)}/">Edición #${ev.editionNumber}</a> · ${fmtDate(ev.date)} · ${ev.finishersCount} finishers</p>`
        : '<h2>Próxima convocatoria</h2><p>Todavía no hay ediciones publicadas.</p>';
    }
    if (summaryEl) {
      const t = data.totals || {};
      const cards = [
        ['Ediciones', t.totalEvents ?? 0],
        ['Corredores', t.totalRunners ?? 0],
        ['5Ks completados', t.totalFinishes ?? 0],
        ['Récord', fmtTime(t.recordSeconds)],
      ];
      summaryEl.innerHTML = cards.map(([k,v]) => `<div class="vk-card"><div class="vk-help">${esc(k)}</div><div style="font-size:28px;font-weight:800">${esc(v)}</div></div>`).join('');
    }
  } catch (e) {
    if (summaryEl) summaryEl.innerHTML = '<div class="vk-card">No se pudo cargar el resumen.</div>';
  }
}

async function loadEvents() {
  const tbody = $('events-tbody');
  if (!tbody) return;
  try {
    const data = await fetchJson('/api/5k-verde/results');
    const rows = data.results || [];
    tbody.innerHTML = rows.length ? rows.map((ev) => {
      const date = String(ev.date).slice(0,10);
      const male = ev.maleFirstFinisher ? `${esc(ev.maleFirstFinisher.name)} ${fmtTime(ev.maleFirstFinisher.timeSeconds)}` : '—';
      const female = ev.femaleFirstFinisher ? `${esc(ev.femaleFirstFinisher.name)} ${fmtTime(ev.femaleFirstFinisher.timeSeconds)}` : '—';
      return `<tr><td><a href="/5k-verde/results/${esc(date)}/">${ev.editionNumber}</a></td><td>${esc(fmtDate(ev.date))}</td><td>${ev.finishersCount}</td><td>${ev.volunteersCount}</td><td>${male}</td><td>${female}</td></tr>`;
    }).join('') : '<tr><td colspan="6">No hay eventos todavía.</td></tr>';
  } catch {
    tbody.innerHTML = '<tr><td colspan="6">No se pudo cargar el historial.</td></tr>';
  }
}

async function loadEventDetail() {
  const tbody = $('results-tbody');
  const title = $('event-title');
  if (!tbody || !title) return;
  const parts = location.pathname.split('/').filter(Boolean);
  const last = parts[parts.length - 1] || '';
  const prev = parts[parts.length - 2] || '';
  let url = null;
  if (prev === 'results' && /^\d{4}-\d{2}-\d{2}$/.test(last)) url = `/api/5k-verde/results/${last}`;
  else if (last === 'latest') url = '/api/5k-verde/results/latest';
  else if (prev === 'events' && /^\d+$/.test(last)) url = `/api/5k-verde/events/${last}`;
  if (!url) return;
  try {
    const data = await fetchJson(url);
    const ev = data.event;
    title.textContent = `5K Verde #${ev.editionNumber} · ${fmtDate(ev.date)}`;
    const rows = ev.finishers || [];
    tbody.innerHTML = rows.length ? rows.map((f) => {
      const name = f.runnerId ? `<a href="/5k-verde/parkrunner/${encodeURIComponent(f.runnerId)}/">${esc(f.displayName)}</a>` : esc(f.displayName);
      const badges = `${f.isFirstTimer ? ' <span class="vk-badge">First Timer!</span>' : ''}${f.isPB ? ' <span class="vk-badge">New PB!</span>' : ''}`;
      const gender = f.gender ? `${esc(f.gender)}${f.genderPosition ? ` (${f.genderPosition}/${f.genderTotal || '?'})` : ''}` : '—';
      const age = f.ageGroup ? `${esc(f.ageGroup)}${f.ageGrade ? ` · ${Number(f.ageGrade).toFixed(2)}%` : ''}` : '—';
      return `<tr><td>${f.position}</td><td>${name}${badges}<div class="vk-help">${f.userTotalRunsAtEvent || 0} finishes</div></td><td>${gender}</td><td>${age}</td><td>${esc(f.club || '—')}</td><td>${fmtTime(f.timeSeconds)}</td></tr>`;
    }).join('') : '<tr><td colspan="6">No hay resultados.</td></tr>';
  } catch {
    title.textContent = 'Evento no encontrado';
    tbody.innerHTML = '<tr><td colspan="6">No se pudo cargar el evento.</td></tr>';
  }
}

async function loadRunner() {
  const title = $('runner-name');
  const summary = $('runner-summary');
  const tbody = $('runner-history');
  if (!title || !tbody) return;
  const parts = location.pathname.split('/').filter(Boolean);
  const runnerId = parts[parts.length - 1] || parts[parts.length - 2] || '';
  if (!runnerId || parts[0] !== '5k-verde') return;
  try {
    const data = await fetchJson(`/api/5k-verde/parkrunner/${encodeURIComponent(runnerId)}`);
    const r = data.runner;
    title.textContent = r.displayName;
    if (summary) {
      summary.innerHTML = [['Carreras', r.totalRuns], ['Mejor tiempo', fmtTime(r.pbSeconds)], ['Mejor posición', r.bestPosition ?? '—'], ['Mejor age grade', r.bestAgeGrade ? `${Number(r.bestAgeGrade).toFixed(2)}%` : '—']]
        .map(([k,v]) => `<div class="vk-card"><div class="vk-help">${esc(k)}</div><div style="font-size:24px;font-weight:800">${esc(v)}</div></div>`).join('');
    }
    const rows = data.history || [];
    tbody.innerHTML = rows.length ? rows.map((h) => `<tr><td>${esc(fmtDate(h.date))}</td><td><a href="/5k-verde/results/${String(h.date).slice(0,10)}/">#${h.editionNumber}</a></td><td>${h.position ?? '—'}</td><td>${fmtTime(h.timeSeconds)}</td><td>${h.ageGrade ? Number(h.ageGrade).toFixed(2)+'%' : '—'}</td><td>${h.isPB ? 'PB' : ''}</td></tr>`).join('') : '<tr><td colspan="6">Sin historial.</td></tr>';
  } catch {
    title.textContent = 'Corredor no encontrado';
  }
}

async function loadCourse() {
  const latestBody = $('latest-results-body');
  const historyBody = $('event-history-body');
  const safetyList = $('safety-list');
  if (!latestBody && !historyBody && !safetyList) return;
  try {
    const [courseData, resultsData] = await Promise.all([
      fetchJson('/api/5k-verde/course'),
      fetchJson('/api/5k-verde/results'),
    ]);
    const cfg = courseData.course || {};
    if (safetyList) safetyList.innerHTML = ((cfg.safety && cfg.safety.bullets) || []).map((b) => `<li>${esc(b)}</li>`).join('') || '<li>Pendiente de confirmar.</li>';
    const rows = resultsData.results || [];
    if (historyBody) {
      historyBody.innerHTML = rows.length ? `<div class="vk-table-wrap"><table class="vk-table"><thead><tr><th>Event #</th><th>Fecha</th><th>Finishers</th><th>Voluntarios</th><th>Primer hombre</th><th>Primera mujer</th></tr></thead><tbody>${rows.map((ev)=>{ const date=String(ev.date).slice(0,10); const male=ev.maleFirstFinisher?`${esc(ev.maleFirstFinisher.name)} ${fmtTime(ev.maleFirstFinisher.timeSeconds)}`:'—'; const female=ev.femaleFirstFinisher?`${esc(ev.femaleFirstFinisher.name)} ${fmtTime(ev.femaleFirstFinisher.timeSeconds)}`:'—'; return `<tr><td><a href="/5k-verde/results/${esc(date)}/">#${ev.editionNumber}</a></td><td>${esc(fmtDate(ev.date))}</td><td>${ev.finishersCount}</td><td>${ev.volunteersCount}</td><td>${male}</td><td>${female}</td></tr>`; }).join('')}</tbody></table></div>` : '<p>No hay eventos todavía.</p>';
    }
    if (latestBody) {
      const ev = rows[0];
      latestBody.innerHTML = ev ? `<p><a href="/5k-verde/results/${String(ev.date).slice(0,10)}/">Edición #${ev.editionNumber}</a> · ${fmtDate(ev.date)} · ${ev.finishersCount} finishers · ${ev.volunteersCount} voluntarios</p>` : '<p>No hay resultados todavía.</p>';
    }
  } catch {
    if (latestBody) latestBody.textContent = 'No se pudo cargar.';
  }
}

const year = $('vk-year');
if (year) year.textContent = String(new Date().getFullYear());
loadHome();
loadEvents();
loadEventDetail();
loadRunner();
loadCourse();
