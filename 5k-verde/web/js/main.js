import { filterAndSortFinishers } from './event-table.js';
import { qrSvgDataUrl, qrPngDataUrl } from './qr.js';
import { geojsonToLatLngs, parseGpxTrack, decodePolyline, cumulativeDistances, pointAtDistance, haversineMeters } from './course-track.js';
import { buildSimulatedFinishers } from './simulate-event.js';
import { parseTimeInput, arrivalSplitSeconds, linkArrivalToRunner } from './field-timing.js';

const THEME_KEY = 'fkv_theme';
const SUN_ICON = '<svg class="vk-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>';
const MOON_ICON = '<svg class="vk-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';
const ICON_PATHS = {
  checkCircle: '<circle cx="12" cy="12" r="10"/><path d="M8 12l3 3 5-6"/>',
  alert: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  xCircle: '<circle cx="12" cy="12" r="10"/><path d="M15 9l-6 6"/><path d="M9 9l6 6"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M9 2h6"/>',
  flag: '<path d="M4 22V4"/><path d="M4 4h12l-2 4 2 4H4"/>',
  box: '<path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5"/><path d="M12 13v8"/>',
  trash: '<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
};
function svgIcon(name) {
  return `<svg class="vk-icon" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[name] || ''}</svg>`;
}
function getPreferredTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {}
  return 'dark';
}
function applyTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(THEME_KEY, t); } catch {}
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'dark' ? '#0f1713' : '#1f7a45');
  const btn = document.getElementById('theme-toggle');
  if (btn) {
    btn.innerHTML = t === 'dark' ? SUN_ICON : MOON_ICON;
    btn.setAttribute('aria-label', t === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
    btn.title = t === 'dark' ? 'Modo claro' : 'Modo oscuro';
  }
}
function initThemeToggle() {
  const nav = document.querySelector('.vk-nav') || document.querySelector('.vk-header');
  if (nav && !document.getElementById('theme-toggle')) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'theme-toggle';
    btn.className = 'vk-theme-toggle';
    nav.appendChild(btn);
    btn.addEventListener('click', () => {
      const cur = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
      applyTheme(cur === 'dark' ? 'light' : 'dark');
    });
  }
  applyTheme(getPreferredTheme());
}

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function statCardIcon(label) {
  const k = String(label || '').toLowerCase();
  const icons = {
    'carreras': '<path d="M4 22V4"/><path d="M4 4h12l-2 4 2 4H4"/>',
    '5ks completados': '<path d="M4 22V4"/><path d="M4 4h12l-2 4 2 4H4"/>',
    'mejor tiempo': '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2 2"/><path d="M9 2h6"/>',
    'mejor posición': '<path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0z"/>',
    'mejor age grade': '<path d="M3 3v18h18"/><path d="M18 9l-5 5-4-4-3 3"/>',
    'próximo hito': '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
    'hito': '<path d="M12 2l3 7 7 .6-5.3 4.6 1.6 6.8L12 17l-6.3 4 1.6-6.8L2 9.6 9 9z"/>',
    'ediciones': '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
    'corredores': '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
    'récord': '<path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 8H5a2 2 0 0 1 0-4h2"/><path d="M17 8h2a2 2 0 0 0 0-4h-2"/>',
  };
  const body = icons[k] || '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l2 2"/>';
  return `<span class="vk-stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${body}</svg></span>`;
}
function milestoneBadge(n, opts = {}) {
  const num = Number(n);
  if (!Number.isFinite(num)) return esc(n);
  const cls = opts.className ? ` ${opts.className}` : '';
  return `<span class="vk-badge vk-badge--milestone vk-milestone--${num}${cls}" data-milestone="${num}" title="Hito ${num}" aria-label="Hito ${num}"><svg class="vk-milestone-svg" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><circle cx="20" cy="20" r="17" class="vk-milestone-fill"></circle><circle cx="20" cy="20" r="17" class="vk-milestone-ring"></circle><text x="20" y="20" text-anchor="middle" dominant-baseline="central" class="vk-milestone-text">${num}</text></svg></span>`;
}
function statCard(label, value, opts = {}) {
  const val = opts.html ? String(value ?? '') : esc(value);
  return `<div class="vk-card vk-stat-card"><div class="vk-stat-label">${statCardIcon(label)}<span>${esc(label)}</span></div><div class="vk-stat-value">${val}</div></div>`;
}
const DEFAULT_COURSE_SLUG = 'ciudad-real-playa-park';
function currentCourseSlug() {
  const parts = location.pathname.split('/').filter(Boolean);
  const i = parts.indexOf('course');
  if (i >= 0 && parts[i + 1]) return parts[i + 1];
  const q = new URLSearchParams(location.search).get('courseSlug');
  if (q) return q.trim().toLowerCase();
  return DEFAULT_COURSE_SLUG;
}
function courseBase(slug = currentCourseSlug()) { return `/5k-verde/course/${encodeURIComponent(slug)}`; }
function courseResultsBase(slug = currentCourseSlug()) { return `${courseBase(slug)}/results`; }
const fmtTime = (sec) => {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return '—';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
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
  const homeStatus = $('home-status');
  if (!summaryEl && !nextEl && !homeStatus) return;
  try {
    try {
      const news = await fetchJson(`/api/5k-verde/news?courseSlug=${encodeURIComponent(currentCourseSlug())}`);
      const st = news.status || {};
      if (homeStatus) {
        const newsHref = `${courseBase(currentCourseSlug())}/news/`;
        if (st.state === 'cancelled') {
          homeStatus.hidden = false;
          homeStatus.className = 'vk-card vk-status vk-status--cancelled';
          homeStatus.innerHTML = `<h2>Quedada cancelada</h2><p>${esc(st.message || 'La próxima quedada está cancelada.')}</p><p><a href="${newsHref}">Más información</a></p>`;
        } else if (st.state === 'ongoing') {
          homeStatus.hidden = false;
          homeStatus.className = 'vk-card vk-status vk-status--ongoing';
          homeStatus.innerHTML = `<h2>Quedada en curso</h2><p>${esc(st.message || 'La quedada está en curso ahora mismo.')}</p><p><a href="${newsHref}">Ver noticias</a></p>`;
        } else {
          homeStatus.hidden = true; homeStatus.innerHTML = '';
        }
      }
    } catch { /* optional */ }
    const data = await fetchJson(`/api/5k-verde/summary?courseSlug=${encodeURIComponent(currentCourseSlug())}`);
    if (nextEl) {
      const ev = data.latest;
      const evSlug = ev?.courseSlug || currentCourseSlug();
      const heroLink = $('hero-route-link');
      if (heroLink) heroLink.href = `${courseBase(evSlug)}/`;
      nextEl.innerHTML = ev
        ? `<p class="vk-eyebrow"><svg class="vk-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a2 2 0 0 0 2 4h1"/><path d="M17 6h3a2 2 0 0 1-2 4h-1"/></svg>Última edición</p><h2 class="vk-section-title"><span class="vk-icon-badge" aria-hidden="true"><svg class="vk-icon" viewBox="0 0 24 24"><path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a2 2 0 0 0 2 4h1"/><path d="M17 6h3a2 2 0 0 1-2 4h-1"/></svg></span><a href="${courseResultsBase(evSlug)}/${String(ev.date).slice(0,10)}/">Edición #${ev.editionNumber}</a></h2><p class="vk-help">${fmtDate(ev.date)} · ${ev.finishersCount} finishers · <a href="${courseResultsBase(evSlug)}/${String(ev.date).slice(0,10)}/">Ver resultados</a></p>`
        : '<p class="vk-eyebrow"><svg class="vk-icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/></svg>Próxima convocatoria</p><h2>Sábados a las 9:00</h2><p class="vk-help">Aún no hay ediciones publicadas. <a href="/5k-verde/courses">Ver recorridos</a>.</p>';
    }
    if (summaryEl) {
      const t = data.totals || {};
      const cards = [
        ['Ediciones', t.totalEvents ?? 0],
        ['Corredores', t.totalRunners ?? 0],
        ['5Ks completados', t.totalFinishes ?? 0],
        ['Récord', fmtTime(t.recordSeconds)],
      ];
      summaryEl.innerHTML = cards.map(([k,v]) => statCard(k, v)).join('');
    }
  } catch (e) {
    if (summaryEl) summaryEl.innerHTML = '<div class="vk-card">No se pudo cargar el resumen.</div>';
  }
}

async function loadNews() {
  const host = $('news-list');
  if (!host) return;
  const statusEl = $('news-status');
  try {
    const data = await fetchJson(`/api/5k-verde/news?courseSlug=${encodeURIComponent(adminCourseSlug())}`);
    const st = data.status || { state: 'normal', message: '' };
    if (statusEl) {
      if (st.state === 'cancelled') {
        statusEl.hidden = false;
        statusEl.className = 'vk-card vk-status vk-status--cancelled';
        statusEl.innerHTML = `<h2>Evento cancelado</h2><p>${esc(st.message || 'El próximo evento está cancelado.')}</p>`;
      } else if (st.state === 'ongoing') {
        statusEl.hidden = false;
        statusEl.className = 'vk-card vk-status vk-status--ongoing';
        statusEl.innerHTML = `<h2>Evento en curso</h2><p>${esc(st.message || 'El evento está en curso ahora mismo.')}</p>`;
      } else {
        statusEl.hidden = true;
        statusEl.innerHTML = '';
      }
    }
    const posts = Array.isArray(data.posts) ? data.posts : [];
    if (!posts.length) {
      host.innerHTML = '<div class="vk-card"><p class="vk-help">Todavía no hay noticias.</p></div>';
      return;
    }
    host.innerHTML = posts.map((p) => {
      const date = p.publishedAt ? fmtDate(p.publishedAt) : '';
      const tag = p.kind === 'report' ? 'Informe de la quedada' : 'Aviso';
      const body = esc(p.body || '').replace(/\n/g, '<br>');
      const editionLink = p.editionNumber ? ` · <a href="/5k-verde/events/${p.editionNumber}">Edición #${esc(p.editionNumber)}</a>` : '';
      return `<article class="vk-card vk-news-post">
        <p class="vk-eyebrow">${esc(tag)}</p>
        <h2>${esc(p.title)}</h2>
        <p class="vk-help">${esc(date)}${editionLink}</p>
        <div class="vk-news-body">${body}</div>
      </article>`;
    }).join('');
  } catch {
    host.innerHTML = '<div class="vk-card"><p class="vk-help">No se pudieron cargar las noticias.</p></div>';
  }
}

async function loadEvents() {
  const tbody = $('events-tbody');
  if (!tbody) return;
  try {
    const data = await fetchJson(`/api/5k-verde/results?courseSlug=${encodeURIComponent(currentCourseSlug())}`);
    const rows = data.results || [];
    const statsHost = $('events-stats');
    if (statsHost) {
      const eventsCount = rows.length;
      const finishes = rows.reduce((s, ev) => s + (Number(ev.finishersCount) || 0), 0);
      const volunteers = rows.reduce((s, ev) => s + (Number(ev.volunteersCount) || 0), 0);
      const avgFinishers = eventsCount ? (finishes / eventsCount).toFixed(1) : '0';
      const cards = [
        { label: 'Quedadas', value: String(eventsCount), icon: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>' },
        { label: 'Llegadas totales', value: String(finishes), icon: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>' },
        { label: 'Voluntariados', value: String(volunteers), icon: '<path d="M20.8 8.6a4.5 4.5 0 0 0-7.8-3L12 6.6l-1-1a4.5 4.5 0 0 0-7.8 3c0 1.3.5 2.5 1.4 3.4L12 19.4l7.4-7.4c.9-.9 1.4-2.1 1.4-3.4z"/>' },
        { label: 'Media por quedada', value: avgFinishers, icon: '<path d="M3 3v18h18"/><path d="M18.7 8l-5.1 5.2-2.8-2.7L7 14.3"/>' },
      ];
      statsHost.innerHTML = cards.map((c) => `
        <div class="vk-card vk-stat-card vk-event-stat">
          <div class="vk-stat-label"><span class="vk-stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${c.icon}</svg></span><span>${esc(c.label)}</span></div>
          <div class="vk-stat-value">${esc(c.value)}</div>
        </div>`).join('');
      statsHost.hidden = rows.length === 0;
    }
    tbody.innerHTML = rows.length ? rows.map((ev) => {
      const date = String(ev.date).slice(0,10);
      const url = `/5k-verde/events/${encodeURIComponent(ev.editionNumber)}?courseSlug=${encodeURIComponent(currentCourseSlug())}`;
      const male = ev.maleFirstFinisher ? `${esc(ev.maleFirstFinisher.name)} ${fmtTime(ev.maleFirstFinisher.timeSeconds)}` : '—';
      const female = ev.femaleFirstFinisher ? `${esc(ev.femaleFirstFinisher.name)} ${fmtTime(ev.femaleFirstFinisher.timeSeconds)}` : '—';
      return `<tr class="vk-row-link" data-event-url="${esc(url)}"><td><a href="${esc(url)}">${ev.editionNumber}</a></td><td>${esc(fmtDate(ev.date))}</td><td>${ev.finishersCount}</td><td>${ev.volunteersCount}</td><td>${male}</td><td>${female}</td></tr>`;
    }).join('') : '<tr><td colspan="6">No hay quedadas todavía.</td></tr>';
    tbody.querySelectorAll('tr[data-event-url]').forEach((row) => {
      row.addEventListener('click', (event) => {
        if (event.target.closest('a, button')) return;
        row.querySelector('a')?.click();
      });
    });
  } catch {
    tbody.innerHTML = '<tr><td colspan="6">No se pudo cargar el historial.</td></tr>';
  }
}

let _eventFinishers = [];
const RESULTS_SORT_KEY = 'fkv_results_sort';
function readResultsSort() {
  try {
    const raw = JSON.parse(localStorage.getItem(RESULTS_SORT_KEY) || 'null');
    const sort = String(raw?.sort || 'position');
    const dir = raw?.dir === 'asc' || raw?.dir === 'desc' ? raw.dir : '';
    return { sort, dir };
  } catch { return { sort: 'position', dir: '' }; }
}
function writeResultsSort(sort, dir) {
  try { localStorage.setItem(RESULTS_SORT_KEY, JSON.stringify({ sort, dir })); } catch {}
}
function resultsSortDirFor(sort, dir) {
  if (dir === 'asc' || dir === 'desc') return dir;
  return sort === 'ageGrade' ? 'desc' : 'asc';
}
function syncResultsSortHeaders() {
  const { sort, dir } = readResultsSort();
  const activeDir = resultsSortDirFor(sort, dir);
  document.querySelectorAll('#results-table thead th[data-sort], #results-table thead [data-sort]').forEach((el) => {
    // support both th[data-sort] and button[data-sort]
  });
  document.querySelectorAll('#results-table thead th').forEach((th) => {
    const btn = th.querySelector('[data-sort]');
    const key = btn?.getAttribute('data-sort') || th.getAttribute('data-sort');
    const active = key === sort;
    th.setAttribute('aria-sort', active ? (activeDir === 'asc' ? 'ascending' : 'descending') : 'none');
    th.classList.toggle('is-sorted', active);
    if (btn) btn.setAttribute('data-dir', active ? activeDir : '');
  });
}
function renderEventRows(tbody) {
  if (!tbody) return;
  const query = $('results-search')?.value || '';
  const { sort, dir } = readResultsSort();
  const rows = filterAndSortFinishers(_eventFinishers, { query, sort, dir });
  tbody.innerHTML = rows.length ? rows.map((f) => {
    const name = f.runnerId ? `<a href="/5k-verde/parkrunner/${encodeURIComponent(f.runnerId)}/">${esc(f.displayName)}</a>` : esc(f.displayName);
    const totalRuns = Number(f.userTotalRunsAtEvent || 0);
    const milestones = new Set([10,25,50,100,150,200,250,300,350,400,450,500]);
    const milestone = milestones.has(totalRuns) ? ` ${milestoneBadge(totalRuns)}` : '';
    const timeBadges = `${f.isPB ? ' <span class="vk-badge vk-badge--pb">Mejor marca</span>' : ''}${f.isFirstTimer ? ' <span class="vk-badge vk-badge--first">Primera vez</span>' : ''}`;
    const genderLabels = { Male: 'Hombre', Female: 'Mujer', Other: 'Otro' };
    const genderLabel = genderLabels[f.gender] || f.gender || '';
    const gender = genderLabel ? `${esc(genderLabel)}${f.genderPosition ? ` (${f.genderPosition}/${f.genderTotal || '?'})` : ''}` : '—';
    const fmtAgeGroup = (code) => {
      const m = String(code || '').match(/^([JSV])([MW])(.+)$/);
      if (!m) return code || '';
      const female = m[2] === 'W';
      const labels = { J: female ? 'Júnior F' : 'Júnior M', S: female ? 'Sénior F' : 'Sénior M', V: female ? 'Veterana' : 'Veterano' };
      return `${labels[m[1]] || m[1]} ${m[3]}`;
    };
    const age = f.ageGroup ? `${esc(fmtAgeGroup(f.ageGroup))}${f.ageGrade ? ` · ${Number(f.ageGrade).toFixed(2)}%` : ''}` : '—';
    return `<tr><td>${f.position}</td><td>${name}${milestone}<div class="vk-sub">${totalRuns} ${totalRuns === 1 ? 'quedada' : 'quedadas'}</div></td><td>${gender}</td><td>${age}</td><td>${esc(f.club || '—')}</td><td>${fmtTime(f.timeSeconds)}${timeBadges}</td></tr>`;
  }).join('') : '<tr><td colspan="6">No hay resultados.</td></tr>';
  syncResultsSortHeaders();
}

const RESULTS_DENSITY_KEY = 'fkv_results_density';
function readResultsDensity() {
  try { const v = localStorage.getItem(RESULTS_DENSITY_KEY); return v === 'compact' ? 'compact' : 'detailed'; } catch { return 'detailed'; }
}
function applyTableDensity(density) {
  const table = $('results-table');
  const d = density === 'compact' || density === 'detailed' ? density : readResultsDensity();
  if (table) table.classList.toggle('vk-table--compact', d === 'compact');
  document.querySelectorAll('[data-density]').forEach((btn) => {
    const on = btn.getAttribute('data-density') === d;
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

function renderEventStats(ev, finishers) {
  const host = $('event-stats');
  if (!host) return;
  const list = Array.isArray(finishers) ? finishers : [];
  if (!list.length) { host.innerHTML = ''; host.hidden = true; return; }
  host.hidden = false;
  const total = list.length;
  const pbs = list.filter((f) => f.isPB).length;
  const firstTimers = list.filter((f) => f.isFirstTimer).length;
  const first = list[0] || null;
  const firstMale = list.find((f) => f.gender === 'Male') || null;
  const firstFemale = list.find((f) => f.gender === 'Female') || null;
  const nameLink = (f) => {
    if (!f) return '<span class="vk-event-stat-na">—</span>';
    const name = esc(f.displayName || (f.runnerId ? `@${f.runnerId}` : 'Unknown'));
    const time = fmtTime(f.timeSeconds);
    if (f.runnerId) return `<a class="vk-event-stat-name" href="/5k-verde/parkrunner/${encodeURIComponent(f.runnerId)}/">${name}</a><span class="vk-event-stat-time">${esc(time)}</span>`;
    return `<span class="vk-event-stat-name">${name}</span><span class="vk-event-stat-time">${esc(time)}</span>`;
  };
  const cards = [
    { label: 'Participantes', value: String(total), icon: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>' },
    { label: 'Primero/a', value: nameLink(first), raw: true, icon: '<path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0z"/>' },
    { label: 'Primer hombre', value: nameLink(firstMale), raw: true, icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2"/>' },
    { label: 'Primera mujer', value: nameLink(firstFemale), raw: true, icon: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2"/>' },
    { label: 'Mejores marcas', value: String(pbs), icon: '<path d="M13 2L3 14h9l-1 8 10-12h-9z"/>' },
    { label: 'Primera vez', value: String(firstTimers), icon: '<path d="M12 2v4"/><path d="M12 18v4"/><path d="M4.93 4.93l2.83 2.83"/><path d="M16.24 16.24l2.83 2.83"/><path d="M2 12h4"/><path d="M18 12h4"/><path d="M4.93 19.07l2.83-2.83"/><path d="M16.24 7.76l2.83-2.83"/>' },
  ];
  host.innerHTML = cards.map((c) => `
    <div class="vk-card vk-stat-card vk-event-stat">
      <div class="vk-stat-label"><span class="vk-stat-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${c.icon}</svg></span><span>${esc(c.label)}</span></div>
      <div class="vk-stat-value${c.raw ? ' vk-stat-value--text' : ''}">${c.raw ? c.value : esc(c.value)}</div>
    </div>`).join('');
}

async function loadEventDetail() {
  const tbody = $('results-tbody');
  const title = $('event-title');
  if (!tbody || !title) return;
  const parts = location.pathname.split('/').filter(Boolean);
  const last = parts[parts.length - 1] || '';
  const prev = parts[parts.length - 2] || '';
  let url = null;
  const slugQ = `?courseSlug=${encodeURIComponent(currentCourseSlug())}`;
  if (prev === 'results' && /^\d{4}-\d{2}-\d{2}$/.test(last)) url = `/api/5k-verde/results/${last}${slugQ}`;
  else if (last === 'latest') url = `/api/5k-verde/results/latest${slugQ}`;
  else if (prev === 'events' && /^\d+$/.test(last)) {
    const fromQuery = new URLSearchParams(location.search).get('courseSlug');
    url = `/api/5k-verde/events/${last}?courseSlug=${encodeURIComponent(fromQuery || currentCourseSlug())}`;
  }
  if (!url) return;
  $('results-search')?.addEventListener('input', () => renderEventRows(tbody));
  document.querySelectorAll('#results-table thead [data-sort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.getAttribute('data-sort') || 'position';
      const cur = readResultsSort();
      const currentDir = resultsSortDirFor(cur.sort, cur.dir);
      let nextDir;
      if (cur.sort === key) {
        nextDir = currentDir === 'asc' ? 'desc' : 'asc';
      } else {
        nextDir = key === 'ageGrade' ? 'desc' : 'asc';
      }
      writeResultsSort(key, nextDir);
      renderEventRows(tbody);
    });
  });
  document.querySelectorAll('[data-density]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const d = btn.getAttribute('data-density') === 'compact' ? 'compact' : 'detailed';
      try { localStorage.setItem(RESULTS_DENSITY_KEY, d); } catch {}
      applyTableDensity(d);
    });
  });
  applyTableDensity(readResultsDensity());
  try {
    const data = await fetchJson(url);
    const ev = data.event;
    const courseLabel = ev.locationName || '5K La Vuelta Verde';
    title.textContent = `${courseLabel} · Edición #${ev.editionNumber} · ${fmtDate(ev.date)}`;
    const courseName = $('event-course-name');
    if (courseName) {
      const distance = Number(ev.distanceKm) > 0 ? ` (${Number(ev.distanceKm)} km)` : '';
      courseName.textContent = `5K La Vuelta Verde${distance}`;
    }
    const courseLink = $('event-course-link');
    if (courseLink) courseLink.setAttribute('href', '/5k-verde/course');
    _eventFinishers = ev.finishers || [];
    renderEventStats(ev, _eventFinishers);
    void renderEventStatusBanner(ev);
    renderEventRows(tbody);
  } catch {
    title.textContent = 'Quedada no encontrada';
    tbody.innerHTML = '<tr><td colspan="6">No se pudo cargar la quedada.</td></tr>';
  }
}

async function renderEventStatusBanner(ev) {
  const host = $('event-status');
  if (!host) return;
  const isoDate = String(ev.date || '').slice(0, 10);
  const courseSlug = ev.courseSlug || currentCourseSlug();
  let state = ev.publicStatus || 'normal';
  let message = ev.publicStatusMessage || '';
  if (state === 'normal' && isoDate) {
    try {
      const data = await fetchJson(`/api/5k-verde/event-status?courseSlug=${encodeURIComponent(courseSlug)}&date=${encodeURIComponent(isoDate)}`);
      state = data?.status?.state || 'normal';
      message = data?.status?.message || '';
    } catch { /* keep event fields */ }
  }
  if (state === 'normal') { host.hidden = true; host.textContent = ''; return; }
  const label = state === 'cancelled' ? 'Quedada cancelada' : 'Aviso de la quedada';
  host.textContent = `${label}${message ? ': ' + message : ''}`;
  host.hidden = false;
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
    const idLine = $('runner-id-line');
    if (idLine) idLine.textContent = r.runnerId ? `ID ${r.runnerId} · Perfil público /5k-verde/parkrunner/${r.runnerId}/` : '';
    if (summary) {
      const cards = [
        ['Carreras', r.totalRuns],
        ['Mejor tiempo', fmtTime(r.pbSeconds)],
        ['Mejor posición', r.bestPosition ?? '—'],
        ['Mejor age grade', r.bestAgeGrade ? `${Number(r.bestAgeGrade).toFixed(2)}%` : '—'],
      ];
      if (r.nextMilestone) cards.push(['Próximo hito', milestoneBadge(r.nextMilestone, { className: 'vk-milestone--lg' }), true]);
      if (r.milestone) cards.push(['Hito', milestoneBadge(r.milestone, { className: 'vk-milestone--lg' }), true]);
      summary.innerHTML = cards.map(([k,v,html]) => statCard(k, v, { html: !!html })).join('');
    }
    const rows = data.history || [];
    tbody.innerHTML = rows.length ? rows.map((h) => {
      const pb = h.isPB ? '<span class="vk-badge vk-badge--pb">Mejor marca</span>' : '—';
      const courseSlug = String(h.courseSlug || '').trim();
      const rawName = String(h.locationName || '').trim();
      const courseName = (rawName && rawName !== '5K La Vuelta Verde') ? rawName : (courseSlug === 'ciudad-real-playa-park' ? 'Ciudad Real - Playa Park' : (rawName || 'Recorrido'));
      const courseHref = courseSlug ? `/5k-verde/course/${encodeURIComponent(courseSlug)}/` : '/5k-verde/course';
      const eventHref = `/5k-verde/events/${encodeURIComponent(h.editionNumber)}?courseSlug=${encodeURIComponent(courseSlug || currentCourseSlug())}`;
      return `<tr><td data-label="Fecha">${esc(fmtDate(h.date))}</td><td data-label="Evento"><a href="${eventHref}">#${h.editionNumber}</a></td><td data-label="Recorrido"><a href="${courseHref}">${esc(courseName)}</a></td><td data-label="Posición">${h.position ?? '—'}</td><td data-label="Tiempo">${fmtTime(h.timeSeconds)}</td><td data-label="Age Grade">${h.ageGrade ? Number(h.ageGrade).toFixed(2)+'%' : '—'}</td><td data-label="Mejor marca">${pb}</td></tr>`;
    }).join('') : '<tr><td colspan="7">Sin historial.</td></tr>';
  } catch {
    title.textContent = 'Corredor no encontrado';
    const tbody2 = $('runner-history');
    if (tbody2) tbody2.innerHTML = '<tr><td colspan="7">No se pudo cargar el historial.</td></tr>';
  }
}

function renderMapFallback(el, cfg) {
  if (!el) return;
  const m = cfg.map || {};
  el.textContent = '';
  if (m.imageUrl) {
    const img = document.createElement('img');
    img.className = 'vk-map-fallback-img';
    img.src = m.imageUrl;
    img.alt = m.alt || 'Mapa del recorrido';
    el.appendChild(img);
    return;
  }
  const p = document.createElement('p');
  p.className = 'vk-help vk-map-fallback';
  p.textContent = 'El mapa interactivo no está disponible. Usa la descripción del recorrido y el enlace a OpenStreetMap.';
  el.appendChild(p);
}

function trackToLatLngs(trackSpec) {
  if (!trackSpec || !trackSpec.data) return [];
  if (trackSpec.format === 'gpx') return parseGpxTrack(trackSpec.data);
  if (trackSpec.format === 'encoded_polyline') {
    try { return decodePolyline(trackSpec.data); } catch { return []; }
  }
  return geojsonToLatLngs(trackSpec.data);
}

function renderHeroRoutePreview(el, cfg) {
  if (!el) return;
  const osm = (cfg.map && cfg.map.osm) || {};
  const points = trackToLatLngs(osm.track);
  el.textContent = '';
  if (points.length < 2) {
    const p = document.createElement('p');
    p.className = 'vk-help';
    p.textContent = 'Ver recorrido';
    el.appendChild(p);
    return;
  }
  const width = 320;
  const height = 160;
  const pad = 18;
  const lats = points.map((p) => p[0]);
  const lngs = points.map((p) => p[1]);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const spanLat = Math.max(maxLat - minLat, 1e-6);
  const spanLng = Math.max(maxLng - minLng, 1e-6);
  const scale = Math.min((width - pad * 2) / spanLng, (height - pad * 2) / spanLat);
  const offsetX = (width - spanLng * scale) / 2;
  const offsetY = (height - spanLat * scale) / 2;
  const project = (lat, lng) => [offsetX + (lng - minLng) * scale, height - (offsetY + (lat - minLat) * scale)];
  const coords = points.map((p) => project(p[0], p[1]));
  const d = coords.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Vista previa del recorrido de 5K La Vuelta Verde');
  const title = document.createElementNS(ns, 'title');
  title.textContent = 'Recorrido 5K La Vuelta Verde';
  svg.appendChild(title);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'var(--brand)');
  path.setAttribute('stroke-width', '5');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.appendChild(path);
  const start = osm.start && Number.isFinite(osm.start.lat) && Number.isFinite(osm.start.lng)
    ? project(osm.start.lat, osm.start.lng)
    : coords[0];
  const finish = osm.finish && Number.isFinite(osm.finish.lat) && Number.isFinite(osm.finish.lng)
    ? project(osm.finish.lat, osm.finish.lng)
    : coords[coords.length - 1];
  for (const [pt, fill] of [[start, 'var(--brand)'], [finish, 'var(--brand-strong)']]) {
    const marker = document.createElementNS(ns, 'circle');
    marker.setAttribute('cx', pt[0].toFixed(1));
    marker.setAttribute('cy', pt[1].toFixed(1));
    marker.setAttribute('r', '6');
    marker.setAttribute('fill', fill);
    marker.setAttribute('stroke', 'var(--surface)');
    marker.setAttribute('stroke-width', '3');
    svg.appendChild(marker);
  }
  el.appendChild(svg);
}

function initCourseMap(cfg) {
  const el = $('course-map-canvas');
  if (!el) return;
  const osm = (cfg.map && cfg.map.osm) || {};
  const fsBtn = $('course-map-fullscreen');
  if (fsBtn && !fsBtn.dataset.bound) {
    fsBtn.dataset.bound = '1';
    fsBtn.addEventListener('click', () => {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else el.requestFullscreen?.().catch(() => {});
    });
  }
  if (!osm.enabled || !window.L) {
    renderMapFallback(el, cfg);
    return;
  }
  const center = osm.center || { lat: 40.4168, lng: -3.7038 };
  const zoom = osm.zoom || 15;
  const map = window.L.map(el, { scrollWheelZoom: false }).setView([center.lat, center.lng], zoom);
  window.L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    maxZoom: 19,
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
  }).addTo(map);
  document.addEventListener('fullscreenchange', () => map.invalidateSize());
  const bounds = [];
  const points = trackToLatLngs(osm.track);
  if (points.length >= 2) {
    try {
      window.L.polyline(points, { color: '#0b2a1b', weight: 9, opacity: 0.8 }).addTo(map);
      const line = window.L.polyline(points, { color: '#b7ff4a', weight: 4.5, opacity: 0.98 }).addTo(map);
      if (line.getBounds && line.getBounds().isValid()) bounds.push(line.getBounds());
      const cum = cumulativeDistances(points);
      const total = cum[cum.length - 1] || 0;
      const kmIcon = (km) => window.L.divIcon({
        className: 'vk-km-marker',
        html: `<span>${km}K</span>`,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });
      const arrowIcon = (bearing) => window.L.divIcon({
        className: 'vk-route-arrow',
        html: `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 2L20 21L12 16L4 21Z" fill="#ffffff" stroke="#16603a" stroke-width="2" stroke-linejoin="round" transform="rotate(${Number(bearing).toFixed(0)} 12 12)"/></svg>`,
        iconSize: [18, 18],
        iconAnchor: [9, 9],
      });
      for (let km = 1; km * 1000 < total - 10; km++) {
        const at = pointAtDistance(points, cum, km * 1000);
        if (at) window.L.marker(at.point, { icon: kmIcon(km), interactive: false, keyboard: false, zIndexOffset: 600 }).addTo(map);
      }
      for (let dist = 300; dist < total - 80; dist += 500) {
        const at = pointAtDistance(points, cum, dist);
        if (at) window.L.marker(at.point, { icon: arrowIcon(at.bearing), interactive: false, keyboard: false }).addTo(map);
      }
    } catch {}
  }
  const endpointIcon = (label, kind) => window.L.divIcon({
    className: `vk-endpoint-marker vk-endpoint-marker--${kind}`,
    html: `<span class="vk-endpoint-dot"></span><span class="vk-endpoint-label">${esc(label)}</span>`,
    iconSize: [12, 12],
    iconAnchor: [6, 6],
  });
  const addMarker = (pt, label, kind) => {
    if (!pt || typeof pt.lat !== 'number' || typeof pt.lng !== 'number' || (pt.lat === 0 && pt.lng === 0)) return;
    window.L.marker([pt.lat, pt.lng], { icon: endpointIcon(label, kind), zIndexOffset: 500 })
      .addTo(map)
      .bindPopup(esc(label || ''));
    bounds.push(window.L.latLngBounds([[pt.lat, pt.lng], [pt.lat, pt.lng]]));
  };
  const start = osm.start;
  const finish = osm.finish;
  const validPoint = (pt) => pt && typeof pt.lat === 'number' && typeof pt.lng === 'number' && !(pt.lat === 0 && pt.lng === 0);
  const closeEndpoints = validPoint(start) && validPoint(finish)
    && haversineMeters([start.lat, start.lng], [finish.lat, finish.lng]) < 40;
  if (closeEndpoints) {
    const combined = start.label && /meta/i.test(start.label)
      ? start.label
      : (start.label && finish.label ? `${start.label} / ${finish.label}` : 'Salida / Meta');
    addMarker(start, combined, 'start');
  } else {
    addMarker(start, start?.label || 'Salida', 'start');
    addMarker(finish, finish?.label || 'Meta', 'finish');
  }
  if (bounds.length === 1) map.fitBounds(bounds[0], { padding: [32, 32], maxZoom: 17 });
  if (bounds.length > 1) {
    let b = bounds[0];
    for (let i = 1; i < bounds.length; i++) b = b.extend(bounds[i]);
    map.fitBounds(b, { padding: [32, 32] });
  }
  const link = $('course-map-osm-link');
  if (link) link.href = osm.externalRouteUrl || cfg.map?.externalRouteUrl || `https://www.openstreetmap.org/#map=${zoom}/${center.lat}/${center.lng}`;
}

async function loadCourse() {
  const latestBody = $('latest-results-body');
  const historyBody = $('event-history-body');
  const safetyList = $('safety-list');
  const mapEl = $('course-map-canvas');
  const heroPreview = $('hero-route-preview');
  if (!latestBody && !historyBody && !safetyList && !mapEl && !heroPreview) return;
  try {
    const needResults = Boolean(latestBody || historyBody);
    const slug = currentCourseSlug();
    const courseApi = slug ? `/api/5k-verde/course/${encodeURIComponent(slug)}` : '/api/5k-verde/course';
    const [courseData, resultsData] = await Promise.all([
      fetchJson(courseApi),
      needResults ? fetchJson(`/api/5k-verde/results?courseSlug=${encodeURIComponent(slug)}`) : Promise.resolve({ results: [] }),
    ]);
    const cfg = courseData.course || {};
    const overviewTitle = $('course-overview-title');
    const overviewText = $('course-overview-text');
    if (overviewTitle && cfg.course?.name) overviewTitle.textContent = cfg.course.name;
    if (overviewText && cfg.course) {
      const c = cfg.course;
      if (c.summary) {
        overviewText.textContent = c.summary;
      } else {
        const parts = [];
        if (c.terrain) parts.push(c.terrain);
        if (c.surface && c.surface !== c.terrain) parts.push(c.surface);
        const seen = new Set();
        const uniq = parts.filter((p) => { const k = String(p).toLowerCase().trim(); if (seen.has(k)) return false; seen.add(k); return true; });
        if (uniq.length) overviewText.textContent = uniq.join(' · ');
      }
    }
    const infoName = $('course-info-name');
    if (infoName && cfg.course?.name) infoName.textContent = cfg.course.name;
    const infoWhere = $('course-info-where');
    if (infoWhere) {
      const start = cfg.gettingThere?.start || cfg.course?.name || '';
      const place = String(start).split('.')[0].trim();
      infoWhere.textContent = place ? `${place}. Consulta el mapa y “Cómo llegar” para más detalles.` : 'Consulta el mapa y la sección “Cómo llegar”.';
    }
    const nextText = $('course-next-text');
    if (nextText) {
      const now = new Date();
      const day = now.getDay(); // 0 Sun ... 6 Sat
      const daysUntilSat = (6 - day + 7) % 7 || 7;
      const next = new Date(now);
      next.setHours(9,0,0,0);
      next.setDate(now.getDate() + daysUntilSat);
      const when = next.toLocaleDateString('es-ES', { weekday:'long', year:'numeric', month:'long', day:'numeric' });
      const whenLabel = when.charAt(0).toUpperCase() + when.slice(1);
      let text = `${whenLabel} · 9:00`;
      try {
        const news = await fetchJson(`/api/5k-verde/news?courseSlug=${encodeURIComponent(currentCourseSlug())}`);
        const st = news.status || {};
        if (st.state === 'cancelled') text = `Cancelado · ${whenLabel} · 9:00. ${st.message || ''}`.trim();
        else if (st.state === 'ongoing') text = `Quedada en curso. ${st.message || ''}`.trim();
      } catch { /* keep default */ }
      nextText.textContent = text;
    }
    initCourseMap(cfg);
    renderHeroRoutePreview(heroPreview, cfg);
    if (safetyList) safetyList.innerHTML = ((cfg.safety && cfg.safety.bullets) || []).map((b) => `<li>${esc(b)}</li>`).join('') || '<li>Pendiente de confirmar.</li>';
    const steps = $('course-steps');
    if (steps) steps.innerHTML = ((cfg.description && cfg.description.steps) || []).map((b) => `<li>${esc(b)}</li>`).join('') || '<li>Pendiente de confirmar.</li>';
    const fac = $('facilities-list');
    if (fac) fac.innerHTML = ((cfg.facilities && cfg.facilities.bullets) || []).map((b) => `<li>${esc(b)}</li>`).join('') || '<li>Pendiente de confirmar.</li>';
    const getting = $('getting-there');
    if (getting) {
      const gt = cfg.gettingThere || {};
      const parts = [];
      if (gt.start) parts.push(`<p><strong>Punto de salida:</strong> ${esc(gt.start)}</p>`);
      if (Array.isArray(gt.publicTransport) && gt.publicTransport.length) parts.push(`<p><strong>Transporte público:</strong> ${esc(gt.publicTransport.join(' '))}</p>`);
      if (Array.isArray(gt.onFoot) && gt.onFoot.length) parts.push(`<p><strong>A pie / bici:</strong> ${esc(gt.onFoot.join(' '))}</p>`);
      if (Array.isArray(gt.byCar) && gt.byCar.length) parts.push(`<p><strong>En coche:</strong> ${esc(gt.byCar.join(' '))}</p>`);
      getting.innerHTML = parts.join('') || '<p>Pendiente de confirmar.</p>';
    }
    const coffee = $('post-run-coffee');
    if (coffee) {
      const pc = cfg.postRunCoffee || {};
      const pieces = [];
      if (pc.name) pieces.push(`<p><strong>${esc(pc.name)}</strong></p>`);
      if (pc.text) pieces.push(`<p>${esc(pc.text)}</p>`);
      coffee.innerHTML = pieces.join('') || '<p class="vk-help">Pendiente de confirmar.</p>';
    }
    const rows = resultsData.results || [];
    if (historyBody) {
      historyBody.innerHTML = rows.length ? `<div class="vk-table-wrap"><table class="vk-table"><thead><tr><th>Quedada #</th><th>Fecha</th><th>Finishers</th><th>Voluntarios</th><th>Primer hombre</th><th>Primera mujer</th></tr></thead><tbody>${rows.map((ev)=>{ const date=String(ev.date).slice(0,10); const male=ev.maleFirstFinisher?`${esc(ev.maleFirstFinisher.name)} ${fmtTime(ev.maleFirstFinisher.timeSeconds)}`:'—'; const female=ev.femaleFirstFinisher?`${esc(ev.femaleFirstFinisher.name)} ${fmtTime(ev.femaleFirstFinisher.timeSeconds)}`:'—'; return `<tr><td><a href="/5k-verde/results/${esc(date)}/">#${ev.editionNumber}</a></td><td>${esc(fmtDate(ev.date))}</td><td>${ev.finishersCount}</td><td>${ev.volunteersCount}</td><td>${male}</td><td>${female}</td></tr>`; }).join('')}</tbody></table></div>` : '<p>No hay eventos todavía.</p>';
    }
    if (latestBody) {
      const ev = rows[0];
      const latestSection = latestBody.closest('#latest-results');
      if (latestSection) latestSection.hidden = !ev;
      latestBody.innerHTML = ev ? `<p><a href="/5k-verde/results/${String(ev.date).slice(0,10)}/">Edición #${ev.editionNumber}</a> · ${fmtDate(ev.date)} · ${ev.finishersCount} finishers · ${ev.volunteersCount} voluntarios</p>` : '';
    }
  } catch {
    if (latestBody) latestBody.textContent = 'No se pudo cargar.';
  }
}

async function getCsrf() {
  try {
    const data = await fetchJson('/api/auth/csrf', { credentials: 'same-origin' });
    return data.csrfToken || data.token || '';
  } catch { return ''; }
}

let _turnstileSiteKey = null;
let _turnstilePromise = null;
let _turnstileWidgets = new Map();
async function ensureTurnstile() {
  if (!_turnstilePromise) {
    _turnstilePromise = (async () => {
      try {
        const data = await fetchJson('/api/5k-verde/config');
        _turnstileSiteKey = data?.config?.turnstileSiteKey || '';
      } catch { _turnstileSiteKey = ''; }
      if (!_turnstileSiteKey) return '';
      if (!window.turnstile) {
        await new Promise((resolve) => {
          const s = document.createElement('script');
          s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
          s.async = true; s.onload = resolve; s.onerror = resolve;
          document.head.appendChild(s);
        });
      }
      return _turnstileSiteKey;
    })();
  }
  return _turnstilePromise;
}
async function renderTurnstile(containerId) {
  const key = await ensureTurnstile();
  const el = $(containerId);
  if (!key || !el || !window.turnstile || _turnstileWidgets.has(containerId)) return;
  try {
    const id = window.turnstile.render(el, { sitekey: key, theme: 'light' });
    _turnstileWidgets.set(containerId, id);
  } catch {}
}
function turnstileToken(containerId) {
  const id = _turnstileWidgets.get(containerId);
  if (id != null && window.turnstile) {
    try { return window.turnstile.getResponse(id) || ''; } catch { return ''; }
  }
  return '';
}

async function postApi(url, body) {
  const csrf = await getCsrf();
  return fetchJson(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    body: JSON.stringify(body || {}),
  });
}
async function putApi(url, body) {
  const csrf = await getCsrf();
  return fetchJson(url, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
    body: JSON.stringify(body || {}),
  });
}

let passwordToggleCount = 0;
function enhancePasswordToggles() {
  document.querySelectorAll('input[type="password"]').forEach((input) => {
    if (input.dataset.passwordToggle === '1') return;
    input.dataset.passwordToggle = '1';
    const wrap = document.createElement('span');
    wrap.className = 'vk-password-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    if (!input.id) input.id = `vk-password-${++passwordToggleCount}`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'vk-password-toggle';
    btn.textContent = 'Mostrar';
    btn.setAttribute('aria-label', 'Mostrar contraseña');
    btn.setAttribute('aria-pressed', 'false');
    btn.setAttribute('aria-controls', input.id);
    btn.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.textContent = show ? 'Ocultar' : 'Mostrar';
      btn.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña');
      btn.setAttribute('aria-pressed', show ? 'true' : 'false');
    });
    wrap.appendChild(btn);
  });
}

function bindTabs() {
  const tabs = Array.from(document.querySelectorAll('[data-tab]'));
  const panels = Array.from(document.querySelectorAll('[data-tab-panel]'));
  if (!tabs.length || !panels.length) return;
  const select = (name, pushHash) => {
    tabs.forEach((t) => {
      const on = t.getAttribute('data-tab') === name;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.tabIndex = on ? 0 : -1;
    });
    panels.forEach((p) => {
      const on = p.getAttribute('data-tab-panel') === name;
      p.classList.toggle('is-active', on);
      p.hidden = !on;
    });
    if (pushHash) {
      const url = new URL(location.href);
      url.hash = name;
      history.replaceState(null, '', url);
    }
  };
  tabs.forEach((t) => t.addEventListener('click', () => select(t.getAttribute('data-tab'), true)));
  const hash = (location.hash || '').replace('#', '');
  if (hash && panels.some((p) => p.getAttribute('data-tab-panel') === hash)) select(hash, false);
}

function bindAuth() {
  bindTabs();
  enhancePasswordToggles();
  renderTurnstile('turnstile-register');
  renderTurnstile('turnstile-forgot');
  renderTurnstile('turnstile-volunteer');
  const reg = $('register-form');
  if (reg) {
    const alertEl = $('register-status');
    const showRegisterError = (text) => {
      if (!alertEl) return;
      alertEl.textContent = text;
      alertEl.hidden = false;
    };
    reg.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (alertEl) { alertEl.textContent = ''; alertEl.hidden = true; }
      const fd = new FormData(reg);
      const email = String(fd.get('email') || '').trim();
      const password = String(fd.get('password') || '');
      const acceptTerms = Boolean(fd.get('acceptTerms'));
      if (!acceptTerms) {
        showRegisterError('Debes aceptar los Términos y la Privacidad para crear la cuenta.');
        return;
      }
      try {
        await postApi('/api/5k-verde/auth/register', {
          email,
          password,
          acceptTerms,
          turnstileToken: turnstileToken('turnstile-register'),
        });
        location.href = '/5k-verde/me/';
      } catch (err) {
        const code = err?.data?.error || '';
        let message = 'No se pudo registrar. Inténtalo de nuevo.';
        if (code === 'EMAIL_TAKEN') message = 'Ese email ya tiene cuenta. Prueba a iniciar sesión.';
        else if (code === 'RUNNER_ID_TAKEN') message = 'No se pudo generar tu ID. Inténtalo de nuevo.';
        else if (code === 'TURNSTILE_FAILED') message = 'No se pudo completar la verificación anti-bots. Recarga la página e inténtalo de nuevo.';
        else if (code === 'INVALID_BODY') message = 'Revisa el email y la contraseña (mínimo 8 caracteres).';
        else if (code === 'AUTH_CONFIG_ERROR') message = 'El registro no está configurado correctamente en el servidor.';
        else if (err?.status === 429) message = 'Demasiados intentos. Espera un poco y vuelve a probar.';
        else if (!navigator.onLine) message = 'Sin conexión. Revisa tu internet e inténtalo de nuevo.';
        showRegisterError(message);
      }
    });
  }
  const login = $('login-form');
  if (login) {
    const msg = document.createElement('p'); msg.className = 'vk-help'; msg.id = 'login-msg'; msg.setAttribute('role', 'status'); login.appendChild(msg);
    login.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(login);
      try {
        const email = String(fd.get('email') || '').trim();
        const password = String(fd.get('password') || $('login-password')?.value || '');
        await postApi('/api/5k-verde/auth/login', { email, password });
        msg.textContent = 'Sesión iniciada.';
        location.href = '/5k-verde/me/';
      } catch { msg.textContent = 'Email o contraseña incorrectos.'; }
    });
  }
  const forgot = $('forgot-form');
  if (forgot) {
    const msg = document.createElement('p'); msg.className = 'vk-help'; msg.id = 'forgot-msg'; msg.setAttribute('role', 'status'); forgot.appendChild(msg);
    forgot.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(forgot);
      const identifier = String(fd.get('identifier') || '').trim();
      try {
        await postApi('/api/5k-verde/auth/forgot-password', { identifier, turnstileToken: turnstileToken('turnstile-forgot') });
      } catch {}
      msg.textContent = 'Si los datos coinciden, recibirás un email con instrucciones.';
    });
  }
  const reset = $('reset-form');
  if (reset) {
    const msg = document.createElement('p'); msg.className = 'vk-help'; msg.id = 'reset-msg'; msg.setAttribute('role', 'status'); reset.appendChild(msg);
    reset.addEventListener('submit', async (e) => {
      e.preventDefault();
      const token = new URLSearchParams(location.search).get('token') || '';
      const fd = new FormData(reset);
      const newPassword = String(fd.get('password') || fd.get('newPassword') || $('reset-password')?.value || '');
      try {
        await postApi('/api/5k-verde/auth/reset-password', { token, newPassword });
        msg.textContent = 'Contraseña actualizada. Ya puedes iniciar sesión.';
        reset.reset();
        resetPasswordToggle(reset.querySelector('input[name="password"]'));
      } catch { msg.textContent = 'No se pudo restablecer la contraseña (enlace inválido o caducado).'; }
    });
  }
  const volunteer = $('volunteer-form');
  if (volunteer) {
    const msg = document.createElement('p'); msg.className = 'vk-help'; msg.id = 'volunteer-msg'; msg.setAttribute('role', 'status'); volunteer.appendChild(msg);
    volunteer.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(volunteer);
      try {
        await postApi('/api/5k-verde/volunteer', {
          name: String(fd.get('name') || '').trim(),
          contact: String(fd.get('contact') || fd.get('email') || '').trim(),
          message: String(fd.get('message') || '').trim(),
          turnstileToken: turnstileToken('turnstile-volunteer'),
        });
        msg.textContent = 'Gracias. Hemos recibido tu mensaje.';
        volunteer.reset();
      } catch { msg.textContent = 'No se pudo enviar. Inténtalo de nuevo.'; }
    });
  }
}

let mePromise = null;
function fetchCurrentUser() {
  if (!mePromise) mePromise = fetchJson('/api/5k-verde/me', { credentials: 'same-origin' });
  return mePromise;
}

async function updateAccountNav() {
  const link = document.querySelector('.vk-nav-account');
  if (!link) return;
  try {
    await fetchCurrentUser();
    link.href = '/5k-verde/me/';
    link.textContent = 'Mi perfil';
  } catch {}
}

async function loadWalletActions() {
  const wrap = $('wallet-actions');
  if (!wrap) return;
  const fallback = '<p class="vk-help">Puedes descargar el QR como imagen o imprimirlo.</p>';
  try {
    const data = await fetchJson('/api/5k-verde/me/wallet', { credentials: 'same-origin' });
    const parts = [];
    if (data.apple?.available) parts.push(`<a class="vk-btn" href="${esc(data.apple.url)}">Añadir a Apple Wallet</a>`);
    if (data.google?.available && data.google.url) parts.push(`<a class="vk-btn" href="${esc(data.google.url)}" target="_blank" rel="noopener noreferrer">Añadir a Google Wallet</a>`);
    wrap.innerHTML = parts.length ? parts.join('') : fallback;
  } catch {
    wrap.innerHTML = fallback;
  }
}

function populateBirthYearSelect() {
  const sel = $('profile-birth-year');
  if (!sel || sel.tagName !== 'SELECT' || sel.options.length > 1) return;
  const max = new Date().getFullYear();
  for (let y = max; y >= 1920; y--) {
    const opt = document.createElement('option');
    opt.value = String(y);
    opt.textContent = String(y);
    sel.appendChild(opt);
  }
}

async function loadProfile() {
  const form = $('profile-form');
  const title = $('profile-title');
  if (!form || !title) return;
  populateBirthYearSelect();
  try {
    const data = await fetchCurrentUser();
    const u = data.user || {};
    title.textContent = `Mi perfil (${u.runnerId || ''})`;
    const subtitle = $('profile-subtitle');
    if (subtitle) subtitle.textContent = u.runnerId ? `ID ${u.runnerId} · ${u.email || 'Sin email'}` : 'Gestiona tu QR, tus datos y tu cuenta.';
    const pub = $('profile-public-link');
    if (pub && u.runnerId) pub.href = `/5k-verde/parkrunner/${encodeURIComponent(u.runnerId)}/`;

    const ms = $('profile-milestone');
    if (ms && u.runnerId) {
      fetchJson(`/api/5k-verde/parkrunner/${encodeURIComponent(u.runnerId)}`)
        .then((pubData) => {
          const m = pubData?.runner?.milestone;
          ms.innerHTML = m ? milestoneBadge(m, { className: 'vk-milestone--lg' }) : '';
          if (m) ms.title = `Hito ${m}`;
        })
        .catch(() => { ms.innerHTML = ''; });
    }

    const qrEl = $('my-qr');
    if (qrEl && u.runnerId) {
      qrEl.textContent = '';
      const qrText = `5KVERDE:${u.runnerId}`;
      const img = document.createElement('img');
      img.className = 'vk-qr-img';
      img.width = 180;
      img.height = 180;
      img.src = qrSvgDataUrl(qrText);
      img.alt = `Código QR de ${u.runnerId}`;
      const code = document.createElement('code');
      code.className = 'vk-runner-code';
      code.textContent = qrText;
      qrEl.appendChild(img);
      qrEl.appendChild(code);
      const dl = $('download-qr');
      if (dl) {
        dl.disabled = false;
        dl.textContent = 'Descargar QR PNG';
        dl.addEventListener('click', () => {
          const png = qrPngDataUrl(qrText, { scale: 8 });
          if (!png) return;
          const a = document.createElement('a');
          a.href = png;
          a.download = `5k-verde-qr-${String(u.runnerId).replace(/[^a-zA-Z0-9_-]/g, '')}.png`;
          document.body.appendChild(a);
          a.click();
          a.remove();
        });
      }
    }
    const set = (id, val) => { const el = $(id); if (el && val !== undefined && val !== null) el.value = String(val); };
    set('profile-first', u.firstName || ''); set('profile-last', u.lastName || '');
    set('profile-club', u.club || ''); set('profile-gender', u.gender || ''); set('profile-birth-year', u.birthYear || '');
    const show = $('profile-show-full'); if (show) show.checked = !!u.showFullName;
    loadWalletActions();
  } catch (e) {
    if (e?.status === 401) { location.replace('/5k-verde/login'); return; }
    const msg = $('profile-msg'); if (msg) msg.textContent = 'No se pudo cargar el perfil.';
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('profile-msg');
    try {
      const body = {
        firstName: $('profile-first')?.value.trim() || '',
        lastName: $('profile-last')?.value.trim() || '',
        club: $('profile-club')?.value.trim() || '',
        gender: $('profile-gender')?.value || '',
        birthYear: $('profile-birth-year')?.value ? Number($('profile-birth-year').value) : null,
        showFullName: !!$('profile-show-full')?.checked,
      };
      await putApi('/api/5k-verde/me', body);
      if (msg) msg.textContent = 'Perfil guardado.';
    } catch { if (msg) msg.textContent = 'No se pudo guardar el perfil.'; }
  });
  const pw = $('password-form');
  if (pw) pw.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('password-msg');
    try {
      await putApi('/api/5k-verde/me/password', { currentPassword: $('current-password').value, newPassword: $('new-password').value });
      if (msg) msg.textContent = 'Contraseña actualizada.';
      pw.reset();
    } catch { if (msg) msg.textContent = 'No se pudo cambiar la contraseña.'; }
  });
  const logout = $('logout-btn');
  if (logout) logout.addEventListener('click', async () => { try { await postApi('/api/5k-verde/auth/logout', {}); } catch {} location.href = '/5k-verde/'; });
}

const FIELD_TOKEN_KEY = '5kverde_field_token';
const FIELD_SCOPE_KEY = '5kverde_field_scope';
const RUNNERS_CACHE_KEY = '5kverde_runners_cache';
const DRAFT_KEY = 'draft_5k_verde_v1';
let fieldCourses = [];
let fieldCourseEvents = {};

async function refreshDraftCourseStatus(courseSlug) {
  const badge = $('draft-course-status-badge');
  if (!badge) return;
  try {
    const data = await fetchJson(`/api/5k-verde/news?courseSlug=${encodeURIComponent(courseSlug || DEFAULT_COURSE_SLUG)}`);
    const state = data?.status?.state || 'normal';
    const label = state === 'cancelled' ? 'Cancelado' : state === 'ongoing' ? 'En curso' : 'Normal';
    badge.textContent = label;
    badge.className = 'vk-badge ' + (state === 'cancelled' ? 'vk-status--cancelled' : state === 'ongoing' ? 'vk-status--ongoing' : '');
  } catch {}
}

async function loadCourseEvents(courseSlug) {
  const slug = String(courseSlug || '').trim().toLowerCase();
  if (!slug) return [];
  if (fieldCourseEvents[slug]) return fieldCourseEvents[slug];
  try {
    const data = await fetchJson(`/api/5k-verde/results?courseSlug=${encodeURIComponent(slug)}`);
    fieldCourseEvents[slug] = Array.isArray(data.results) ? data.results : [];
  } catch {
    fieldCourseEvents[slug] = [];
  }
  return fieldCourseEvents[slug];
}
async function loadCourseEditionNumbers(courseSlug) {
  const events = await loadCourseEvents(courseSlug);
  return events.map((ev) => Number(ev.editionNumber)).filter((n) => Number.isInteger(n) && n > 0);
}

function nextSaturdayIso(base = new Date()) {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const day = d.getDay(); // 0 Sun ... 6 Sat
  const add = (6 - day + 7) % 7;
  d.setDate(d.getDate() + add);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

function loadDraft() {
  const empty = { draftId: `draft_${Date.now()}`, editionNumber: 1, date: nextSaturdayIso(), courseSlug: currentCourseSlug(), courseId: '', locationName: '5K La Vuelta Verde', distanceKm: 5, volunteersCount: 0, notes: '', finishers: [] };
  try {
    const raw = localStorage.getItem(DRAFT_KEY);
    if (!raw) return empty;
    const d = JSON.parse(raw);
    if (!d || !Array.isArray(d.finishers)) throw new Error('bad');
    return d;
  } catch {
    return empty;
  }
}

async function seedSimulatedRunners() {
  const token = getFieldToken();
  const csrf = await getCsrf();
  const res = await fetch('/api/5k-verde/admin/simulate-runners', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, Authorization: `Bearer ${token}` },
    body: JSON.stringify({}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function loadFieldCourses() {
  if (!$('field-auth-form')) return;
  try {
    const data = await fetchJson('/api/5k-verde/courses');
    fieldCourses = Array.isArray(data.courses) ? data.courses.filter((c) => c && c.id && c.name) : [];
  } catch {
    fieldCourses = [];
  }
  if (!fieldCourses.length) {
    try {
      const data = await fetchJson('/api/5k-verde/course');
      const c = data.course?.course;
      if (c?.name) fieldCourses = [{ id: 'default', name: c.name, locationName: c.name, distanceKm: Number(c.distanceKm) || 5 }];
    } catch {}
  }
  const d = loadDraft();
  if (fieldCourses.length) {
    const match = fieldCourses.find((c) => c.id === d.courseId)
      || fieldCourses.find((c) => c.name === d.locationName || c.locationName === d.locationName);
    if (match) {
      d.courseSlug = match.slug || match.id; d.courseId = match.id;
      d.locationName = match.locationName;
      d.distanceKm = match.distanceKm;
      saveDraft(d);
    } else if (!d.courseSlug && !d.courseId && (!d.locationName || d.locationName === '5K La Vuelta Verde')) {
      const first = fieldCourses[0];
      d.courseSlug = first.slug || first.id; d.courseId = first.id;
      d.locationName = first.locationName;
      d.distanceKm = first.distanceKm;
      saveDraft(d);
    }
  }
  renderDraft();
}
function saveDraft(d) {
  localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  if (lastPublishPackage && lastPublishPackage.draftSignature !== publishDraftSignature(d)) {
    invalidatePublishReview();
  }
}
function getFieldToken() { return sessionStorage.getItem(FIELD_TOKEN_KEY) || ''; }
function getFieldScope() { return sessionStorage.getItem(FIELD_SCOPE_KEY) || ''; }
function isAdminField() { return Boolean(getFieldToken()) && getFieldScope() === 'admin'; }
function isDraftSubmitted(d = loadDraft()) { return Boolean(d?.lastSyncedAt || d?.submittedForReviewAt); }
function isDraftLockedForVolunteer(d = loadDraft()) { return isDraftSubmitted(d) && !isAdminField(); }
function isDraftCaptureBlocked(d = loadDraft()) {
  if (d?.publishedAt) return true; // published: read-only
  if (!isDraftSubmitted(d)) return false;
  return true; // pending approval: block destructive/capture actions for everyone
}
function setFieldToken(t, scope = '') {
  if (t) {
    sessionStorage.setItem(FIELD_TOKEN_KEY, t);
    if (scope) sessionStorage.setItem(FIELD_SCOPE_KEY, scope);
  } else {
    sessionStorage.removeItem(FIELD_TOKEN_KEY);
    sessionStorage.removeItem(FIELD_SCOPE_KEY);
  }
}

let dialogResolver = null;
function showDialog({ title, message, confirmText = 'Aceptar', cancelText = 'Cancelar', showCancel = true, danger = false } = {}) {
  const backdrop = $('vk-dialog');
  if (!backdrop) {
    return Promise.resolve(showCancel ? false : true);
  }
  if (dialogResolver) return Promise.resolve(false);
  const titleEl = $('vk-dialog-title');
  const msgEl = $('vk-dialog-message');
  const confirmBtn = $('vk-dialog-confirm');
  const cancelBtn = $('vk-dialog-cancel');
  if (!titleEl || !msgEl || !confirmBtn || !cancelBtn) return Promise.resolve(false);
  const previousFocus = document.activeElement;
  titleEl.textContent = title || '';
  const details = Array.isArray(arguments[0]?.details) ? arguments[0].details.filter(Boolean) : [];
  if (details.length) {
    msgEl.innerHTML = `${esc(message || '')}<ul class="vk-dialog-warnings">${details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>`;
  } else {
    msgEl.textContent = message || '';
  }
  confirmBtn.textContent = confirmText;
  confirmBtn.className = danger ? 'vk-btn vk-btn-danger' : 'vk-btn vk-btn-primary';
  cancelBtn.textContent = cancelText;
  cancelBtn.hidden = !showCancel;
  backdrop.dataset.danger = danger ? '1' : '0';
  backdrop.hidden = false;
  document.body.classList.add('vk-dialog-open');
  confirmBtn.focus();
  return new Promise((resolve) => {
    const onConfirm = () => dialogResolver?.(true);
    const onCancel = () => dialogResolver?.(false);
    const onBackdrop = (e) => { if (e.target === backdrop) dialogResolver?.(false); };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        dialogResolver?.(false);
      } else if (e.key === 'Tab') {
        const focusables = [confirmBtn, cancelBtn].filter((b) => !b.hidden);
        const index = focusables.indexOf(document.activeElement);
        const next = e.shiftKey
          ? (index <= 0 ? focusables.length - 1 : index - 1)
          : (index === -1 || index === focusables.length - 1 ? 0 : index + 1);
        e.preventDefault();
        focusables[next]?.focus();
      }
    };
    dialogResolver = (value) => {
      backdrop.hidden = true;
      document.body.classList.remove('vk-dialog-open');
      confirmBtn.removeEventListener('click', onConfirm);
      cancelBtn.removeEventListener('click', onCancel);
      backdrop.removeEventListener('click', onBackdrop);
      document.removeEventListener('keydown', onKey);
      dialogResolver = null;
      if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
      resolve(value);
    };
    confirmBtn.addEventListener('click', onConfirm);
    cancelBtn.addEventListener('click', onCancel);
    backdrop.addEventListener('click', onBackdrop);
    document.addEventListener('keydown', onKey);
  });
}

async function openReportDialog(editionNumber, courseSlug) {
  const csrf0 = await getCsrf();
  const prevRes = await fetch('/api/5k-verde/admin/news/preview-report', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf0, 'Authorization': `Bearer ${getFieldToken()}` },
    body: JSON.stringify({ editionNumber, courseSlug }),
  });
  const prev = await prevRes.json().catch(() => ({}));
  if (prevRes.status === 401 || prev.error === 'UNAUTHORIZED') { setFieldToken('', ''); toast('Sesión caducada. Vuelve a iniciar sesión.'); return false; }
  if (!prevRes.ok || !prev.report) throw new Error(prev.error || 'PREVIEW_FAILED');
  const report = prev.report;
  const isEdit = !!report.existingPostId;
  const dlg = await showAdminActionDialog({
    title: `${isEdit ? 'Editar informe' : 'Informe'} · Edición #${editionNumber}`,
    wide: true,
    confirmText: isEdit ? 'Guardar cambios' : 'Publicar informe',
    cancelText: 'Cancelar',
    bodyHtml: `
      <p class="vk-help" style="margin-top:0;">${isEdit ? 'Edita el informe ya publicado.' : 'Revisa y edita el informe antes de publicarlo.'}</p>
      <div class="vk-dialog-field"><label>Título</label><input type="text" data-field="title" value="${esc(report.title || '')}" maxlength="200"></div>
      <div class="vk-dialog-field"><label>Contenido</label><textarea data-field="body" maxlength="20000">${esc(report.body || '')}</textarea></div>`,
  });
  if (!dlg.ok) return false;
  const csrf = await getCsrf();
  const res = await fetch('/api/5k-verde/admin/news/generate-report', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'Authorization': `Bearer ${getFieldToken()}` },
    body: JSON.stringify({ editionNumber, courseSlug, title: dlg.values.title || '', body: dlg.values.body || '' }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 || data.error === 'UNAUTHORIZED') { setFieldToken('', ''); toast('Sesión caducada. Vuelve a iniciar sesión.'); return false; }
  if (!res.ok) throw new Error(data.error || 'REPORT_FAILED');
  markPostAction(courseSlug, editionNumber, 'report');
  toast(`${data.updated ? 'Informe actualizado' : 'Informe publicado'}: ${data.post?.title || `Edición #${editionNumber}`}.`);
  void renderAdminPublishedList(_adminPendingEventsCache);
  return true;
}

async function openEmailDialog(editionNumber, courseSlug) {
  const csrf0 = await getCsrf();
  const prevRes = await fetch('/api/5k-verde/admin/events/notify-results/preview', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf0, 'Authorization': `Bearer ${getFieldToken()}` },
    body: JSON.stringify({ editionNumber, courseSlug }),
  });
  const prev = await prevRes.json().catch(() => ({}));
  if (prevRes.status === 401 || prev.error === 'UNAUTHORIZED') { setFieldToken('', ''); toast('Sesión caducada. Vuelve a iniciar sesión.'); return false; }
  if (!prevRes.ok) throw new Error(prev.error || 'PREVIEW_FAILED');
  const recipients = Array.isArray(prev.recipients) ? prev.recipients : [];
  const listHtml = recipients.length
    ? `<ul class="vk-recipient-list">${recipients.map((r) => `<li>${esc(r.displayName || r.runnerId || '—')} <span class="vk-help">(${esc(r.emailMasked || 'sin email')})</span></li>`).join('')}</ul>`
    : '<p class="vk-help">No hay destinatarios con email.</p>';
  const dlg = await showAdminActionDialog({
    title: `Enviar resultados · Edición #${editionNumber}`,
    wide: true,
    confirmText: `Enviar a ${recipients.length} persona(s)`,
    cancelText: 'Cancelar',
    bodyHtml: `
      <p style="margin-top:0;"><strong>Destinatarios:</strong> <span class="vk-badge">${recipients.length}</span></p>
      ${listHtml}
      <div class="vk-dialog-field" style="margin-top:.9rem;"><label>Asunto</label><div class="vk-dialog-preview" style="max-height:72px;">${esc(prev.subject || '')}</div></div>
      <div class="vk-dialog-field"><label>Vista previa del email</label><div class="vk-dialog-preview">${esc(prev.text || '')}</div></div>`,
  });
  if (!dlg.ok) return false;
  const csrf = await getCsrf();
  const res = await fetch('/api/5k-verde/admin/events/notify-results', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'Authorization': `Bearer ${getFieldToken()}` },
    body: JSON.stringify({ editionNumber, courseSlug }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 || data.error === 'UNAUTHORIZED') { setFieldToken('', ''); toast('Sesión caducada. Vuelve a iniciar sesión.'); return false; }
  if (!res.ok) throw new Error(data.error || 'EMAIL_FAILED');
  markPostAction(courseSlug, editionNumber, 'emails');
  toast(`Emails enviados: ${Number(data.sent) || 0}.`);
  void renderAdminPublishedList(_adminPendingEventsCache);
  return true;
}

function showAdminActionDialog({ title, bodyHtml = '', confirmText = 'Confirmar', cancelText = 'Cancelar', wide = false, showCancel = true } = {}) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'vk-dialog-backdrop';
    backdrop.style.display = 'flex';
    const dialog = document.createElement('div');
    dialog.className = 'vk-dialog' + (wide ? ' vk-dialog--wide' : '');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.innerHTML = `
      <h2 style="margin-top:0;">${esc(title || '')}</h2>
      <div class="vk-admin-dialog-body">${bodyHtml}</div>
      <div class="vk-actions" style="margin-top:1rem;justify-content:flex-end;">
        ${showCancel ? `<button type="button" class="vk-btn" data-role="cancel">${esc(cancelText)}</button>` : ''}
        <button type="button" class="vk-btn vk-btn-primary" data-role="confirm">${esc(confirmText)}</button>
      </div>`;
    backdrop.appendChild(dialog);
    document.body.appendChild(backdrop);
    document.body.classList.add('vk-dialog-open');
    const close = (ok) => {
      const values = {};
      dialog.querySelectorAll('[data-field]').forEach((el) => { values[el.getAttribute('data-field')] = el.value; });
      backdrop.remove();
      if (!document.querySelector('.vk-dialog-backdrop')) document.body.classList.remove('vk-dialog-open');
      resolve({ ok, values });
    };
    dialog.querySelector('[data-role="cancel"]')?.addEventListener('click', () => close(false));
    dialog.querySelector('[data-role="confirm"]').addEventListener('click', () => close(true));
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(false); });
    dialog.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); close(false); } });
    (dialog.querySelector('[data-role="confirm"]') || dialog).focus();
  });
}

let toastTimer = null;
function toast(message) {
  if (!message) return;
  let el = $('vk-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'vk-toast';
    el.className = 'vk-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add('is-visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('is-visible'), 3200);
}

let auditRequest = 0;
function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString('es-ES');
}

function adminCourseSlug() {
  return $('admin-course-slug')?.value || currentCourseSlug() || DEFAULT_COURSE_SLUG;
}

function updateAdminNewsLink() {
  const slug = adminCourseSlug();
  const a = $('admin-news-view-link');
  if (a) a.href = `${courseBase(slug)}/news/`;
  const c = $('admin-course-view-link');
  if (c) c.href = `${courseBase(slug)}/`;
}

let loadPendingServerEvents = async () => {};
let renderAdminPublishedList = async () => {};
let _adminPendingEventsCache = [];
let postActionKey = () => '';
let markPostAction = () => {};
let getPostAction = () => null;
async function loadAdminCourses() {
  const sel = $('admin-course-slug');
  if (!sel || sel.tagName !== 'SELECT') return;
  try {
    const data = await fetchJson('/api/5k-verde/courses');
    const courses = Array.isArray(data.courses) ? data.courses : [];
    const current = sel.value || DEFAULT_COURSE_SLUG;
    sel.innerHTML = courses.map((c) => {
      const slug = String(c.slug || '').trim();
      const name = String(c.name || slug).trim();
      return `<option value="${esc(slug)}">${esc(name)}</option>`;
    }).join('') || `<option value="${esc(DEFAULT_COURSE_SLUG)}">Ciudad Real - Playa Park</option>`;
    sel.value = courses.some((c) => c.slug === current) ? current : (sel.options[0]?.value || DEFAULT_COURSE_SLUG);
  } catch {
    if (!sel.options.length) sel.innerHTML = `<option value="${esc(DEFAULT_COURSE_SLUG)}">Ciudad Real - Playa Park</option>`;
  }
  updateAdminNewsLink();
  sel.onchange = () => { updateAdminNewsLink(); void loadAdminNews(); void loadAdminSimEvents(); void loadPendingServerEvents(); };
}

let _adminPendingFetch = { key: '', at: 0, promise: null };
function fetchAdminPending(courseSlug = '') {
  const key = String(courseSlug || '');
  const now = Date.now();
  if (_adminPendingFetch.promise && _adminPendingFetch.key === key && now - _adminPendingFetch.at < 1200) {
    return _adminPendingFetch.promise;
  }
  const promise = fetch(`/api/5k-verde/admin/events/pending?courseSlug=${encodeURIComponent(key)}`, {
    credentials: 'same-origin',
    headers: { 'Accept': 'application/json', 'Authorization': `Bearer ${getFieldToken()}` },
  }).then(async (r) => ({ status: r.status, data: await r.json().catch(() => ({})) }))
    .catch(() => ({ status: 0, data: {} }));
  _adminPendingFetch = { key, at: now, promise };
  return promise;
}

async function loadAdminSimEvents() {
  const simSel = $('delete-sim-event-edition');
  const eventStatusSel = $('event-status-edition');
  if ((!simSel || simSel.tagName !== 'SELECT') && (!eventStatusSel || eventStatusSel.tagName !== 'SELECT')) return;
  try {
    const slug = encodeURIComponent(adminCourseSlug());
    const [data, pendingRes] = await Promise.all([
      fetchJson(`/api/5k-verde/results?courseSlug=${slug}`),
      fetchAdminPending(adminCourseSlug()),
    ]);
    const pending = (pendingRes.status >= 200 && pendingRes.status < 300) ? pendingRes.data : {};
    const byEdition = new Map();
    for (const ev of [...(pending.events || []), ...(Array.isArray(data.results) ? data.results : [])]) {
      byEdition.set(Number(ev.editionNumber), ev);
    }
    const events = [...byEdition.values()];
    const fill = (sel, placeholder, filterFn = null) => {
      if (!sel || sel.tagName !== 'SELECT') return;
      const current = sel.value;
      const list = filterFn ? events.filter(filterFn) : events;
      sel.innerHTML = `<option value="">${esc(placeholder)}</option>` + list.map((ev) => {
        const n = Number(ev.editionNumber);
        const date = fmtDate(ev.date);
        const isoDate = String(ev.date || '').slice(0, 10);
        const st = ev.publicStatus && ev.publicStatus !== 'normal' ? ` · ${ev.publicStatus}` : '';
        const sim = ev.simulated ? ' · SIM' : '';
        return `<option value="${esc(n)}" data-date="${esc(isoDate)}">#${esc(n)} · ${esc(date)} (${esc(ev.finishersCount ?? 0)} finishers)${esc(st)}${esc(sim)}</option>`;
      }).join('');
      if (current && Array.from(sel.options).some((o) => o.value === current)) sel.value = current;
    };
    fill(simSel, 'Selecciona una edición simulada…', (ev) => !!ev.simulated);
    fill(eventStatusSel, 'Sin edición / futura');
  } catch {
    // keep existing options
  }
}

async function loadAdminNews() {
  const host = $('admin-news-list');
  if (!host) return;
  try {
    const data = await fetchJson(`/api/5k-verde/news?courseSlug=${encodeURIComponent(adminCourseSlug())}`);
    const status = data.status || {};
    const st = $('news-status-state');
    const msgInput = $('news-status-message');
    if (st) st.value = ['normal', 'ongoing', 'cancelled'].includes(status.state) ? status.state : 'normal';
    if (msgInput) msgInput.value = status.message || '';
    const badge = $('admin-course-status-badge');
    if (badge) {
      const state = st?.value || 'normal';
      const label = state === 'cancelled' ? 'Cancelado' : state === 'ongoing' ? 'En curso' : 'Normal';
      badge.textContent = label;
      badge.className = 'vk-badge ' + (state === 'cancelled' ? 'vk-status--cancelled' : state === 'ongoing' ? 'vk-status--ongoing' : '');
    }
    const posts = Array.isArray(data.posts) ? data.posts : [];
    if (!posts.length) {
      host.innerHTML = '<p class="vk-help">No hay noticias.</p>';
    } else {
      host.innerHTML = `<div class="vk-table-wrap vk-table-wrap--stack"><table class="vk-table vk-table--stack"><thead><tr><th scope="col">Fecha</th><th scope="col">Título</th><th scope="col"><span class="vk-sr-only">Acciones</span></th></tr></thead><tbody>${
        posts.map((p) => `<tr><td data-label="Fecha">${esc(fmtDate(p.publishedAt))}</td><td data-label="Título">${esc(p.title)}</td><td><button class="vk-btn vk-btn--danger-outline" type="button" data-news-delete="${esc(p.id)}" aria-label="Borrar noticia">${svgIcon('trash')}Borrar</button></td></tr>`).join('')
      }</tbody></table></div>`;
    }
    host.querySelectorAll('[data-news-delete]').forEach((btn) => btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-news-delete');
      if (!id) return;
      const ok = await showDialog({ title: 'Borrar noticia', message: 'Se eliminará esta noticia publicada.', confirmText: 'Borrar noticia', danger: true });
      if (!ok) return;
      try {
        const csrf = await getCsrf();
        const res = await fetch(`/api/5k-verde/admin/news/${encodeURIComponent(id)}`, {
          method: 'DELETE', credentials: 'same-origin',
          headers: { 'Accept': 'application/json', 'X-CSRF-Token': csrf, 'Authorization': `Bearer ${getFieldToken()}` },
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 || data.error === 'UNAUTHORIZED') { setFieldToken('', ''); void showDialog({ title: 'Sesión caducada', message: 'Vuelve a iniciar sesión como admin.', confirmText: 'Aceptar', showCancel: false }); return; }
        if (!res.ok) { void showDialog({ title: 'No se pudo borrar', message: 'No se pudo borrar la noticia.', confirmText: 'Aceptar', showCancel: false }); return; }
        await loadAdminNews();
        void loadAuditLogs();
      } catch {
        void showDialog({ title: 'No se pudo borrar', message: 'Comprueba la conexión.', confirmText: 'Aceptar', showCancel: false });
      }
    }));
  } catch {
    host.innerHTML = '<p class="vk-help">No se pudieron cargar las noticias.</p>';
  }
}

const AUDIT_ACTION_LABELS = {
  'event.sync': 'Quedada sincronizada',
  'event.correct': 'Quedada corregida',
  'event.status_change': 'Estado de la quedada',
  'event.delete_simulated': 'Quedada simulada eliminada',
  'event.notify_results': 'Emails enviados',
  'course.status_change': 'Estado del recorrido',
  'news.create': 'Noticia publicada',
  'news.delete': 'Noticia borrada',
  'news.generate_report': 'Informe generado',
  'users.delete_simulated': 'Usuarios simulados borrados',
  'admin.backup_export': 'Backup exportado',
  'admin.audit_pruned': 'Auditoría depurada',
  'admin.simulate_runners': 'Corredores simulados creados',
};

async function loadAuditLogs() {
  const host = $('audit-logs');
  const token = getFieldToken();
  const isAdmin = Boolean(token && getFieldScope() === 'admin');
  if (!host) return;
  if (!isAdmin) {
    host.innerHTML = '<p class="vk-help">Inicia sesión como admin para ver la auditoría.</p>';
    return;
  }
  void loadAdminCourses().then(() => { void loadAdminNews(); void loadAdminSimEvents(); void loadPendingServerEvents(); });
  const requestId = ++auditRequest;
  host.innerHTML = '<p class="vk-help">Cargando…</p>';
  try {
    const res = await fetch('/api/5k-verde/admin/audit-logs?limit=20', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || data.error === 'UNAUTHORIZED') {
      setFieldToken('', '');
      if (requestId === auditRequest) host.innerHTML = '<p class="vk-help">Sesión caducada. Vuelve a iniciar sesión como admin.</p>';
      return;
    }
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (requestId !== auditRequest) return;
    const logs = Array.isArray(data.logs) ? data.logs : [];
    if (!logs.length) {
      host.innerHTML = '<p class="vk-help">Sin registros de auditoría.</p>';
      return;
    }
    const rows = logs.map((log) => {
      const url = typeof log.url === 'string' && /^\/5k-verde\/results\/\d{4}-\d{2}-\d{2}\/$/.test(log.url) ? log.url : '';
      const summary = esc(log.summary || log.targetId || '—');
      const summaryCell = url ? `<a href="${esc(url)}">${summary}</a>` : summary;
      const actionLabel = AUDIT_ACTION_LABELS[log.action] || log.action || '—';
      return `<tr${url ? ` class="vk-row-link" data-audit-url="${esc(url)}"` : ''}><td data-label="Fecha">${esc(fmtDateTime(log.createdAt))}</td><td data-label="Acción">${esc(actionLabel)}</td><td data-label="Resumen">${summaryCell}</td></tr>`;
    }).join('');
    host.innerHTML = `<div class="vk-table-wrap vk-table-wrap--stack"><table class="vk-table vk-table--stack"><thead><tr><th scope="col">Fecha</th><th scope="col">Acción</th><th scope="col">Resumen</th></tr></thead><tbody>${rows}</tbody></table></div>`;
    host.querySelectorAll('tr[data-audit-url]').forEach((row) => {
      row.addEventListener('click', (event) => {
        if (event.target.closest('a, button')) return;
        row.querySelector('a')?.click();
      });
    });
  } catch {
    if (requestId === auditRequest) host.innerHTML = '<p class="vk-help">No se pudo cargar la auditoría.</p>';
  }
}

const FIELD_MODE_KEY = 'fkv_field_mode';
function setFieldTab(tab, { persist = true } = {}) {
  const isAdmin = Boolean(getFieldToken() && getFieldScope() === 'admin');
  const active = tab === 'admin' && isAdmin ? 'admin' : 'field';
  const fieldPanel = $('field-panel');
  const adminPanel = $('admin-panel');
  if (fieldPanel) fieldPanel.hidden = active !== 'field';
  if (adminPanel) adminPanel.hidden = active !== 'admin';
  if (document.getElementById('field-tools')) {
    const pageTitle = document.querySelector('.vk-page-head h1');
    if (pageTitle) pageTitle.textContent = active === 'admin' ? 'Panel de administración' : 'Panel de campo';
    const pageEyebrow = document.querySelector('.vk-page-head .vk-eyebrow');
    if (pageEyebrow) pageEyebrow.textContent = active === 'admin' ? 'Administración' : 'Operaciones';
    document.title = active === 'admin' ? 'Administración · 5K La Vuelta Verde' : 'Modo campo · 5K La Vuelta Verde';
  }
  const tabField = $('tab-field');
  const tabAdmin = $('tab-admin');
  if (tabField) {
    tabField.setAttribute('aria-selected', String(active === 'field'));
    tabField.tabIndex = active === 'field' ? 0 : -1;
  }
  if (tabAdmin) {
    tabAdmin.hidden = !isAdmin;
    tabAdmin.setAttribute('aria-selected', String(active === 'admin'));
    tabAdmin.tabIndex = active === 'admin' ? 0 : -1;
  }
  if (persist) { try { localStorage.setItem(FIELD_MODE_KEY, active); } catch {} }
}

function resetPasswordToggle(input) {
  if (!input) return;
  const wrap = input.closest('.vk-password-wrap');
  const btn = wrap?.querySelector('.vk-password-toggle');
  input.type = 'password';
  if (btn) {
    btn.textContent = 'Mostrar';
    btn.setAttribute('aria-label', 'Mostrar contraseña');
    btn.setAttribute('aria-pressed', 'false');
  }
}

function updateFieldTools() {
  const authed = Boolean(getFieldToken());
  const isAdmin = authed && getFieldScope() === 'admin';
  const tools = $('field-tools');
  if (tools) tools.hidden = !authed;
  const authCard = $('field-auth-card');
  if (authCard) authCard.hidden = authed;
  const role = $('field-session-role');
  if (role) {
    role.textContent = !authed ? '' : isAdmin ? 'Sesión de campo: administrador' : 'Sesión de campo: voluntario';
  }
  const simBtn = $('simulate-event');
  if (simBtn) simBtn.hidden = !isAdmin;
  const adminTab = $('tab-admin');
  if (adminTab) {
    adminTab.hidden = !isAdmin;
  }
  applyPublishRoleUi();
  let savedMode = 'field';
  try { savedMode = localStorage.getItem(FIELD_MODE_KEY) || 'field'; } catch {}
  setFieldTab(savedMode);
  if (isAdmin) loadAuditLogs();
}

function renderSimulatedEventSummary() {
  const d = loadDraft();
  const blocked = isDraftCaptureBlocked(d);
  const nextPending = (d.finishers || []).find((f) => !String(f.runnerId || '').trim() && !f.noQr);
  const hint = $('manual-add-hint');
  if (hint) {
    if (blocked) hint.textContent = d.publishedAt ? 'Quedada publicada.' : 'Quedada enviada para revisión. Las llegadas están bloqueadas.';
    else if (nextPending) hint.textContent = `Siguiente llegada pendiente: #${nextPending.position} · ${fmtTime(Number(nextPending.timeSeconds) || 0)}.`;
    else if ((d.finishers || []).length) hint.textContent = 'No hay llegadas pendientes de asignar.';
    else hint.textContent = `No hay llegadas pendientes. Si asignas sin llegada, se usará el tiempo actual (${fmtTime(swCurrentSeconds())}).`;
  }
  const manualAdd = $('manual-add');
  if (manualAdd) manualAdd.hidden = blocked;
  const manualRunner = $('manual-runner');
  if (manualRunner) manualRunner.disabled = blocked;
  const openScanner = $('open-scanner');
  if (openScanner) openScanner.hidden = blocked;
  const syncDraftBtn = $('sync-draft');
  if (syncDraftBtn) syncDraftBtn.hidden = blocked;

  const host = $('simulate-event-summary');
  if (!host) return;
  const isSim = !!d?.simulated || String(d?.draftId || '').startsWith('draft_sim_');
  if (!isSim || !Array.isArray(d.finishers) || d.finishers.length === 0) {
    host.hidden = true;
    host.innerHTML = '';
    return;
  }
  const date = String(d.date || '').slice(0, 10);
  const total = d.finishers.length;
  const pending = d.finishers.filter((f) => !String(f.runnerId || '').trim() && !f.noQr).length;
  const unknown = d.finishers.filter((f) => !!f.noQr || (!!f.isUnknown && !String(f.runnerId || '').trim())).length;
  const published = !!d.lastSyncedAt;
  const resultsHref = `${courseResultsBase(d.courseSlug || currentCourseSlug())}/${encodeURIComponent(date)}/`;
  host.hidden = false;
  host.innerHTML = `
    <p><strong>Quedada simulada:</strong> #${esc(d.editionNumber || '—')} · ${esc(d.locationName || 'Recorrido')}</p>
    <p><strong>Fecha:</strong> ${esc(date || '—')} · <strong>Llegadas:</strong> ${total} · <strong>Pendientes:</strong> ${pending} · <strong>Sin QR/desconocidos:</strong> ${unknown}</p>
    <p><strong>Estado:</strong> ${published ? 'Publicado/subido' : 'Borrador local (no publicado)'}</p>
    <div class="vk-actions vk-actions--compact">
      <button id="sim-open-review" class="vk-btn" type="button">Abrir resumen/revisión</button>
      ${published ? `<a class="vk-btn" href="${esc(resultsHref)}" target="_blank" rel="noopener noreferrer">Ver resultados</a>` : ''}
    </div>
  `;
  host.querySelector('#sim-open-review')?.addEventListener('click', () => {
    setFieldTab('field');
    renderPublishSummary();
    setFieldSubTab('publish');
  });
}

function applySimulatedEvent() {
  const draft = loadDraft();
  const finishers = buildSimulatedFinishers();
  const slug = adminCourseSlug();
  const course = fieldCourses.find((c) => (c.slug || c.id) === slug) || fieldCourses.find((c) => c.id === $('draft-course')?.value);
  draft.draftId = `draft_sim_${Date.now()}`;
  draft.finishers = finishers;
  draft.simulated = true;
  draft.pendingSync = false;
  delete draft.lastSyncedAt;
  draft.eventConfirmed = true;
  if (course) {
    draft.courseSlug = course.slug || course.id;
    draft.courseId = course.id;
    draft.locationName = course.locationName || course.name || draft.locationName;
    draft.distanceKm = course.distanceKm || draft.distanceKm || 5;
  }
  draft.locationName = draft.locationName || '5K La Vuelta Verde';
  if (!String(draft.notes || '').includes('Evento simulado')) {
    draft.notes = [draft.notes, 'Quedada simulada (datos de prueba)'].filter(Boolean).join(' · ');
  }
  saveDraft(draft);
  renderDraft();
  const text = `Simulación creada: ${finishers.length} corredores ficticios (SIM01–SIM08) para ${draft.locationName || 'el recorrido seleccionado'}. Revisa edición/fecha y pulsa Subir / Volcar resultados.`;
  const msg = $('simulate-msg');
  if (msg) msg.textContent = text;
  setFieldTab('field');
  setFieldSubTab('arrivals');
  const draftMsg = $('draft-msg');
  if (draftMsg) draftMsg.textContent = text;
}

function readRunnersCache() {
  try {
    const data = JSON.parse(localStorage.getItem(RUNNERS_CACHE_KEY) || 'null');
    return data && Array.isArray(data.runners) ? data : { runners: [], updatedAt: null };
  } catch {
    return { runners: [], updatedAt: null };
  }
}

function populateRunnersDatalist() {
  const list = $('known-runners');
  if (!list) return;
  list.textContent = '';
  for (const runner of readRunnersCache().runners) {
    if (!runner?.runnerId) continue;
    const option = document.createElement('option');
    option.value = runner.runnerId;
    if (runner.displayName) option.label = runner.displayName;
    list.appendChild(option);
  }
}

function updateRunnersCacheStatus() {
  const el = $('runners-cache-status');
  if (!el) return;
  const cache = readRunnersCache();
  if (!cache.runners.length) {
    el.textContent = 'Sin caché de corredores. Conéctate y entra con PIN para cargarla.';
    return;
  }
  const when = cache.updatedAt ? new Date(cache.updatedAt).toLocaleString('es-ES') : '';
  el.textContent = `${cache.runners.length} corredores en caché${when ? ` (${when})` : ''}${navigator.onLine ? '' : ' · modo offline'}`;
}

async function refreshRunnersCache() {
  const token = getFieldToken();
  if (!token) return;
  try {
    const res = await fetch('/api/5k-verde/field/runners', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    const runners = Array.isArray(data.runners) ? data.runners : [];
    localStorage.setItem(RUNNERS_CACHE_KEY, JSON.stringify({ runners, updatedAt: new Date().toISOString() }));
    populateRunnersDatalist();
  } catch {
    // Keep the previous cache when offline or when the request fails.
  }
  updateRunnersCacheStatus();
}

function selectedCourseFor(d) {
  const match = fieldCourses.find((c) => c.id === d.courseId || c.slug === d.courseSlug)
    || fieldCourses.find((c) => c.name === d.locationName || c.locationName === d.locationName);
  if (match) return match;
  if (!d.courseId && !d.courseSlug && fieldCourses.length) return fieldCourses[0];
  return null;
}

const FIELD_SUBTAB_KEY = 'fkv_field_subtab';
function setFieldSubTab(tab, { persist = true } = {}) {
  const active = ['timer', 'arrivals', 'scanner', 'publish'].includes(tab) ? tab : 'timer';
  const map = { timer: 'timer-panel', arrivals: 'arrivals-panel', scanner: 'scanner-panel', publish: 'publish-panel' };
  for (const key of Object.keys(map)) {
    const panel = $(map[key]);
    const btn = $(`tab-${key}`);
    if (panel) panel.hidden = key !== active;
    if (btn) btn.setAttribute('aria-selected', String(key === active));
  }
  if (active === 'publish') renderPublishSummary();
  // Reflect current view in stepper.
  const stepByTab = { timer: 2, arrivals: 3, scanner: 3, publish: 4 };
  document.querySelectorAll('.vk-stepper .vk-step[data-step]').forEach((el) => {
    el.classList.remove('is-active');
    el.classList.toggle('is-current', Number(el.getAttribute('data-step')) === (stepByTab[active] || 2));
  });
  if (persist) { try { localStorage.setItem(FIELD_SUBTAB_KEY, active); } catch {} }
  updateFieldStepper();
}

function applyEventMode(d) {
  const confirmed = !!d.eventConfirmed;
  const formWrap = $('event-setup-form-wrap');
  if (formWrap) formWrap.hidden = confirmed;
  const summary = $('event-setup-summary');
  if (summary) summary.hidden = !confirmed;
  const published = !!d.publishedAt;
  const stepper = document.querySelector('.vk-stepper');
  if (stepper) stepper.hidden = published;
  const mode = $('field-mode');
  if (mode) mode.hidden = !confirmed || published;
  const setupCard = $('event-setup-card');
  if (setupCard) setupCard.classList.toggle('is-published-compact', published);
  const text = $('event-summary-text');
  if (text) {
    const distance = Number(d.distanceKm) > 0 ? ` (${Number(d.distanceKm)} km)` : '';
    const finishers = Array.isArray(d.finishers) ? d.finishers.length : 0;
    if (published) {
      text.innerHTML = `<span class="vk-event-main">${esc(d.locationName || '5K La Vuelta Verde')}${esc(distance)} · Edición #${esc(d.editionNumber || 1)} · ${esc(fmtDate(d.date))}</span><span class="vk-event-recap"><span class="vk-recap-pill is-ok">Publicado</span><span class="vk-recap-pill">${esc(finishers)} llegada(s)</span></span>`;
    } else {
      text.innerHTML = `<span class="vk-event-main">${esc(d.locationName || '5K La Vuelta Verde')}${esc(distance)} · Edición #${esc(d.editionNumber || 1)} · ${esc(fmtDate(d.date))} · ${esc(Number(d.volunteersCount) || 0)} voluntarios</span>${renderEventRecapHtml(d)}`;
    }
  }
  const locked = isDraftLockedForVolunteer(d);
  const submitted = isDraftSubmitted(d);
  const blockCapture = isDraftCaptureBlocked(d);
  const editBtn = $('event-edit');
  if (editBtn) editBtn.hidden = submitted; // no metadata edits once submitted/published
  const resultsLink = $('event-results-link');
  if (resultsLink) {
    const date = String(d.date || '').slice(0, 10);
    resultsLink.href = `${courseResultsBase(d.courseSlug || currentCourseSlug())}/${encodeURIComponent(date)}/`;
    // Only show when published/approved by admin (not just submitted for review).
    resultsLink.hidden = !d.publishedAt;
  }
  const newBtn = $('event-new');
  if (newBtn) newBtn.hidden = !submitted;
  // Destructive/field-capture controls: blocked while pending approval (for everyone).
  document.querySelectorAll('[data-clear-draft]').forEach((btn) => { btn.hidden = blockCapture; });
  const resetBtn = $('sw-reset');
  if (resetBtn) resetBtn.hidden = blockCapture;
  const startBtn = $('sw-start');
  if (startBtn) startBtn.hidden = blockCapture;
  const lapBtn = $('sw-lap');
  if (lapBtn) lapBtn.hidden = blockCapture;
  const goAssign = $('sw-go-assign');
  if (goAssign) goAssign.hidden = blockCapture;
  if (submitted && !isAdminField()) {
    const pub = $('publish-panel');
    if (pub && pub.hidden) setFieldSubTab('publish');
  }
}

function renderEventSetup(d) {
  const host = $('event-setup-fields');
  if (!host) return;
  const selectedCourse = selectedCourseFor(d);
  const courseOptions = fieldCourses.length
    ? `${selectedCourse ? '' : '<option value="">Selecciona recorrido</option>'}${fieldCourses.map((c) => `<option value="${esc(c.id)}"${c.id === selectedCourse?.id ? ' selected' : ''}>${esc(c.name)} · ${esc(c.distanceKm)} km</option>`).join('')}`
    : `<option value="">${esc(d.locationName || 'Recorrido actual')}</option>`;
  host.innerHTML = `
    <div class="vk-form vk-draft-form">
      <label>Recorrido<select id="draft-course">${courseOptions}</select></label>
      <p class="vk-help">Estado del recorrido: <span id="draft-course-status-badge" class="vk-badge">Normal</span></p>
      <div class="vk-draft-grid">
        <label class="vk-field">Edición #
          <input id="draft-edition" type="number" min="1" value="${esc(d.editionNumber || 1)}" aria-describedby="draft-edition-error">
          <span id="draft-edition-error" class="vk-field-error" role="status" aria-live="polite"></span>
        </label>
        <label>Fecha<input id="draft-date" type="date" value="${esc(String(d.date || '').slice(0,10))}"></label>
        <label>Voluntarios<input id="draft-vols" type="number" min="0" value="${esc(d.volunteersCount || 0)}"></label>
      </div>
      <label>Notas (opcional)<textarea id="draft-notes" rows="2" placeholder="Ej. Evento normal, clima suave…">${esc(d.notes || '')}</textarea></label>
      <div class="vk-actions">
        <button id="event-accept" class="vk-btn vk-btn-primary" type="button"><svg class="vk-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5l7 7-7 7"/></svg>Guardar y pasar a modo campo</button>
        <button class="vk-btn vk-btn--danger-outline" type="button" data-clear-draft ${isDraftCaptureBlocked(d) ? 'hidden' : ''}>${svgIcon('trash')}Borrar borrador</button>
      </div>
      <p id="event-setup-msg" class="vk-help" role="status"></p>
    </div>`;

  let editionWarnToken = 0;
  const setEditionError = (text) => {
    const err = $('draft-edition-error');
    const input = $('draft-edition');
    const accept = $('event-accept');
    const msg = $('event-setup-msg');
    if (err) err.textContent = text || '';
    if (input) {
      input.classList.toggle('is-invalid', !!text);
      input.setAttribute('aria-invalid', text ? 'true' : 'false');
    }
    if (accept) accept.disabled = !!text;
    if (msg && (text || msg.textContent.startsWith('La edición'))) msg.textContent = '';
  };
  const refreshEditionWarning = async ({ autoFix = false } = {}) => {
    const courseSlug = $('draft-course')?.value || d.courseSlug || currentCourseSlug();
    const input = $('draft-edition');
    let edition = Number(input?.value);
    const token = ++editionWarnToken;
    if (!Number.isInteger(edition) || edition < 1) { setEditionError('La edición debe ser un número mayor que 0.'); return { ok: false }; }
    const existing = await loadCourseEditionNumbers(courseSlug);
    if (token !== editionWarnToken) return { ok: false, stale: true };
    const nd0 = loadDraft();
    const fresh = !nd0.lastSyncedAt && !nd0.publishedAt && !nd0.submittedForReviewAt && !(Array.isArray(nd0.finishers) && nd0.finishers.length > 0);
    const nextAvailable = Math.max(0, ...existing) + 1;
    const shouldBump = autoFix && fresh && Number.isFinite(nextAvailable) && nextAvailable > 0 && (existing.includes(edition) || edition < nextAvailable);
    if (shouldBump) {
      edition = nextAvailable;
      if (input) input.value = String(nextAvailable);
      const nd = loadDraft();
      nd.editionNumber = nextAvailable;
      saveDraft(nd);
      setEditionError('');
      return { ok: true, autoFixed: true, edition: nextAvailable };
    }
    if (existing.includes(edition)) {
      setEditionError(`La edición #${edition} ya existe. Elige otra.`);
      return { ok: false };
    }
    setEditionError('');
    return { ok: true };
  };
  const syncEventFields = ({ autoFixEdition = false } = {}) => {
    const nd = loadDraft();
    const course = fieldCourses.find((c) => c.id === $('draft-course')?.value);
    if (course) {
      nd.courseSlug = course.slug || course.id;
      nd.courseId = course.id;
      nd.locationName = course.locationName;
      nd.distanceKm = course.distanceKm;
    }
    nd.editionNumber = Number($('draft-edition')?.value || nd.editionNumber);
    nd.date = $('draft-date')?.value || nd.date;
    nd.volunteersCount = Math.max(0, Number($('draft-vols')?.value || 0));
    nd.notes = $('draft-notes')?.value || '';
    saveDraft(nd);
    void refreshEditionWarning({ autoFix: autoFixEdition });
    void refreshDraftCourseStatus(nd.courseSlug || nd.courseId || currentCourseSlug());
  };
  $('draft-course')?.addEventListener('change', () => syncEventFields({ autoFixEdition: true }));
  ['draft-date', 'draft-vols', 'draft-notes'].forEach((id) => $(id)?.addEventListener('change', () => syncEventFields()));
  $('draft-edition')?.addEventListener('change', () => syncEventFields());
  $('draft-edition')?.addEventListener('input', () => { void refreshEditionWarning({ autoFix: false }); });
  $('event-accept')?.addEventListener('click', async () => {
    syncEventFields();
    await acceptEventSetup();
  });
  void refreshEditionWarning({ autoFix: true });
  void refreshDraftCourseStatus(selectedCourse?.slug || selectedCourse?.id || d.courseSlug || currentCourseSlug());
}

async function acceptEventSetup() {
  const nd = loadDraft();
  const course = fieldCourses.find((c) => c.id === $('draft-course')?.value);
  if (course) {
    nd.courseSlug = course.slug || course.id;
    nd.courseId = course.id;
    nd.locationName = course.locationName;
    nd.distanceKm = course.distanceKm;
  }
  if (!nd.courseId && !nd.courseSlug && !nd.locationName) {
    void showDialog({ title: 'Falta el recorrido', message: 'Selecciona un recorrido antes de entrar en modo campo.', confirmText: 'Aceptar', showCancel: false });
    return;
  }
  const edition = Number($('draft-edition')?.value || nd.editionNumber);
  if (!Number.isInteger(edition) || edition < 1) {
    void showDialog({ title: 'Edición inválida', message: 'El número de edición debe ser un entero mayor que 0.', confirmText: 'Aceptar', showCancel: false });
    return;
  }
  const date = String($('draft-date')?.value || nd.date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    void showDialog({ title: 'Fecha inválida', message: 'Selecciona una fecha válida para la quedada.', confirmText: 'Aceptar', showCancel: false });
    return;
  }
  const slug = nd.courseSlug || course?.slug || course?.id || currentCourseSlug();
  const existing = await loadCourseEditionNumbers(slug);
  if (existing.includes(edition)) {
    void showDialog({ title: 'Edición ya existente', message: `La edición #${edition} ya existe para este recorrido. Elige otra edición para no sobrescribirla.`, confirmText: 'Aceptar', showCancel: false });
    return;
  }
  const courseEvents = await loadCourseEvents(slug);
  const sameDay = courseEvents.find((ev) => String(ev.date || '').slice(0,10) === date && Number(ev.editionNumber) !== edition);
  if (sameDay) {
    void showDialog({ title: 'Ya hay una quedada ese día', message: `Ya existe la edición #${sameDay.editionNumber} para este recorrido en ${fmtDate(sameDay.date)}. Solo puede haber una quedada por recorrido y día.`, confirmText: 'Aceptar', showCancel: false });
    return;
  }
  nd.editionNumber = edition;
  nd.date = date;
  nd.volunteersCount = Math.max(0, Number($('draft-vols')?.value || 0));
  nd.notes = $('draft-notes')?.value || '';
  nd.eventConfirmed = true;
  saveDraft(nd);
  renderDraft();
  setFieldSubTab('timer');
}

function renderArrivalTable(d) {
  const host = $('finishers-draft');
  if (!host) return;
  const locked = isDraftCaptureBlocked(d);
  const pending = d.finishers.filter((f) => !String(f.runnerId || '').trim() && !f.noQr).length;
  let previousTime = 0;
  const rows = d.finishers.map((f, index) => {
    const split = arrivalSplitSeconds(f.timeSeconds, previousTime);
    previousTime = Number(f.timeSeconds) || 0;
    const runner = String(f.runnerId || '').trim();
    const isNoQr = !runner && !!f.noQr;
    const unknownBtn = (!runner && !isNoQr) ? `<button class="vk-btn vk-btn--sm" type="button" data-mark-unknown="${index}">Sin QR</button>` : '';
    const runnerCell = isNoQr
      ? `<span class="vk-arrivals-noqr">Sin QR / desconocido ${locked ? '' : `<button class="vk-btn vk-btn--sm" type="button" data-unmark-unknown="${index}">Deshacer</button>`}</span>`
      : (locked
        ? (runner
          ? `<a href="/5k-verde/parkrunner/${encodeURIComponent(runner)}/" target="_blank" rel="noopener noreferrer">${esc(runner)}</a>`
          : `<span>${esc('Pendiente')}</span>`)
        : `<input class="vk-cell-input" type="text" list="known-runners" value="${esc(runner)}" placeholder="ID o nombre" data-edit-field="runnerId" aria-label="Participante llegada ${index + 1}">`);
    const timeCell = locked
      ? esc(fmtTime(Number(f.timeSeconds) || 0))
      : `<input class="vk-cell-input vk-cell-input--time" type="text" inputmode="numeric" value="${esc(fmtTime(Number(f.timeSeconds) || 0))}" data-edit-field="timeSeconds" aria-label="Tiempo llegada ${index + 1}">`;
    const actions = locked ? '—' : `<div class="vk-table-actions">${unknownBtn}<button class="vk-btn vk-btn--sm vk-btn--danger-outline" type="button" data-remove-pos="${f.position}">Quitar</button></div>`;
    return `<tr data-row-index="${index}"><td>${esc(f.position)}</td><td>${timeCell}</td><td>${esc(fmtTime(split))}</td><td>${runnerCell}</td><td>${actions}</td></tr>`;
  }).join('');
  const pendingMsg = pending
    ? `<span class="vk-arrivals-pending"><strong>${pending}</strong> pendiente${pending === 1 ? '' : 's'} de asignar</span> <span class="vk-arrivals-pending-hint">Escanea el QR o escribe ID/nombre. Si no tiene QR, marca “Sin QR”.</span>`
    : `<span class="vk-arrivals-pending is-done">Todas las llegadas están asignadas o marcadas como sin QR.</span>`;
  host.innerHTML = `<p class="vk-help vk-arrivals-summary" id="pending-summary">${pendingMsg}</p><div class="vk-table-wrap"><table class="vk-table vk-arrivals-table"><thead><tr><th>Pos</th><th>Tiempo</th><th>Parcial</th><th>ID / nombre</th><th></th></tr></thead><tbody>${rows || '<tr><td colspan="5">Sin llegadas.</td></tr>'}</tbody></table></div>`;

  host.querySelectorAll('[data-edit-field]').forEach((input) => input.addEventListener('change', () => {
    const tr = input.closest('tr');
    const index = Number(tr?.dataset.rowIndex);
    const field = input.getAttribute('data-edit-field');
    const nd = loadDraft();
    const f = nd.finishers[index];
    if (!f) return;
    if (field === 'timeSeconds') {
      const seconds = parseTimeInput(input.value);
      if (seconds === null) {
        void showDialog({ title: 'Tiempo inválido', message: 'Escribe el tiempo como mm:ss (por ejemplo 18:30) o en segundos.', confirmText: 'Aceptar', showCancel: false });
        renderDraft();
        return;
      }
      f.timeSeconds = seconds;
    } else if (field === 'runnerId') {
      const runnerId = input.value.trim();
      f.runnerId = runnerId;
      f.isUnknown = !runnerId;
    } else if (field === 'tokenCode') {
      f.tokenCode = input.value.trim();
    }
    saveDraft(nd);
    renderDraft();
  }));

  host.querySelectorAll('[data-mark-unknown]').forEach((btn) => btn.addEventListener('click', () => {
    const index = Number(btn.getAttribute('data-mark-unknown'));
    const nd = loadDraft();
    const f = nd.finishers[index];
    if (!f) return;
    f.runnerId = '';
    f.isUnknown = true;
    f.noQr = true;
    saveDraft(nd);
    renderDraft();
  }));

  host.querySelectorAll('[data-unmark-unknown]').forEach((btn) => btn.addEventListener('click', () => {
    const index = Number(btn.getAttribute('data-unmark-unknown'));
    const nd = loadDraft();
    const f = nd.finishers[index];
    if (!f) return;
    f.noQr = false;
    f.isUnknown = true;
    f.runnerId = '';
    saveDraft(nd);
    renderDraft();
  }));

  host.querySelectorAll('[data-remove-pos]').forEach((btn) => btn.addEventListener('click', () => {
    const pos = Number(btn.getAttribute('data-remove-pos'));
    const nd = loadDraft();
    nd.finishers = nd.finishers.filter((f) => f.position !== pos).map((f, i) => ({ ...f, position: i + 1 }));
    saveDraft(nd);
    renderDraft();
  }));
}

let lastPublishPackage = null;

function publishDraftSignature(d = loadDraft()) {
  const finishers = Array.isArray(d.finishers) ? d.finishers : [];
  return JSON.stringify({
    draftId: d.draftId,
    editionNumber: d.editionNumber,
    courseSlug: d.courseSlug || d.courseId || '',
    date: String(d.date || '').slice(0, 10),
    locationName: d.locationName || '',
    distanceKm: d.distanceKm || 0,
    volunteersCount: d.volunteersCount || 0,
    notes: d.notes || '',
    finishers: finishers.map((f) => ({ position: f.position, runnerId: f.runnerId || '', tokenCode: f.tokenCode || '', isUnknown: !!f.isUnknown, noQr: !!f.noQr, timeSeconds: f.timeSeconds || 0 })),
  });
}

function applyPublishRoleUi() {
  const intro = $('publish-intro');
  if (intro) intro.textContent = 'Revisa el resumen y envíalo al admin para revisión.';
}

function invalidatePublishReview() {
  lastPublishPackage = null;
  for (const id of ['publish-review-box', 'admin-publish-review-box']) {
    const box = $(id);
    if (box) { box.hidden = true; box.innerHTML = ''; }
  }
  const download = $('publish-download');
  if (download) download.disabled = true;
  const upload = $('publish-upload');
  if (upload) upload.disabled = true;
  const go = $('admin-go-publish'); if (go) go.hidden = true;
  const msg = $('publish-msg');
  if (msg && !/(subidos correctamente|enviados para revisión)/.test(msg.textContent || '')) msg.textContent = 'Prepara la revisión antes de enviar.';
  const adminMsg = $('admin-publish-msg');
  if (adminMsg && !/(publicados correctamente|subidos correctamente|publicando)/.test(adminMsg.textContent || '')) adminMsg.textContent = 'Valida los datos antes de publicar.';
}

function buildPublishPackage() {
  const d = loadDraft();
  const finishers = Array.isArray(d.finishers) ? d.finishers : [];
  const warnings = [];
  const date = String(d.date || '').slice(0, 10);
  const editionNumber = Number(d.editionNumber);
  const courseSlug = d.courseSlug || d.courseId || currentCourseSlug();
  if (!courseSlug) warnings.push('Falta recorrido.');
  if (!Number.isInteger(editionNumber) || editionNumber < 1) warnings.push('Edición inválida.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) warnings.push('Fecha inválida.');
  if (!finishers.length) warnings.push('No hay llegadas.');
  const pending = finishers.filter((f) => !String(f.runnerId || '').trim() && !f.noQr).length;
  const unknown = finishers.filter((f) => !!f.noQr || (!!f.isUnknown && !String(f.runnerId || '').trim())).length;
  if (pending > 0) warnings.push(`${pending} llegada(s) pendiente(s) de asignar.`);
  const seenRunner = new Set();
  const seenPos = new Set();
  let prevTime = -1;
  for (const f of finishers) {
    const pos = Number(f.position);
    if (seenPos.has(pos)) warnings.push(`Posición duplicada: ${pos}.`);
    seenPos.add(pos);
    const rid = String(f.runnerId || '').trim().toLowerCase();
    if (rid) {
      if (seenRunner.has(rid)) warnings.push(`Runner duplicado: ${f.runnerId}.`);
      seenRunner.add(rid);
    }
    const t = Number(f.timeSeconds);
    if (Number.isFinite(t) && t < prevTime) warnings.push(`Tiempo no monotónico en posición ${pos}.`);
    if (Number.isFinite(t)) prevTime = t;
  }
  const payload = {
    draftId: d.draftId,
    editionNumber,
    courseSlug,
    simulated: !!d.simulated,
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date + 'T08:00:00Z').toISOString() : null,
    timezone: 'Europe/Madrid',
    locationName: d.locationName || '5K La Vuelta Verde',
    distanceKm: Number(d.distanceKm || 5),
    volunteersCount: Number(d.volunteersCount || 0),
    notes: d.notes || '',
    finishers: finishers.map((f) => ({
      position: Number(f.position),
      runnerId: String(f.runnerId || '').trim() || undefined,
      tokenCode: String(f.tokenCode || '').trim() || undefined,
      isUnknown: !!f.isUnknown || !String(f.runnerId || '').trim(),
      timeSeconds: Number(f.timeSeconds) || 0,
    })),
  };
  return {
    generatedAt: new Date().toISOString(),
    draftSignature: publishDraftSignature(d),
    courseSlug,
    editionNumber,
    date,
    totals: { finishers: finishers.length, assigned: finishers.length - pending, pending, unknown },
    warnings,
    payload,
  };
}

function renderPublishReview(pkg) {
  const boxes = [$('publish-review-box'), $('admin-publish-review-box')].filter(Boolean);
  if (!boxes.length) return;
  if (!pkg || !pkg.warnings.length) {
    for (const box of boxes) { box.hidden = true; box.innerHTML = ''; }
    return;
  }
  const html = `
    <p style="margin:0 0 .5rem;"><strong>${pkg.warnings.length} aviso(s)</strong></p>
    <ul class="vk-warning-list">${pkg.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
  `;
  for (const box of boxes) { box.hidden = false; box.innerHTML = html; }
}

function downloadPublishPackage() {
  if (!lastPublishPackage) return;
  const blob = new Blob([JSON.stringify(lastPublishPackage, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `5k-verde-publicacion-${lastPublishPackage.courseSlug || 'quedada'}-ed${lastPublishPackage.editionNumber || 'x'}-${lastPublishPackage.date || 'sin-fecha'}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(a.href);
}

function renderAdminPendingApproval() {
  const el = $('admin-pending-approval');
  const d = loadDraft();
  const pending = isDraftSubmitted(d) && !d.publishedAt;
  if (el) {
    if (!pending) { el.hidden = true; el.textContent = ''; }
    else {
      const date = String(d.date || '').slice(0, 10);
      el.hidden = false;
      el.innerHTML = `<span class="vk-warning-count">Pendiente de aprobación</span> Evento #${esc(d.editionNumber || '—')} · ${esc(d.locationName || 'Recorrido')} · ${esc(date || 'sin fecha')} enviado para revisión. <button type="button" class="vk-btn vk-btn--sm" data-open-pending-review>Revisar</button>`;
    }
  }
  const tab = $('tab-admin');
  if (tab) {
    let badge = tab.querySelector('.vk-tab-badge');
    if (pending) {
      if (!badge) { badge = document.createElement('span'); badge.className = 'vk-tab-badge'; tab.appendChild(badge); }
      badge.textContent = '1';
      badge.hidden = false;
      tab.classList.add('has-pending');
    } else {
      if (badge) badge.hidden = true;
      tab.classList.remove('has-pending');
    }
  }
}

function renderAdminPublishResults() {
  const host = $('admin-publish-results');
  if (!host) return;
  const d = loadDraft();
  const finishers = Array.isArray(d.finishers) ? d.finishers : [];
  const canEdit = !d.publishedAt && (!isDraftLockedForVolunteer(d) || isAdminField());
  const rows = finishers.map((f, index) => {
    const runner = String(f.runnerId || '').trim();
    const runnerCell = canEdit
      ? `<input class="vk-cell-input" type="text" list="known-runners" value="${esc(runner)}" placeholder="ID o nombre" data-admin-edit-field="runnerId" data-admin-index="${index}" aria-label="Participante llegada ${index + 1}">`
      : (runner
        ? `<a href="/5k-verde/parkrunner/${encodeURIComponent(runner)}/" target="_blank" rel="noopener noreferrer">${esc(runner)}</a>`
        : esc((f.noQr || f.isUnknown) ? 'Sin QR / desconocido' : 'Pendiente'));
    const timeCell = canEdit
      ? `<input class="vk-cell-input vk-cell-input--time" type="text" inputmode="numeric" value="${esc(fmtTime(Number(f.timeSeconds) || 0))}" data-admin-edit-field="timeSeconds" data-admin-index="${index}" aria-label="Tiempo llegada ${index + 1}">`
      : esc(fmtTime(Number(f.timeSeconds) || 0));
    const actionCell = canEdit ? `<td><button class="vk-btn" type="button" data-admin-remove-pos="${esc(f.position)}">Quitar</button></td>` : '';
    return `<tr><td>${esc(f.position)}</td><td>${timeCell}</td><td>${runnerCell}</td>${actionCell}</tr>`;
  }).join('');
  host.innerHTML = `
    <div class="vk-actions vk-actions--between">
      <p><strong>Resultados incluidos (${finishers.length})</strong></p>
      ${canEdit ? '<button id="admin-add-arrival" class="vk-btn" type="button">Añadir llegada</button>' : ''}
    </div>
    <div class="vk-table-wrap"><table class="vk-table"><thead><tr><th>Pos</th><th>Tiempo</th><th>ID / nombre</th>${canEdit ? '<th></th>' : ''}</tr></thead><tbody>${rows || `<tr><td colspan="${canEdit ? 4 : 3}">No hay llegadas en el borrador.</td></tr>`}</tbody></table></div>`;

  if (!canEdit) return;
  host.querySelector('#admin-add-arrival')?.addEventListener('click', () => {
    const nd = loadDraft();
    const nextPos = (nd.finishers?.length || 0) + 1;
    const prev = nd.finishers?.[nd.finishers.length - 1]?.timeSeconds || 0;
    nd.finishers = Array.isArray(nd.finishers) ? nd.finishers : [];
    nd.finishers.push({ position: nextPos, runnerId: '', tokenCode: '', timeSeconds: prev, isUnknown: true });
    saveDraft(nd);
    renderDraft();
  });
  host.querySelectorAll('[data-admin-edit-field]').forEach((input) => input.addEventListener('change', () => {
    const nd = loadDraft();
    const index = Number(input.getAttribute('data-admin-index'));
    const field = input.getAttribute('data-admin-edit-field');
    const f = nd.finishers?.[index];
    if (!f) return;
    if (field === 'timeSeconds') {
      const seconds = parseTimeInput(input.value);
      if (seconds === null) {
        void showDialog({ title: 'Tiempo inválido', message: 'Usa mm:ss (ej. 18:30) o segundos.', confirmText: 'Aceptar', showCancel: false });
        renderDraft();
        return;
      }
      f.timeSeconds = seconds;
    } else if (field === 'runnerId') {
      const runnerId = input.value.trim();
      f.runnerId = runnerId;
      f.isUnknown = !runnerId;
      if (runnerId) f.noQr = false;
    } else if (field === 'tokenCode') {
      f.tokenCode = input.value.trim();
    }
    saveDraft(nd);
    renderDraft();
  }));
  host.querySelectorAll('[data-admin-remove-pos]').forEach((btn) => btn.addEventListener('click', () => {
    const pos = Number(btn.getAttribute('data-admin-remove-pos'));
    const nd = loadDraft();
    nd.finishers = (nd.finishers || []).filter((f) => Number(f.position) !== pos).map((f, i) => ({ ...f, position: i + 1 }));
    saveDraft(nd);
    renderDraft();
  }));
}

function renderAdminPublishSummary() {
  const host = $('admin-publish-summary');
  if (!host) return;
  const d = loadDraft();
  const total = Array.isArray(d.finishers) ? d.finishers.length : 0;
  const pending = (d.finishers || []).filter((f) => !String(f.runnerId || '').trim() && !f.noQr).length;
  const unknown = (d.finishers || []).filter((f) => !!f.noQr || (!!f.isUnknown && !String(f.runnerId || '').trim())).length;
  const assigned = total - pending;
  const date = String(d.date || '').slice(0, 10);
  const course = d.locationName || '5K La Vuelta Verde';
  const reviewed = !!lastPublishPackage && lastPublishPackage.draftSignature === publishDraftSignature(d);
  const status = d.publishedAt ? 'Publicado' : (d.lastSyncedAt ? 'Pendiente de aprobación admin' : (d.pendingSync ? 'Pendiente de envío' : 'Borrador local'));
  const statusClass = d.publishedAt ? 'is-ok' : (d.lastSyncedAt || d.pendingSync ? 'is-warn' : '');
  host.innerHTML = `
    <div class="vk-publish-summary-top">
      <div>
        <p class="vk-kicker">Quedada</p>
        <h3 class="vk-publish-title">${esc(course)} · Edición #${esc(d.editionNumber || '—')}</h3>
        <p class="vk-help">${esc(date || 'Sin fecha')} · ${esc(Number(d.volunteersCount) || 0)} voluntarios</p>
      </div>
      <span class="vk-recap-pill ${statusClass}">${esc(status)}</span>
    </div>
    <div class="vk-publish-stats">
      <div class="vk-publish-stat"><span>Llegadas</span><strong>${total}</strong></div>
      <div class="vk-publish-stat"><span>Asignadas</span><strong>${assigned}</strong></div>
      <div class="vk-publish-stat"><span>Sin asignar</span><strong>${pending}</strong></div>
      <div class="vk-publish-stat"><span>Sin QR / desc.</span><strong>${unknown}</strong></div>
    </div>
    <p class="vk-help vk-publish-meta"><strong>Validación:</strong> ${d.publishedAt ? 'publicada' : (reviewed ? 'lista' : 'pendiente')}${d.lastSyncedAt ? ` · <strong>${d.publishedAt ? 'Publicado' : 'Enviado'}:</strong> ${esc(fmtDateTime(d.publishedAt || d.lastSyncedAt))}` : ''}</p>
  `;
  const view = $('publish-view-results');
  if (view) {
    const href = `${courseResultsBase(d.courseSlug || currentCourseSlug())}/${encodeURIComponent(date)}/`;
    view.href = href;
    view.hidden = !d.publishedAt;
  }
  // Published mode / step 4 lock
  const postActions = $('publish-admin-actions');
  if (postActions) {
    const lockedPost = !d.publishedAt;
    postActions.classList.toggle('is-locked', lockedPost);
    postActions.querySelectorAll('button, select, input, textarea').forEach((el) => {
      el.disabled = lockedPost;
    });
    postActions.querySelectorAll('[data-publish-lock-note]').forEach((n) => n.remove());
  }
  const uploadBtn = $('publish-upload');
  if (uploadBtn) {
    if (d.publishedAt) { uploadBtn.disabled = true; uploadBtn.textContent = 'Publicado'; }
    else if (isDraftSubmitted(d) && !d.publishedAt && isAdminField()) { uploadBtn.disabled = false; uploadBtn.textContent = 'Aprobar y publicar'; }
    else { uploadBtn.textContent = 'Publicar'; }
  }
  const reviewBtn = $('admin-publish-review');
  if (reviewBtn) reviewBtn.disabled = !!d.publishedAt;
  const reviewBlock = reviewBtn?.closest('.vk-publish-block');
  if (reviewBlock) reviewBlock.hidden = !!d.publishedAt;
  const step3 = $('publish-step-3');
  if (step3) {
    const h = step3.querySelector('h3'); if (h) h.textContent = d.publishedAt ? 'Publicado' : '3. Publicar';
    const help = step3.querySelector('.vk-help'); if (help) help.textContent = d.publishedAt ? 'Esta edición ya está publicada en la web.' : 'Publica la edición validada en la web.';
  }
  const goPublish = $('admin-go-publish');
  if (goPublish && d.publishedAt) goPublish.hidden = true;
  renderAdminPublishResults();
}

function renderPublishSummary() {
  const host = $('publish-summary');
  if (!host) return;
  applyPublishRoleUi();
  const d = loadDraft();
  const total = Array.isArray(d.finishers) ? d.finishers.length : 0;
  const pending = (d.finishers || []).filter((f) => !String(f.runnerId || '').trim() && !f.noQr).length;
  const unknown = (d.finishers || []).filter((f) => !!f.noQr || (!!f.isUnknown && !String(f.runnerId || '').trim())).length;
  const assigned = total - pending;
  const date = String(d.date || '').slice(0, 10);
  const course = d.locationName || '5K La Vuelta Verde';
  const reviewed = !!lastPublishPackage && lastPublishPackage.draftSignature === publishDraftSignature(d);
  if (!reviewed && lastPublishPackage) invalidatePublishReview();
  const submitted = isDraftSubmitted(d);
  const statusPill = d.publishedAt
    ? '<span class="vk-recap-pill is-ok">Publicado</span>'
    : (submitted
      ? '<span class="vk-recap-pill is-warn">Pendiente de aprobación admin</span>'
      : '<span class="vk-recap-pill">Borrador</span>');
  const note = d.publishedAt
    ? 'Los resultados ya están en la web.'
    : (submitted
      ? 'Enviado. Falta la aprobación del admin.'
      : (pending > 0 ? 'Hay llegadas pendientes. Puedes enviarlas como desconocidas, pero mejor revisarlas.' : 'Listo para revisar y enviar.'));
  host.innerHTML = `
    <div class="vk-publish-summary-top">
      <div>
        <p class="vk-kicker">Resumen</p>
        <h3 class="vk-publish-title">${esc(course)} · Edición #${esc(d.editionNumber || '—')}</h3>
        <p class="vk-help">${esc(date || 'Sin fecha')} · ${esc(d.volunteersCount || 0)} voluntarios</p>
      </div>
      ${statusPill}
    </div>
    <div class="vk-publish-stats">
      <div class="vk-publish-stat"><span>Llegadas</span><strong>${total}</strong></div>
      <div class="vk-publish-stat"><span>Asignadas</span><strong>${assigned}</strong></div>
      <div class="vk-publish-stat"><span>Sin asignar</span><strong>${pending}</strong></div>
      <div class="vk-publish-stat"><span>Sin QR / desc.</span><strong>${unknown}</strong></div>
    </div>
    <p class="vk-help vk-publish-note">${esc(note)}</p>
  `;
  const view = $('publish-view-results');
  if (view) {
    const href = `${courseResultsBase(d.courseSlug || currentCourseSlug())}/${encodeURIComponent(date)}/`;
    view.href = href;
    view.hidden = !d.publishedAt;
  }
  const upload = $('publish-upload');
  if (upload) { upload.hidden = !!d.publishedAt; upload.disabled = !reviewed || !!d.publishedAt; upload.textContent = d.publishedAt ? 'Publicado' : 'Enviar para aprobación'; }
  const download = $('publish-download');
  if (download) download.disabled = !reviewed;
  const reviewBtn = $('publish-review');
  if (reviewBtn) reviewBtn.hidden = submitted;
  const adminReviewBtn = $('admin-publish-review');
  if (adminReviewBtn) adminReviewBtn.disabled = !!d.publishedAt;
  const submitReviewBtn = $('publish-submit-review');
  if (submitReviewBtn) submitReviewBtn.hidden = isDraftCaptureBlocked(d) || !!d.publishedAt;
  const adminPublishEdition = $('admin-publish-edition');
  if (adminPublishEdition && !adminPublishEdition.value && d.editionNumber) {
    const val = String(Number(d.editionNumber) || '');
    const existing = Array.from(adminPublishEdition.options || []).find((o) => o.value === val);
    if (!existing && val) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = `#${val}${date ? ` · ${fmtDate(d.date)}` : ''}`;
      opt.dataset.date = date || '';
      adminPublishEdition.appendChild(opt);
    }
    if (val) adminPublishEdition.value = val;
  }
  const publishMsg = $('publish-msg');
  if (publishMsg && d.publishedAt) {
    publishMsg.innerHTML = `<span class="vk-recap-pill is-ok">${svgIcon('checkCircle')} Publicado</span> <span>Los resultados ya están en la web.</span>`;
    publishMsg.className = 'vk-publish-status is-ok';
  } else if (publishMsg && submitted && !reviewed) {
    publishMsg.innerHTML = `<span class="vk-recap-pill is-warn">Enviado</span> <span>Pendiente de aprobación del admin.</span>`;
    publishMsg.className = 'vk-publish-status is-warn';
  } else if (publishMsg && !publishMsg.dataset.sticky) {
    publishMsg.textContent = '';
    publishMsg.className = 'vk-publish-status';
    publishMsg.hidden = true;
  }
  const adminPublishMsg = $('admin-publish-msg');
  if (adminPublishMsg) {
    if (d.publishedAt) {
      adminPublishMsg.textContent = '';
      adminPublishMsg.className = 'vk-publish-status';
      adminPublishMsg.hidden = true;
    } else if (submitted) {
      adminPublishMsg.hidden = true;
      adminPublishMsg.className = 'vk-publish-status';
      adminPublishMsg.textContent = '';
    } else {
      adminPublishMsg.textContent = '';
      adminPublishMsg.className = 'vk-publish-status';
      adminPublishMsg.hidden = true;
    }
  }
  const publishIntro = document.querySelector('#admin-tab-publish .vk-publish-head .vk-help');
  if (publishIntro) publishIntro.textContent = d.publishedAt
    ? 'Esta quedada ya está publicada. Puedes revisar los resultados o hacer acciones posteriores.'
    : (submitted
      ? 'Borrador enviado. Revisa los datos y aprueba cuando esté listo.'
      : 'Revisa el borrador, valida los datos y envíalo para aprobación.');
  renderAdminPublishSummary();
}

function updateFieldStepper(draft) {
  const d = draft || loadDraft();
  const confirmed = !!d.eventConfirmed;
  const hasFinishers = Array.isArray(d.finishers) && d.finishers.length > 0;
  const synced = !!d.lastSyncedAt && !d.pendingSync;
  const pending = Array.isArray(d.finishers) ? d.finishers.filter((f) => !String(f.runnerId || '').trim() && !f.noQr).length : 0;
  const submitted = isDraftSubmitted(d);
  const lockedForUser = isDraftLockedForVolunteer(d);
  const arrivalsDone = !!d.arrivalsCompleted || submitted;
  const activeSub = !confirmed ? 1 : (!hasFinishers ? 2 : ((pending > 0 && !arrivalsDone) ? 3 : 4));
  const stepHints = { 1: 'Recorrido y edición', 2: 'Marca llegadas', 3: 'QR o ID', 4: 'Revisar y subir' };
  document.querySelectorAll('[data-step]').forEach((el) => {
    const n = Number(el.dataset.step);
    const locked = (n > 1 && !confirmed) || (n === 4 && !hasFinishers) || (lockedForUser && (n === 2 || n === 3));
    const done = !locked && (
      n < activeSub ||
      (n === 2 && hasFinishers) ||
      (n === 3 && arrivalsDone) ||
      (n === 4 && submitted)
    );
    el.classList.remove('is-active'); // legacy class; current step uses is-current
    el.classList.toggle('is-done', done);
    el.classList.toggle('is-locked', locked);
    if (locked) el.classList.remove('is-current');
    if ('disabled' in el) el.disabled = locked;
    el.setAttribute('aria-disabled', locked ? 'true' : 'false');
    if (locked) el.title = 'Completa el paso anterior primero';
    else el.removeAttribute('title');
    const small = el.querySelector('small');
    if (small) small.textContent = locked ? 'Bloqueado' : (stepHints[n] || small.textContent);
  });
  // Keep a current marker if none is set.
  if (!document.querySelector('.vk-stepper .vk-step.is-current:not(.is-locked)')) {
    const current = document.querySelector(`.vk-stepper .vk-step[data-step="${activeSub}"]`);
    if (current && !current.classList.contains('is-locked')) current.classList.add('is-current');
  }
}

function renderDraft() {
  const d = loadDraft();
  // Recover in-progress drafts: if data already exists, don't lock the user at step 1.
  if (!d.eventConfirmed && (d.lastSyncedAt || d.pendingSync || (Array.isArray(d.finishers) && d.finishers.length > 0))) {
    d.eventConfirmed = true;
    saveDraft(d);
  }
  applyEventMode(d);
  renderEventSetup(d);
  renderArrivalTable(d);
  renderPublishSummary();
  renderSimulatedEventSummary();
  renderAdminPendingApproval();
  updateFieldStepper(d);
  // Restore selected panel so the visible content matches the stepper.
  const _submittedVolunteer = isDraftSubmitted(d) && !isAdminField();
  if (_submittedVolunteer) {
    setFieldSubTab('publish', { persist: false });
  } else if (d.eventConfirmed) {
    let saved = 'timer';
    try { saved = localStorage.getItem(FIELD_SUBTAB_KEY) || 'timer'; } catch {}
    const hasFinishers = Array.isArray(d.finishers) && d.finishers.length > 0;
    if (saved === 'publish' && !hasFinishers) saved = 'arrivals';
    if ((saved === 'arrivals' || saved === 'scanner' || saved === 'publish') && !d.eventConfirmed) saved = 'timer';
    setFieldSubTab(saved, { persist: false });
  } else {
    setFieldSubTab('timer', { persist: false });
  }
}

let swStart = 0;
let swElapsed = 0;
let swTimer = null;
const SW_KEY = '5k_verde_stopwatch_v1';

function playBeep(kind = 'tap') {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = playBeep.ctx || (playBeep.ctx = new Ctx());
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.connect(g); g.connect(ctx.destination);
    const now = ctx.currentTime;
    const presets = {
      start: { f: 880, dur: 0.12, type: 'sine', gain: 0.07 },
      pause: { f: 440, dur: 0.12, type: 'sine', gain: 0.06 },
      arrival: { f: 1200, dur: 0.09, type: 'square', gain: 0.04 },
      assign: { f: 740, dur: 0.08, type: 'sine', gain: 0.06 },
      reset: { f: 220, dur: 0.16, type: 'triangle', gain: 0.05 },
      done: { f: 660, dur: 0.14, type: 'sine', gain: 0.06 },
    };
    const p = presets[kind] || presets.start;
    o.type = p.type;
    o.frequency.setValueAtTime(p.f, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(p.gain, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + p.dur);
    o.start(now);
    o.stop(now + p.dur + 0.02);
  } catch {}
}
function swFormat(ms) { const total = Math.floor(ms/1000); const m = Math.floor(total/60); const s = total%60; return `${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`; }
function eventRecapData(d = loadDraft(), ms = (swElapsed + (swStart ? Date.now() - swStart : 0))) {
  const total = Array.isArray(d.finishers) ? d.finishers.length : 0;
  const pending = (d.finishers || []).filter((f) => !String(f.runnerId || '').trim() && !f.noQr).length;
  const seconds = Math.max(0, Math.round(ms / 1000));
  const swLabel = ms > 0 ? `Cronómetro ${swStart ? 'en marcha' : 'en pausa'} · ${fmtTime(seconds)}` : 'Cronómetro sin iniciar';
  const arrivalsLabel = total ? `${total} llegada(s)${pending ? ` · ${pending} pendiente(s)` : ' · todas asignadas'}` : 'Sin llegadas';
  const statusLabel = d.publishedAt ? 'Publicado' : (d.lastSyncedAt ? 'Pendiente de aprobación admin' : (d.pendingSync ? 'Pendiente de envío' : 'Borrador local'));
  return { swLabel, arrivalsLabel, statusLabel, pending, total, ms };
}
function renderEventRecapHtml(d = loadDraft(), ms = (swElapsed + (swStart ? Date.now() - swStart : 0))) {
  const r = eventRecapData(d, ms);
  const pendingClass = r.pending > 0 ? ' is-warn' : (r.total > 0 ? ' is-ok' : '');
  const statusClass = d.publishedAt ? ' is-ok' : ((d.lastSyncedAt || d.pendingSync) ? ' is-warn' : '');
  return `<span class="vk-event-recap"><span class="vk-recap-pill">${svgIcon('timer')} ${esc(r.swLabel)}</span><span class="vk-recap-pill${pendingClass}">${svgIcon('flag')} ${esc(r.arrivalsLabel)}</span><span class="vk-recap-pill${statusClass}">${svgIcon('box')} ${esc(r.statusLabel)}</span></span>`;
}
function swTick() {
  const ms = swElapsed + (swStart ? Date.now() - swStart : 0);
  const el = $('stopwatch'); if (el) el.textContent = swFormat(ms);
  const recap = document.querySelector('#event-summary-text .vk-event-recap');
  if (recap) {
    const d = loadDraft();
    recap.outerHTML = renderEventRecapHtml(d, ms);
  }
}
function swCurrentSeconds() { return Math.max(0, Math.round((swElapsed + (swStart ? Date.now() - swStart : 0)) / 1000)); }
function saveStopwatchState() {
  try {
    localStorage.setItem(SW_KEY, JSON.stringify({
      running: !!swStart,
      elapsedMs: swElapsed,
      startedAt: swStart || null,
      savedAt: Date.now(),
    }));
  } catch {}
}
function loadStopwatchState() {
  try {
    const raw = localStorage.getItem(SW_KEY);
    if (!raw) { swTick(); return; }
    const s = JSON.parse(raw);
    if (!s || typeof s !== 'object') { swTick(); return; }
    const elapsedMs = Math.max(0, Number(s.elapsedMs) || 0);
    if (s.running && Number(s.startedAt) > 0) {
      swElapsed = elapsedMs;
      swStart = Number(s.startedAt);
      if (swTimer) clearInterval(swTimer);
      swTimer = setInterval(swTick, 250);
      const btn = $('sw-start'); if (btn) btn.textContent = 'Pausar';
    } else {
      swElapsed = elapsedMs;
      swStart = 0;
      const btn = $('sw-start'); if (btn) btn.textContent = elapsedMs > 0 ? 'Continuar' : 'Iniciar';
    }
    swTick();
  } catch { swTick(); }
}
function resetStopwatch() {
  if (swTimer) { clearInterval(swTimer); swTimer = null; }
  swStart = 0;
  swElapsed = 0;
  const btn = $('sw-start'); if (btn) btn.textContent = 'Iniciar';
  swTick();
  saveStopwatchState();
  playBeep('reset');
  const splitEl = $('sw-split'); if (splitEl) splitEl.textContent = 'Cronómetro reiniciado. Sin llegadas nuevas.';
}

function showFieldStatus(text) {
  const splitEl = $('sw-split'); if (splitEl) splitEl.textContent = text;
  const draftMsg = $('draft-msg'); if (draftMsg) draftMsg.textContent = text;
}

function scrollToArrivalRow(position) {
  const row = document.querySelector(`[data-remove-pos="${CSS.escape(String(position))}"]`)?.closest('tr');
  if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function addFinisher(runnerId, tokenCode) {
  if (isDraftCaptureBlocked()) { toast('Borrador pendiente de aprobación: no se pueden modificar llegadas.'); return; }
  const d = loadDraft();
  const nextPos = d.finishers.length + 1;
  const previous = d.finishers[d.finishers.length - 1]?.timeSeconds || 0;
  const timeSeconds = swCurrentSeconds() || previous;
  const split = arrivalSplitSeconds(timeSeconds, previous);
  d.finishers.push({ position: nextPos, runnerId: runnerId || '', tokenCode: tokenCode || '', timeSeconds, isUnknown: !runnerId });
  saveDraft(d);
  renderDraft();
  const label = runnerId ? ` · ${runnerId}` : ' · Pendiente de asignar';
  showFieldStatus(`Llegada #${nextPos} · Total ${fmtTime(timeSeconds)} · Parcial ${fmtTime(split)}${label}.`);
  playBeep('arrival');
  scrollToArrivalRow(nextPos);
  return { position: nextPos };
}

function assignArrival(runnerId, tokenCode) {
  if (isDraftCaptureBlocked()) { toast('Borrador pendiente de aprobación: no se pueden modificar llegadas.'); return; }
  const d = loadDraft();
  const result = linkArrivalToRunner(d.finishers, runnerId, tokenCode);
  if (!result.assigned) return null;
  d.finishers = result.finishers;
  saveDraft(d);
  renderDraft();
  const { position, timeSeconds, splitSeconds } = result.assigned;
  showFieldStatus(`Llegada #${position} asignada a ${runnerId} · Total ${fmtTime(timeSeconds)} · Parcial ${fmtTime(splitSeconds)}.`);
  playBeep('assign');
  scrollToArrivalRow(position);
  return result.assigned;
}

let qrScanStarted = false;
async function startQrScan() {
  if (qrScanStarted) return;
  qrScanStarted = true;
  const host = $('qr-reader');
  if (!host || !('BarcodeDetector' in window)) {
    if (host) host.innerHTML = '<p class="vk-help">Escáner QR no soportado en este navegador. Usa entrada manual.</p>';
    return;
  }
  try {
    const detector = new BarcodeDetector({ formats: ['qr_code'] });
    const video = document.createElement('video');
    video.setAttribute('playsinline', 'true');
    video.style.width = '100%';
    video.style.maxWidth = '420px';
    host.innerHTML = '';
    host.appendChild(video);
    const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    video.srcObject = stream;
    await video.play();
    const seen = new Set();
    const tick = async () => {
      if (!video.srcObject) return;
      try {
        const codes = await detector.detect(video);
        for (const code of codes) {
          const raw = String(code.rawValue || '').trim();
          if (!raw || seen.has(raw)) continue;
          seen.add(raw);
          const m = raw.match(/^5KVERDE:(.+)$/i);
          const runnerId = m ? m[1].trim() : raw;
          const linked = assignArrival(runnerId, raw);
          if (!linked) {
            showFieldStatus(`No hay llegada pendiente para ${runnerId}. Pulsa “Llegada” en el cronómetro primero.`);
          }
        }
      } catch {}
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  } catch {
    host.innerHTML = '<p class="vk-help">No se pudo iniciar la cámara. Usa entrada manual.</p>';
  }
}

function exportWhatsApp() {
  const d = loadDraft();
  const lines = [`5K La Vuelta Verde #${d.editionNumber} (${d.date})`, `Finishers: ${d.finishers.length}`, ''];
  for (const f of d.finishers) lines.push(`${f.position}. ${fmtTime(f.timeSeconds)} ${f.runnerId || 'Unknown'}`);
  const text = lines.join('\n');
  const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(url, '_blank', 'noopener');
}

async function syncDraft({ silent = false, _retried = false } = {}) {
  const d = loadDraft();
  const token = getFieldToken();
  const msg = $('draft-msg');
  if (!token) { if (!silent && msg) msg.textContent = 'Primero autentica con PIN.'; return { ok: false, reason: 'auth' }; }
  if (!navigator.onLine) { if (!silent && msg) msg.textContent = 'Sin conexión. Se reintentará al volver online.'; d.pendingSync = true; saveDraft(d); try { const reg = await navigator.serviceWorker?.ready; await reg?.sync?.register('5k-verde-sync'); } catch {} return { ok: false, reason: 'offline' }; }
  const csrf = await getCsrf();
  try {
    const res = await fetch('/api/5k-verde/field/events/sync', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'Authorization': `Bearer ${token}` },
      body: JSON.stringify({
        draftId: d.draftId,
        editionNumber: Number(d.editionNumber),
        courseSlug: d.courseSlug || d.courseId || currentCourseSlug(),
        simulated: !!d.simulated,
        date: new Date(String(d.date) + 'T08:00:00Z').toISOString(),
        timezone: 'Europe/Madrid',
        locationName: d.locationName || '5K La Vuelta Verde',
        distanceKm: Number(d.distanceKm || 5),
        volunteersCount: Number(d.volunteersCount || 0),
        notes: d.notes || '',
        finishers: d.finishers.map((f) => ({ position: f.position, runnerId: f.runnerId || undefined, tokenCode: f.tokenCode || undefined, isUnknown: !!f.isUnknown || !f.runnerId, timeSeconds: Number(f.timeSeconds) })),
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      // Same draftId was already synced with different content (edited after submit).
      // Regenerate draftId and retry once so admin edits can be published.
      if (data.error === 'DRAFT_CONFLICT' && !_retried) {
        d.draftId = `draft_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        d.pendingSync = true;
        saveDraft(d);
        return await syncDraft({ silent, _retried: true });
      }
      if (res.status === 401 || data.error === 'UNAUTHORIZED') {
        setFieldToken('', '');
        return { ok: false, reason: 'auth', message: 'Sesión caducada. Vuelve a iniciar sesión con PIN.' };
      }
      if (data.error === 'SAME_DAY_CONFLICT') {
        const ed = data.editionNumber ? ` (edición #${data.editionNumber})` : '';
        return { ok: false, reason: 'same_day', message: `Ya existe una quedada para este recorrido en esa fecha${ed}. Elige otra fecha.` };
      }
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    d.pendingSync = false;
    d.lastSyncedAt = new Date().toISOString();
    d.submittedForReviewAt = d.submittedForReviewAt || d.lastSyncedAt;
    d.pendingReview = !!data.pendingReview;
    if (data.pendingReview) {
      delete d.publishedAt;
    } else if (isAdminField()) {
      d.publishedAt = d.publishedAt || d.lastSyncedAt;
      d.pendingReview = false;
    }
    delete fieldCourseEvents[String(d.courseSlug || d.courseId || '').trim().toLowerCase()];
    saveDraft(d);
    renderSimulatedEventSummary();
    renderPublishSummary();
    updateFieldStepper(d);
    if (msg) msg.textContent = data.idempotent
      ? 'Borrador ya sincronizado (idempotente).'
      : data.corrected
        ? 'Evento existente actualizado correctamente.'
        : data.pendingReview
          ? 'Enviado para revisión del admin.'
          : 'Resultados sincronizados correctamente.';
    if (getFieldScope() === 'admin') loadAuditLogs();
    return { ok: true, pendingReview: !!data.pendingReview, data };
  } catch (err) {
    d.pendingSync = true;
    saveDraft(d);
    const text = `No se pudo sincronizar: ${err?.message || 'error'}. Guardado local; se reintentará al volver online.`;
    if (msg) msg.textContent = text;
    if (!silent) void showDialog({ title: 'Error al sincronizar', message: text, confirmText: 'Aceptar', showCancel: false });
    return { ok: false, reason: 'error' };
  }
}

function bindField() {
  // Never keep credentials in URL.
  try {
    const u = new URL(location.href);
    if (u.searchParams.has('pin') || u.searchParams.has('operatorRunnerId')) {
      u.searchParams.delete('pin');
      u.searchParams.delete('operatorRunnerId');
      history.replaceState(null, '', u.pathname + (u.search || '') + (u.hash || ''));
    }
  } catch {}
  const authForm = $('field-auth-form');
  if (authForm) {
    const msg = document.createElement('p'); msg.className = 'vk-help'; msg.id = 'field-auth-msg'; msg.setAttribute('role', 'status'); authForm.appendChild(msg);
    authForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(authForm);
      const csrf = await getCsrf();
      try {
        const res = await fetch('/api/5k-verde/volunteer-auth/verify', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
          body: JSON.stringify({ pin: String(fd.get('pin') || ''), operatorRunnerId: String(fd.get('operatorRunnerId') || '') }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'AUTH_FAILED');
        setFieldToken(data.token, data.scope);
        authForm.reset();
        resetPasswordToggle(authForm.querySelector('input[name="pin"]'));
        updateFieldTools();
        msg.textContent = `Acceso concedido (${data.scope}).`;
        startQrScan();
        await refreshRunnersCache();
      } catch (err) {
        const code = String(err?.message || '');
        const text = code === 'FIELD_AUTH_NOT_CONFIGURED'
          ? 'Acceso de campo no configurado: faltan FIVEK_VERDE_VOLUNTEER_PIN o FIVEK_VERDE_ADMIN_PIN en el servidor.'
          : code === 'FIELD_AUTH_CONFIG_ERROR'
            ? 'Acceso de campo no configurado: falta FIVEK_VERDE_FIELD_TOKEN_SECRET o FIVEK_VERDE_JWT_SECRET en el servidor.'
            : 'PIN inválido o error de acceso.';
        msg.textContent = text;
        void showDialog({ title: 'No se pudo entrar', message: text, confirmText: 'Aceptar', showCancel: false });
      }
    });
  }
  $('field-logout')?.addEventListener('click', () => {
    setFieldToken('');
    resetStopwatch();
    authForm?.reset();
    resetPasswordToggle(authForm?.querySelector('input[name="pin"]'));
    updateFieldTools();
    const msg = $('field-auth-msg');
    if (msg) msg.textContent = 'Sesión de campo cerrada.';
  });
  $('tab-field')?.addEventListener('click', () => setFieldTab('field'));
  $('tab-admin')?.addEventListener('click', () => {
    setFieldTab('admin');
    loadAuditLogs();
    void loadPendingServerEvents();
  });
  $('tab-timer')?.addEventListener('click', () => setFieldSubTab('timer'));
  $('tab-arrivals')?.addEventListener('click', () => setFieldSubTab('arrivals'));
  $('tab-scanner')?.addEventListener('click', () => setFieldSubTab('scanner'));
  $('tab-publish')?.addEventListener('click', () => setFieldSubTab('publish'));
  $('open-scanner')?.addEventListener('click', () => setFieldSubTab('scanner'));
  $('scanner-back-arrivals')?.addEventListener('click', () => setFieldSubTab('arrivals'));
  document.querySelectorAll('.vk-stepper .vk-step[data-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const step = Number(btn.getAttribute('data-step'));
      if (step === 1) {
        const nd = loadDraft();
        if (isDraftSubmitted(nd)) { toast('Evento enviado: los datos están bloqueados mientras espera aprobación.'); return; }
        nd.eventConfirmed = false;
        saveDraft(nd);
        renderDraft();
        return;
      }
      if (step === 2) setFieldSubTab('timer');
      if (step === 3) setFieldSubTab('arrivals');
      if (step === 4) { renderPublishSummary(); setFieldSubTab('publish'); }
    });
  });
  $('event-edit')?.addEventListener('click', () => {
    const nd = loadDraft();
    if (isDraftSubmitted(nd)) { toast('Evento enviado: los datos están bloqueados mientras espera aprobación.'); return; }
    nd.eventConfirmed = false;
    saveDraft(nd);
    renderDraft();
  });
  $('event-new')?.addEventListener('click', async () => {
    const d = loadDraft();
    const published = !!d.publishedAt;
    const ok = await showDialog({
      title: 'Crear nueva quedada',
      message: published
        ? 'Se cerrará esta quedada en pantalla y se preparará una nueva. Los resultados publicados no se borran del servidor.'
        : 'Se cerrará este borrador en pantalla y se creará uno nuevo limpio. Los resultados ya enviados no se borran del servidor.',
      confirmText: 'Crear nueva quedada',
      cancelText: 'Cancelar',
    });
    if (!ok) return;
    localStorage.removeItem(DRAFT_KEY);
    localStorage.removeItem(SW_KEY);
    resetStopwatch();
    renderDraft();
    setFieldSubTab('timer');
  });
  $('manual-add')?.addEventListener('click', () => {
    if (isDraftCaptureBlocked()) { toast('Borrador pendiente de aprobación: no se pueden modificar llegadas.'); return; }
    const runnerId = $('manual-runner')?.value?.trim() || '';
    const linked = runnerId ? assignArrival(runnerId, null) : null;
    if (!linked) addFinisher(runnerId, null);
    const input = $('manual-runner');
    if (input) input.value = '';
  });
  $('export-wa')?.addEventListener('click', () => { exportWhatsApp(); const d=loadDraft(); markPostAction(d.courseSlug||adminCourseSlug(), Number($('admin-publish-edition')?.value||d.editionNumber||0), 'whatsapp'); refreshPostActionState(); });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('#publish-generate-report,#publish-send-emails');
    if (!btn) return;
    const d = loadDraft(); const course=d.courseSlug||adminCourseSlug(); const edition=Number($('admin-publish-edition')?.value||d.editionNumber||0);
    const action = btn.id === 'publish-generate-report' ? 'report' : 'emails';
    setTimeout(() => { markPostAction(course,edition,action); refreshPostActionState(); }, 1500);
  });
  $('admin-publish-edition')?.addEventListener('change', refreshPostActionState);
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-clear-draft]');
    if (!btn) return;
    if (isDraftCaptureBlocked()) { toast('Este borrador está pendiente de aprobación. No se puede borrar.'); return; }
    const d = loadDraft();
    const count = Array.isArray(d.finishers) ? d.finishers.length : 0;
    const ok = await showDialog({
      title: 'Borrar borrador',
      message: `Se borrará de este dispositivo el borrador actual: datos de la quedada, ${count} llegada(s), cronómetro y paquete de revisión. No borra resultados ya publicados en el servidor. Esta acción no se puede deshacer.`,
      confirmText: 'Borrar borrador',
      cancelText: 'Cancelar',
      danger: true,
    });
    if (!ok) return;
    localStorage.removeItem(DRAFT_KEY);
    localStorage.removeItem(SW_KEY);
    resetStopwatch();
    renderDraft();
    setFieldSubTab('timer');
  });
  if ($('stopwatch')) {
    $('sw-start')?.addEventListener('click', () => {
      if (isDraftCaptureBlocked()) { toast('Borrador pendiente de aprobación: cronómetro bloqueado.'); return; }
      if (swStart) {
        swElapsed += Date.now() - swStart;
        swStart = 0;
        $('sw-start').textContent = 'Continuar';
        if (swTimer) { clearInterval(swTimer); swTimer = null; }
        playBeep('pause');
      } else {
        swStart = Date.now();
        $('sw-start').textContent = 'Pausar';
        if (swTimer) clearInterval(swTimer);
        swTimer = setInterval(swTick, 250);
        playBeep('start');
      }
      swTick();
      saveStopwatchState();
    });
    $('sw-lap')?.addEventListener('click', () => { if (isDraftCaptureBlocked()) { toast('Borrador pendiente de aprobación: no se pueden registrar llegadas.'); return; } addFinisher('', null); });
    $('sw-reset')?.addEventListener('click', async () => {
      if (isDraftCaptureBlocked()) { toast('Borrador pendiente de aprobación: no se puede reiniciar.'); return; }
      const d = loadDraft();
      const count = Array.isArray(d.finishers) ? d.finishers.length : 0;
      const ok = await showDialog({
        title: 'Reiniciar cronómetro y llegadas',
        message: `Se reiniciará el cronómetro a 00:00 y se borrarán ${count} llegada(s) registrada(s) de este borrador local. Esta acción no se puede deshacer.`,
        confirmText: 'Reiniciar y borrar llegadas',
        cancelText: 'Cancelar',
        danger: true,
      });
      if (!ok) return;
      const nd = loadDraft();
      nd.finishers = [];
      nd.pendingSync = false;
      delete nd.lastSyncedAt;
      saveDraft(nd);
      resetStopwatch();
      renderDraft();
      showFieldStatus('Cronómetro y llegadas reiniciados.');
    });
    $('sw-go-assign')?.addEventListener('click', () => setFieldSubTab('arrivals'));
    loadStopwatchState();
  }
  $('sync-draft')?.addEventListener('click', () => {
    if (isDraftCaptureBlocked()) { toast('Borrador pendiente de aprobación.'); return; }
    const d = loadDraft();
    d.arrivalsCompleted = true;
    saveDraft(d);
    renderPublishSummary();
    renderDraft();
    setFieldSubTab('publish');
  });
  $('admin-go-publish')?.addEventListener('click', () => {
    $('publish-step-3')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('publish-upload')?.focus?.({ preventScroll: true });
  });
  $('admin-publish-review')?.addEventListener('click', () => {
    const msg = $('admin-publish-msg');
    const pkg = buildPublishPackage();
    lastPublishPackage = pkg;
    renderPublishSummary();
    renderAdminPublishSummary();
    const blocking = pkg.warnings.filter((w) => w === 'Falta recorrido.' || w === 'Edición inválida.' || w === 'Fecha inválida.' || w === 'No hay llegadas.');
    if (blocking.length) {
      lastPublishPackage = null;
      renderPublishReview(null);
      renderPublishSummary();
      renderAdminPublishSummary();
      const upload = $('publish-upload'); if (upload) upload.disabled = true;
      if (msg) { msg.hidden = false; msg.className = 'vk-publish-status is-warn'; msg.innerHTML = `<span class="vk-recap-pill is-warn">${svgIcon('xCircle')} No se puede enviar</span> ${esc(blocking.join(' '))}`; }
      return;
    }
    renderPublishReview(pkg);
    const upload = $('publish-upload'); if (upload) upload.disabled = !!loadDraft().publishedAt;
    if (msg) { msg.hidden = false; msg.className = pkg.warnings.length ? 'vk-publish-status is-warn' : 'vk-publish-status is-ok'; msg.innerHTML = pkg.warnings.length
      ? `<span class="vk-recap-pill is-warn">${svgIcon('alert')} ${pkg.warnings.length} aviso(s)</span> Revisa antes de aprobar.`
      : `<span class="vk-recap-pill is-ok">${svgIcon('checkCircle')} Validado</span> Listo para aprobar.`; }
  });
  $('publish-review')?.addEventListener('click', async () => {
    const msg = $('publish-msg');
    const btn = $('publish-review');
    const pkg = buildPublishPackage();
    lastPublishPackage = pkg;
    renderPublishReview(pkg);
    renderPublishSummary();
    const blocking = pkg.warnings.filter((w) => w === 'Falta recorrido.' || w === 'Edición inválida.' || w === 'Fecha inválida.' || w === 'No hay llegadas.');
    if (blocking.length) {
      lastPublishPackage = null;
      renderPublishReview(null);
      renderPublishSummary();
      if (msg) msg.textContent = `No se puede enviar: ${blocking.join(' ')}`;
      return;
    }
    const warningCount = pkg.warnings.length;
    const ok = await showDialog({
      title: 'Enviar para revisión',
      message: warningCount
        ? `Vas a enviar la edición #${pkg.editionNumber} para revisión del admin con ${warningCount} aviso(s):`
        : `Vas a enviar la edición #${pkg.editionNumber} (${pkg.date}) para revisión del admin. ¿Continuar?`,
      details: warningCount ? pkg.warnings : [],
      confirmText: 'Enviar',
      cancelText: 'Cancelar',
    });
    if (!ok) {
      if (msg) msg.textContent = pkg.warnings.length
        ? `Revisión lista con ${pkg.warnings.length} aviso(s). Puedes descargar el JSON o enviar para revisión.`
        : 'Revisión lista. Puedes descargar el JSON o enviar para revisión.';
      return;
    }
    if (btn) btn.disabled = true;
    if (msg) { msg.className = 'vk-publish-status'; msg.hidden = false; msg.textContent = 'Enviando para revisión…'; }
    const result = await syncDraft({ silent: false });
    renderPublishSummary();
    if (msg) msg.textContent = result?.ok ? 'Enviado para revisión del admin.' : (result?.reason === 'offline' ? 'Sin conexión: se reintentará al volver online.' : 'No se pudo enviar. Revisa el estado.');
    if (btn) btn.disabled = false;
  });
  $('publish-download')?.addEventListener('click', () => {
    if (!lastPublishPackage) {
      const msg = $('publish-msg');
      if (msg) msg.textContent = 'Primero prepara la revisión.';
      return;
    }
    downloadPublishPackage();
  });
  $('publish-upload')?.addEventListener('click', async () => {
    const msg = $('admin-publish-msg');
    const btn = $('publish-upload');
    const d = loadDraft();
    const admin = isAdminField();
    const pendingApproval = isDraftSubmitted(d) && !d.publishedAt;

    if (admin && pendingApproval) {
      const ok = await showDialog({
        title: 'Aprobar y publicar',
        message: `¿Aprobar y publicar la edición #${d.editionNumber || '—'}? Pasará a ser visible en resultados públicos.`,
        confirmText: 'Aprobar y publicar',
        cancelText: 'Cancelar',
      });
      if (!ok) return;
      if (btn) btn.disabled = true;
      if (msg) { msg.className = 'vk-publish-status'; msg.hidden = false; msg.textContent = 'Aprobando y publicando…'; }
      try {
        const csrf = await getCsrf();
        const res = await fetch('/api/5k-verde/admin/events/approve', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'Authorization': `Bearer ${getFieldToken()}` },
          body: JSON.stringify({ editionNumber: Number(d.editionNumber), courseSlug: d.courseSlug || adminCourseSlug() || '' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'APPROVE_FAILED');
        const nd = loadDraft();
        nd.publishedAt = new Date().toISOString();
        nd.pendingReview = false;
        nd.pendingSync = false;
        saveDraft(nd);
        renderDraft();
        void loadPendingServerEvents();
        void renderAdminPublishedList();
        if (msg) { msg.hidden = false; msg.className = 'vk-publish-status is-ok'; msg.innerHTML = `<span class="vk-recap-pill is-ok">${svgIcon('checkCircle')} Aprobado y publicado</span> Los resultados ya están en la web.`; }
        toast('Quedada aprobada y publicada.');
        playBeep('done');
      } catch (err) {
        if (msg) { msg.hidden = false; msg.className = 'vk-publish-status is-warn'; msg.textContent = `No se pudo aprobar: ${err?.message || 'error'}`; }
        toast('No se pudo aprobar la quedada.');
      }
      if (btn) btn.disabled = false;
      return;
    }

    if (!lastPublishPackage || lastPublishPackage.draftSignature !== publishDraftSignature(d)) {
      if (msg) msg.textContent = 'Valida los datos antes de enviar.';
      renderPublishSummary();
      return;
    }
    const warningCount = lastPublishPackage.warnings.length;
    const ok = await showDialog({
      title: admin ? 'Publicar quedada' : 'Enviar para aprobación',
      message: warningCount
        ? `Vas a ${admin ? 'publicar' : 'enviar para aprobación'} la edición #${lastPublishPackage.editionNumber} con ${warningCount} aviso(s). ${admin ? '' : 'No se publicará hasta que un admin la apruebe.'}`
        : `Vas a ${admin ? 'publicar' : 'enviar para aprobación'} la edición #${lastPublishPackage.editionNumber} (${lastPublishPackage.date}). ${admin ? '' : 'No se publicará hasta que un admin la apruebe.'}`,
      confirmText: admin ? 'Publicar' : 'Enviar para aprobación',
      cancelText: 'Cancelar',
    });
    if (!ok) return;
    if (btn) btn.disabled = true;
    if (msg) { msg.className = 'vk-publish-status'; msg.hidden = false; msg.textContent = 'Enviando para aprobación…'; }
    const result = await syncDraft({ silent: false });
    let publishedNow = false;
    if (result?.ok) {
      let nd = loadDraft();
      // Admin publishing from admin panel: approve immediately after sync.
      if (admin) {
        try {
          const csrf = await getCsrf();
          const res = await fetch('/api/5k-verde/admin/events/approve', {
            method: 'POST', credentials: 'same-origin',
            headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'Authorization': `Bearer ${getFieldToken()}` },
            body: JSON.stringify({ editionNumber: Number(nd.editionNumber), courseSlug: nd.courseSlug || adminCourseSlug() || '' }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || 'APPROVE_FAILED');
          nd = loadDraft();
          nd.publishedAt = new Date().toISOString();
          nd.pendingReview = false;
          nd.pendingSync = false;
          saveDraft(nd);
          publishedNow = true;
        } catch (err) {
          if (msg) { msg.hidden = false; msg.className = 'vk-publish-status is-warn'; msg.textContent = `Enviado, pero no se pudo publicar: ${err?.message || 'error'}`; }
          toast('No se pudo publicar la quedada.');
          renderPublishSummary(); renderDraft(); if (btn) btn.disabled = false; return;
        }
      } else {
        nd.pendingReview = true;
        delete nd.publishedAt;
        nd.lastSyncedAt = nd.lastSyncedAt || new Date().toISOString();
        nd.pendingSync = false;
        saveDraft(nd);
      }
    }
    renderPublishSummary();
    renderDraft();
    void loadPendingServerEvents();
    void renderAdminPublishedList();
    if (result?.ok) {
      if (publishedNow) {
        if (msg) { msg.hidden = false; msg.className = 'vk-publish-status is-ok'; msg.innerHTML = `<span class="vk-recap-pill is-ok">${svgIcon('checkCircle')} Publicado</span> Los resultados ya están en la web.`; }
        toast('Resultados publicados correctamente.');
        playBeep('done');
      } else {
        if (msg) { msg.hidden = false; msg.className = 'vk-publish-status is-warn'; msg.innerHTML = '<span class="vk-recap-pill is-warn">Enviado para revisión</span> El admin debe aprobarlo antes de publicarlo.'; }
        toast('Quedada enviada para revisión del admin.');
        playBeep('done');
      }
    } else {
      if (msg) { msg.className = 'vk-publish-status is-warn'; msg.hidden = false; msg.textContent = result?.reason === 'offline' ? 'Sin conexión: se reintentará al volver online.' : 'No se pudo publicar. Revisa el estado.'; }
      toast('No se pudo publicar.');
    }
    if (btn) btn.disabled = false;
  });
  postActionKey = (course, edition, action) => `fkv_action_${String(course||'').toLowerCase()}_${Number(edition)||0}_${action}`;
  markPostAction = (course, edition, action) => { try { localStorage.setItem(postActionKey(course,edition,action), new Date().toISOString()); } catch {} };
  getPostAction = (course, edition, action) => { try { return localStorage.getItem(postActionKey(course,edition,action)); } catch { return null; } };
  function refreshPostActionState() {
    const d = loadDraft();
    const course = d.courseSlug || adminCourseSlug() || '';
    const edition = Number($('admin-publish-edition')?.value || d.editionNumber || 0);
    [['export-wa','whatsapp','WhatsApp exportado'],['publish-generate-report','report','Informe generado'],['publish-send-emails','emails','Emails enviados']].forEach(([id, action, label]) => {
      const btn = $(id); if (!btn) return;
      const at = getPostAction(course, edition, action);
      btn.title = at ? `${label} (${fmtDateTime(at)})` : '';
      let badge = btn.querySelector('.vk-btn-done');
      if (at) { if (!badge) { badge = document.createElement('span'); badge.className='vk-btn-done'; badge.textContent=' ✓'; btn.appendChild(badge); } }
      else if (badge) badge.remove();
    });
  }

  function ensureAdminPublishedList() {
    let host = $('admin-published-list');
    if (host) {
      // Move legacy block out of hidden review-detail so list stays visible.
      const wrap = host.closest('#admin-published-block');
      const detail = $('admin-publish-detail');
      if (wrap && detail && detail.contains(wrap)) detail.parentNode.insertBefore(wrap, detail);
      const title = wrap?.querySelector('h3'); if (title) title.textContent = 'Quedadas y envíos';
      if (wrap && !wrap.querySelector('[data-status-note]')) {
        const note = document.createElement('p'); note.className = 'vk-help'; note.dataset.statusNote = '1'; note.style.margin = '.35rem 0 0';
        note.textContent = 'Pendientes de aprobación y quedadas publicadas. El informe/emails marcan lo realizado desde este dispositivo.';
        const head = wrap.querySelector('.vk-actions') || wrap.firstChild;
        head?.after(note);
      }
      // refresh button removed
      return host;
    }
    const anchor = $('admin-publish-detail') || $('admin-publish-summary');
    if (!anchor) return null;
    const wrap = document.createElement('div');
    wrap.className = 'vk-card vk-publish-block vk-card--inset';
    wrap.id = 'admin-published-block';
    wrap.style.marginTop = '.75rem';
    wrap.innerHTML = `<div class="vk-actions vk-actions--between" style="align-items:center;gap:.75rem;"><div><p class="vk-kicker" style="margin:0;">Recorrido</p><h3 style="margin:.15rem 0 0;">Quedadas y envíos</h3></div></div><p class="vk-help" data-status-note="1" style="margin:.35rem 0 0;">Pendientes de aprobación y quedadas publicadas. El informe/emails marcan lo realizado desde este dispositivo.</p><div id="admin-published-list" class="vk-publish-results" style="margin-top:.75rem;"><p class="vk-help">Cargando…</p></div>`;
    anchor.parentNode.insertBefore(wrap, anchor);
    return $('admin-published-list');
  }
  _adminPendingEventsCache = [];
  renderAdminPublishedList = async (pendingOverride) => {
    const host = ensureAdminPublishedList();
    if (!host) return;
    host.innerHTML = '<p class="vk-help">Cargando…</p>';
    try {
      const course = adminCourseSlug() || '';
      const pubData = await fetchJson(`/api/5k-verde/results?courseSlug=${encodeURIComponent(course)}`);
      const pendingEvents = Array.isArray(pendingOverride) ? pendingOverride : (Array.isArray(_adminPendingEventsCache) ? _adminPendingEventsCache : []);
      const events = Array.isArray(pubData.results) ? pubData.results : [];
      // Keep post-publish edition selector in sync with server-published events.
      const sel = $('admin-publish-edition');
      if (sel && sel.tagName === 'SELECT') {
        const current = sel.value;
        const d = loadDraft();
        const localEd = Number(d.editionNumber || 0);
        const localPublished = !!d.publishedAt && String(d.courseSlug || '') === String(course || '');
        sel.innerHTML = `<option value="">Selecciona una edición…</option>` + events.map((ev) => {
          const n = Number(ev.editionNumber);
          const date = fmtDate(ev.date);
          const isoDate = String(ev.date || '').slice(0, 10);
          return `<option value="${esc(n)}" data-date="${esc(isoDate)}">#${esc(n)} · ${esc(date)}</option>`;
        }).join('');
        if (localPublished && localEd && !Array.from(sel.options).some((o) => Number(o.value) === localEd)) {
          const opt = document.createElement('option');
          opt.value = String(localEd);
          opt.dataset.date = String(d.date || '').slice(0, 10);
          opt.textContent = `#${localEd} · ${fmtDate(d.date)} (borrador local)`;
          sel.appendChild(opt);
        }
        if (current && Array.from(sel.options).some((o) => o.value === current)) sel.value = current;
        else if (localPublished && localEd) sel.value = String(localEd);
      }

      const rows = [];
      pendingEvents.forEach((ev) => rows.push({ kind: 'pending', ev }));
      events.forEach((ev) => rows.push({ kind: 'published', ev }));
      if (!rows.length) { host.innerHTML = '<p class="vk-help">No hay quedadas todavía.</p>'; return; }

      const statusCell = (kind) => kind === 'pending'
        ? '<span class="vk-recap-pill is-warn">Pendiente</span>'
        : '<span class="vk-recap-pill is-ok">Publicada</span>';
      const markCell = (kind, ev, action, label) => {
        if (kind !== 'published') return '<span class="vk-help">—</span>';
        const at = getPostAction(ev.courseSlug || course, ev.editionNumber, action);
        return at ? `<span class="vk-recap-pill is-ok" title="${esc(fmtDateTime(at))}">✓</span>` : `<span class="vk-help">—</span>`;
      };

      host.innerHTML = `<div class="vk-table-wrap"><table class="vk-table"><thead><tr><th>Edición</th><th>Fecha</th><th>Estado</th><th>Informe</th><th>Emails</th><th></th></tr></thead><tbody>${rows.map(({ kind, ev }) => {
        const url = `/5k-verde/events/${encodeURIComponent(ev.editionNumber)}?courseSlug=${encodeURIComponent(ev.courseSlug || course || '')}`;
        const evCourse = ev.courseSlug || course || '';
        const reportDone = kind === 'published' && !!getPostAction(evCourse, ev.editionNumber, 'report');
        const actions = kind === 'pending'
          ? `<div class="vk-actions" style="gap:.4rem;"><button class="vk-btn vk-btn--sm vk-btn-primary" type="button" data-review-pending="${esc(ev.editionNumber)}" data-review-course="${esc(evCourse)}">Revisar</button></div>`
          : `<div class="vk-actions" style="gap:.4rem;flex-wrap:wrap;">
              <button class="vk-btn vk-btn--sm" type="button" data-generate-report="${esc(ev.editionNumber)}" data-course="${esc(evCourse)}">${reportDone ? 'Editar informe' : 'Crear informe'}</button>
              <button class="vk-btn vk-btn--sm" type="button" data-send-emails="${esc(ev.editionNumber)}" data-course="${esc(evCourse)}">Emails</button>
              <a class="vk-btn vk-btn--sm" href="${esc(url)}" target="_blank" rel="noopener noreferrer">Ver</a>
            </div>`;
        return `<tr><td>#${esc(ev.editionNumber)}</td><td>${esc(fmtDate(ev.date))}</td><td>${statusCell(kind)}</td><td>${markCell(kind, ev, 'report', 'Informe')}</td><td>${markCell(kind, ev, 'emails', 'Emails')}</td><td>${actions}</td></tr>`;
      }).join('')}</tbody></table></div>`;

      // Bind review buttons inside combined list.
      host.querySelectorAll('[data-review-pending]').forEach((btn) => btn.addEventListener('click', () => {
        const ed = Number(btn.getAttribute('data-review-pending'));
        const d = loadDraft();
        const same = Number(d.editionNumber) === ed && String(d.courseSlug || '') === String(adminCourseSlug() || '');
        document.querySelector('[data-admin-tab="publish"]')?.click();
        setAdminPublishReviewMode(true);
        if (!same) toast(`Revisando borrador local (#${d.editionNumber || '—'}). La quedada pendiente #${ed} se aprobó desde otro dispositivo; recarga la lista tras aprobarla.`);
        setTimeout(() => $('admin-publish-detail')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
      }));

      host.querySelectorAll('[data-generate-report]').forEach((btn) => btn.addEventListener('click', async () => {
        const editionNumber = Number(btn.getAttribute('data-generate-report'));
        const courseSlug = btn.getAttribute('data-course') || adminCourseSlug() || '';
        btn.disabled = true;
        try { await openReportDialog(editionNumber, courseSlug); }
        catch (err) { toast(`No se pudo generar el informe (${err?.message || 'error'}).`); }
        finally { btn.disabled = false; }
      }));

      host.querySelectorAll('[data-send-emails]').forEach((btn) => btn.addEventListener('click', async () => {
        const editionNumber = Number(btn.getAttribute('data-send-emails'));
        const courseSlug = btn.getAttribute('data-course') || adminCourseSlug() || '';
        btn.disabled = true;
        try { await openEmailDialog(editionNumber, courseSlug); }
        catch (err) { toast(`No se pudieron enviar los emails (${err?.message || 'error'}).`); }
        finally { btn.disabled = false; }
      }));

      refreshPostActionState();
    } catch { host.innerHTML = '<p class="vk-help">No se pudieron cargar.</p>'; }
  }

  loadPendingServerEvents = async () => {
    const host = $('admin-pending-list');
    const msg = $('admin-pending-msg');
    const inline = $('admin-pending-inline');
    try {
      const pendingRes = await fetchAdminPending(adminCourseSlug() || '');
      const res = { status: pendingRes.status, ok: pendingRes.status >= 200 && pendingRes.status < 300 };
      const data = pendingRes.data || {};
      if (res.status === 401 || data.error === 'UNAUTHORIZED') {
        setFieldToken('', '');
        const count = $('admin-pending-count'); if (count) { count.textContent = ''; count.style.display = 'none'; }
        if (inline) { inline.hidden = true; inline.innerHTML = ''; inline.dataset.hasPending = '0'; }
        if (msg) msg.textContent = 'Sesión caducada. Vuelve a iniciar sesión como admin.';
        if (host) host.innerHTML = '<p class="vk-help">Inicia sesión como admin para ver pendientes.</p>';
        _adminPendingEventsCache = [];
        void renderAdminPublishedList();
        return;
      }
      if (res.status === 429 || data.error === 'RATE_LIMITED') {
        if (msg) msg.textContent = 'Demasiadas peticiones. Espera un minuto y vuelve a intentar.';
        return;
      }
      if (!res.ok) throw new Error(data.error || 'PENDING_EVENTS_FAILED');
      const events = Array.isArray(data.events) ? data.events : [];
      _adminPendingEventsCache = events;
      const count = $('admin-pending-count');
      if (count) { count.textContent = events.length ? String(events.length) : ''; count.style.display = events.length ? '' : 'none'; }
      const approvalEl = $('admin-pending-approval');
      if (approvalEl) {
        if (events.length) { approvalEl.hidden = false; approvalEl.innerHTML = `<span class="vk-warning-count">Pendiente de aprobación</span> ${events.length} quedada(s) pendiente(s) de revisar.`; }
        else { renderAdminPendingApproval(); }
      }
      const tabBtn = $('tab-admin');
      if (tabBtn) {
        let badge = tabBtn.querySelector('.vk-tab-badge');
        if (events.length) { if (!badge) { badge = document.createElement('span'); badge.className='vk-tab-badge'; tabBtn.appendChild(badge);} badge.textContent=String(events.length); badge.hidden=false; tabBtn.classList.add('has-pending'); }
        else { renderAdminPendingApproval(); }
      }
      if (msg) { msg.hidden = false; msg.textContent = events.length ? `${events.length} pendiente(s) de aprobación.` : 'No hay quedadas pendientes de aprobación.'; }
      // Unified list is rendered by renderAdminPublishedList(); keep inline block hidden to avoid duplicate lists.
      if (inline) { inline.hidden = true; inline.innerHTML = ''; inline.dataset.hasPending = events.length ? '1' : '0'; }
      if (host) host.innerHTML = '';
      void renderAdminPublishedList(events);
    } catch (err) {
      _adminPendingEventsCache = _adminPendingEventsCache || [];
      if (msg) msg.textContent = `No se pudieron cargar pendientes: ${err?.message || 'error'}`;
      if (host) host.innerHTML = '<p class="vk-help">No se pudieron cargar pendientes.</p>';
      void renderAdminPublishedList(_adminPendingEventsCache);
    }
  }
  // Initial load (publish tab is default).
  void loadPendingServerEvents();

  let adminPublishReviewMode = false;
  function setAdminPublishReviewMode(on) {
    adminPublishReviewMode = !!on;
    const detail = $('admin-publish-detail');
    const nav = $('admin-publish-nav');
    const publishedBlock = $('admin-published-block');
    if (detail) detail.hidden = !adminPublishReviewMode;
    if (nav) nav.hidden = !adminPublishReviewMode;
    if (publishedBlock) publishedBlock.hidden = adminPublishReviewMode;
  }
  $('admin-publish-back')?.addEventListener('click', () => setAdminPublishReviewMode(false));

  $('admin-load-pending')?.addEventListener('click', () => { void loadPendingServerEvents(); });
  $('publish-pending-server')?.addEventListener('toggle', (e) => {
    if (e.target?.open) void loadPendingServerEvents();
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-open-pending-review]');
    if (!btn) return;
    document.querySelector('[data-admin-tab="publish"]')?.click();
    const back = $('admin-publish-back');
    if (back && !back.hidden) back.click();
    setTimeout(() => {
      const inline = $('admin-pending-inline');
      const target = (inline && !inline.hidden) ? inline : $('publish-pending-server');
      if (target?.scrollIntoView) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  });

  $('publish-validate')?.addEventListener('click', () => {
    const msg = $('publish-msg');
    const submit = $('publish-submit-review');
    const pkg = buildPublishPackage();
    lastPublishPackage = pkg;
    renderPublishReview(pkg);
    renderPublishSummary();
    const blocking = pkg.warnings.filter((w) => w === 'Falta recorrido.' || w === 'Edición inválida.' || w === 'Fecha inválida.' || w === 'No hay llegadas.');
    if (blocking.length) {
      lastPublishPackage = null;
      renderPublishReview(null);
      if (submit) { submit.disabled = false; submit.textContent = 'Enviar para revisión del admin'; }
      if (msg) { msg.hidden = false; msg.className = 'vk-publish-status is-warn'; msg.innerHTML = `<span class="vk-recap-pill is-warn">${svgIcon('xCircle')} No se puede enviar</span> ${esc(blocking.join(' '))}`; }
      return;
    }
    if (submit) {
      submit.disabled = false;
      submit.textContent = pkg.warnings.length ? `Enviar igualmente (${pkg.warnings.length} aviso${pkg.warnings.length === 1 ? '' : 's'})` : 'Enviar para revisión del admin';
    }
    if (msg) { msg.hidden = false; msg.className = pkg.warnings.length ? 'vk-publish-status is-warn' : 'vk-publish-status is-ok'; msg.innerHTML = pkg.warnings.length ? `<span class="vk-recap-pill is-warn">${svgIcon('alert')} ${pkg.warnings.length} aviso(s)</span> Revisa antes de enviar.` : `<span class="vk-recap-pill is-ok">${svgIcon('checkCircle')} Todo validado</span> Listo para enviar al admin.`; }
  });

  $('publish-submit-review')?.addEventListener('click', async () => {
    const msg = $('publish-msg');
    const btn = $('publish-submit-review');
    const d = loadDraft();
    if (isDraftCaptureBlocked(d)) { if (msg) msg.textContent = 'Este borrador ya está enviado/publicado.'; return; }
    const pkg = buildPublishPackage();
    const blocking = pkg.warnings.filter((w) => w === 'Falta recorrido.' || w === 'Edición inválida.' || w === 'Fecha inválida.' || w === 'No hay llegadas.');
    if (blocking.length) {
      lastPublishPackage = null;
      renderPublishReview(null);
      if (msg) { msg.hidden = false; msg.className = 'vk-publish-status is-warn'; msg.innerHTML = `<span class="vk-recap-pill is-warn">${svgIcon('xCircle')} No se puede enviar</span> ${esc(blocking.join(' '))}`; }
      return;
    }
    lastPublishPackage = pkg;
    renderPublishReview(pkg);
    const warningCount = pkg.warnings.length;
    const ok = await showDialog({
      title: 'Enviar para revisión',
      message: warningCount
        ? `Vas a enviar la quedada #${d.editionNumber || '—'} (${String(d.date || '').slice(0,10) || 'sin fecha'}) con ${warningCount} aviso(s). No se publicará hasta que el admin la apruebe.`
        : `Vas a enviar la quedada #${d.editionNumber || '—'} (${String(d.date || '').slice(0,10) || 'sin fecha'}) para revisión del admin. No se publicará hasta que el admin la apruebe.`,
      details: warningCount ? pkg.warnings : [],
      confirmText: warningCount ? 'Enviar igualmente' : 'Enviar para revisión',
      cancelText: 'Cancelar',
    });
    if (!ok) return;
    if (btn) btn.disabled = true;
    if (msg) msg.textContent = 'Enviando para revisión…';
    const result = await syncDraft({ silent: false });
    renderPublishSummary();
    renderDraft();
    if (msg) {
      msg.hidden = false;
      msg.className = result?.ok ? 'vk-publish-status is-ok' : 'vk-publish-status is-warn';
      msg.textContent = result?.ok
        ? 'Enviado para revisión del admin. Pendiente de aprobación.'
        : (result?.message || (result?.reason === 'offline' ? 'Sin conexión: se reintentará al volver online.' : (result?.reason === 'auth' ? 'Sesión caducada. Vuelve a iniciar sesión con PIN.' : 'No se pudo enviar. Revisa el estado.')));
    }
    if (!result?.ok && result?.reason === 'auth') {
      const pin = document.getElementById('field-pin') || document.querySelector('[name="pin"]');
      if (pin && typeof pin.focus === 'function') pin.focus();
      toast('Sesión caducada. Inicia sesión con PIN.');
    }
    if (btn) btn.disabled = false;
  });

  $('publish-generate-report')?.addEventListener('click', async () => {
    const msg = $('publish-post-msg');
    const d = loadDraft();
    const editionNumber = Number($('admin-publish-edition')?.value || d.editionNumber);
    const courseSlug = adminCourseSlug() || d.courseSlug || '';
    if (!Number.isInteger(editionNumber) || editionNumber < 1) { if (msg) msg.textContent = 'No hay edición publicada seleccionada.'; return; }
    try { await openReportDialog(editionNumber, courseSlug); if (msg) msg.textContent = ''; }
    catch (err) { if (msg) msg.textContent = `No se pudo generar el informe (${err?.message || 'error'}).`; }
  });
  $('publish-send-emails')?.addEventListener('click', async () => {
    const msg = $('publish-post-msg');
    const d = loadDraft();
    const editionNumber = Number($('admin-publish-edition')?.value || d.editionNumber);
    const courseSlug = adminCourseSlug() || d.courseSlug || '';
    if (!Number.isInteger(editionNumber) || editionNumber < 1) { if (msg) msg.textContent = 'No hay edición publicada seleccionada.'; return; }
    try { await openEmailDialog(editionNumber, courseSlug); if (msg) msg.textContent = ''; }
    catch (err) { if (msg) msg.textContent = `No se pudieron enviar los emails (${err?.message || 'error'}).`; }
  });
  const simulateBtn = $('simulate-event');
  if (simulateBtn) {
    simulateBtn.addEventListener('click', async () => {
      const ok = await showDialog({
        title: 'Simular quedada completada',
        message: 'Se reemplazará el borrador actual por 8 participantes ficticios (SIM01–SIM08) con perfiles de prueba: género, edad, categoría, club, marcas e hitos. Después podrás revisar edición, fecha y recorrido antes de subir la quedada.',
        confirmText: 'Simular quedada',
        danger: true,
      });
      if (!ok) return;
      try {
        simulateBtn.disabled = true;
        await seedSimulatedRunners();
        applySimulatedEvent();
      } catch (err) {
        const text = String(err?.message || '') === 'SIM_ID_CONFLICT'
          ? 'Los IDs SIM01–SIM08 ya existen como cuentas reales. Cambia esos IDs antes de simular.'
          : 'No se pudieron preparar los corredores simulados. Comprueba la conexión e inténtalo de nuevo.';
        void showDialog({ title: 'No se pudo simular', message: text, confirmText: 'Aceptar', showCancel: false });
      } finally {
        simulateBtn.disabled = false;
      }
    });
  }

  const deleteSimEventBtn = $('delete-sim-event-btn');
  if (deleteSimEventBtn) {
    deleteSimEventBtn.addEventListener('click', async () => {
      const edition = Number($('delete-sim-event-edition')?.value);
      const msg = $('delete-sim-msg');
      if (!Number.isInteger(edition) || edition < 1) {
        if (msg) msg.textContent = 'Indica un número de edición válido.';
        return;
      }
      const ok = await showDialog({
        title: `Eliminar quedada simulada #${edition}`,
        message: `Se eliminará la edición simulada #${edition} y se recalcularán las estadísticas. Solo se permite borrar quedadas simuladas. Esta acción no se puede deshacer.`,
        confirmText: 'Eliminar quedada simulada',
        danger: true,
      });
      if (!ok) return;
      try {
        deleteSimEventBtn.disabled = true;
        const csrf = await getCsrf();
        const res = await fetch(`/api/5k-verde/admin/events/${edition}?courseSlug=${encodeURIComponent(adminCourseSlug())}`, {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'Accept': 'application/json', 'X-CSRF-Token': csrf, 'Authorization': `Bearer ${getFieldToken()}` },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const err = data.error === 'ONLY_SIMULATED_EVENT_DELETE_ALLOWED'
            ? 'Solo se pueden eliminar quedadas simuladas. Esta quedada no es simulada.'
            : data.error === 'NOT_FOUND'
              ? `No se encontró la edición #${edition}.`
              : 'No se pudo eliminar la quedada.';
          if (msg) msg.textContent = err;
          return;
        }
        if (msg) msg.textContent = `Evento simulado #${edition} eliminado.`;
        await loadAdminSimEvents();
        await loadAuditLogs();
      } catch {
        if (msg) msg.textContent = 'No se pudo eliminar la quedada. Comprueba la conexión.';
      } finally {
        deleteSimEventBtn.disabled = false;
      }
    });
  }

  const deleteSimUsersBtn = $('delete-sim-users-btn');
  if (deleteSimUsersBtn) {
    deleteSimUsersBtn.addEventListener('click', async () => {
      const msg = $('delete-sim-msg');
      const ok = await showDialog({
        title: 'Eliminar usuarios simulados',
        message: 'Se eliminarán todos los usuarios marcados como simulados (SIM01–SIM08, etc.). Los usuarios reales no se borran. Esta acción no se puede deshacer.',
        confirmText: 'Eliminar usuarios simulados',
        danger: true,
      });
      if (!ok) return;
      try {
        deleteSimUsersBtn.disabled = true;
        const csrf = await getCsrf();
        const res = await fetch('/api/5k-verde/admin/simulated-users', {
          method: 'DELETE',
          credentials: 'same-origin',
          headers: { 'Accept': 'application/json', 'X-CSRF-Token': csrf, 'Authorization': `Bearer ${getFieldToken()}` },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (msg) msg.textContent = 'No se pudieron eliminar los usuarios simulados.';
          return;
        }
        if (msg) msg.textContent = `Usuarios simulados eliminados: ${Number(data.deleted) || 0}.`;
        await loadAuditLogs();
      } catch {
        if (msg) msg.textContent = 'No se pudieron eliminar los usuarios simulados. Comprueba la conexión.';
      } finally {
        deleteSimUsersBtn.disabled = false;
      }
    });
  }

  const courseStatusEditor = $('course-status-editor');
  const courseStatusEdit = $('course-status-edit');
  const courseStatusCancel = $('course-status-cancel');
  if (courseStatusEdit && courseStatusEditor) {
    courseStatusEdit.addEventListener('click', () => {
      const open = courseStatusEditor.hidden;
      courseStatusEditor.hidden = !open;
      courseStatusEdit.textContent = open ? 'Cerrar editor' : 'Editar estado';
      if (open) $('news-status-state')?.focus();
    });
  }
  if (courseStatusCancel && courseStatusEditor) {
    courseStatusCancel.addEventListener('click', () => {
      courseStatusEditor.hidden = true;
      if (courseStatusEdit) courseStatusEdit.textContent = 'Editar estado';
      const msg = $('news-status-msg'); if (msg) msg.textContent = '';
    });
  }

  const newsStatusSave = $('news-status-save');
  if (newsStatusSave) {
    newsStatusSave.addEventListener('click', async () => {
      const msg = $('news-status-msg');
      const state = $('news-status-state')?.value || 'normal';
      const message = $('news-status-message')?.value || '';
      try {
        newsStatusSave.disabled = true;
        const csrf = await getCsrf();
        const res = await fetch('/api/5k-verde/admin/status', {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'Authorization': `Bearer ${getFieldToken()}` },
          body: JSON.stringify({ state, message, courseSlug: adminCourseSlug() }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { if (msg) msg.textContent = 'No se pudo guardar el estado.'; return; }
        if (msg) msg.textContent = state === 'normal' ? 'Estado normal guardado.' : 'Aviso publicado en Noticias.';
        const badge = $('admin-course-status-badge');
        if (badge) {
          const label = state === 'cancelled' ? 'Cancelado' : state === 'ongoing' ? 'En curso' : 'Normal';
          badge.textContent = label;
          badge.className = 'vk-badge ' + (state === 'cancelled' ? 'vk-status--cancelled' : state === 'ongoing' ? 'vk-status--ongoing' : '');
        }
        const editor = $('course-status-editor');
        const editBtn = $('course-status-edit');
        if (editor) editor.hidden = true;
        if (editBtn) editBtn.textContent = 'Editar estado';
      } catch {
        if (msg) msg.textContent = 'No se pudo guardar el estado.';
      } finally {
        newsStatusSave.disabled = false;
      }
    });
  }

  $('event-status-edition')?.addEventListener('change', (event) => {
    const isoDate = event.target?.selectedOptions?.[0]?.dataset?.date || '';
    const dateInput = $('event-status-date');
    if (isoDate && dateInput) dateInput.value = isoDate;
  });

  const eventStatusSave = $('event-status-save');
  if (eventStatusSave) {
    eventStatusSave.addEventListener('click', async () => {
      const msg = $('event-status-msg');
      const eventDate = $('event-status-date')?.value || '';
      const editionRaw = $('event-status-edition')?.value || '';
      const editionNumber = editionRaw ? Number(editionRaw) : null;
      const state = $('event-status-state')?.value || 'normal';
      const message = $('event-status-message')?.value || '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) { if (msg) msg.textContent = 'Selecciona la fecha de la quedada.'; return; }
      try {
        eventStatusSave.disabled = true;
        const csrf = await getCsrf();
        const res = await fetch('/api/5k-verde/admin/event-status', {
          method: 'PUT',
          credentials: 'same-origin',
          headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'Authorization': `Bearer ${getFieldToken()}` },
          body: JSON.stringify({ courseSlug: adminCourseSlug(), eventDate, editionNumber, state, message }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          if (msg) msg.textContent = 'No se pudo guardar el estado de la quedada.';
          return;
        }
        if (msg) msg.textContent = `Estado de la quedada ${eventDate} guardado.`;
        await loadAdminSimEvents();
      } catch {
        if (msg) msg.textContent = 'No se pudo guardar el estado de la quedada.';
      } finally {
        eventStatusSave.disabled = false;
      }
    });
  }

  const backupBtn = $('backup-download-btn');
  if (backupBtn) {
    backupBtn.addEventListener('click', async () => {
      const msg = $('backup-msg');
      try {
        backupBtn.disabled = true;
        if (msg) msg.textContent = 'Preparando backup…';
        const res = await fetch('/api/5k-verde/admin/backup', {
          credentials: 'same-origin',
          headers: { 'Accept': 'application/json', 'Authorization': `Bearer ${getFieldToken()}` },
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          if (msg) msg.textContent = data.error === 'DB_NOT_READY' ? 'BD no disponible.' : 'No se pudo generar el backup.';
          return;
        }
        const blob = await res.blob();
        const name = (res.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/)?.[1] || '5k-la-vuelta-verde-backup.json';
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
        URL.revokeObjectURL(url);
        if (msg) msg.textContent = 'Backup descargado.';
      } catch {
        if (msg) msg.textContent = 'No se pudo descargar el backup.';
      } finally {
        backupBtn.disabled = false;
      }
    });
  }

  const recalcBtn = $('recalc-stats-btn');
  if (recalcBtn) {
    recalcBtn.addEventListener('click', async () => {
      const msg = $('recalc-stats-msg');
      try {
        recalcBtn.disabled = true;
        if (msg) msg.textContent = 'Recalculando…';
        const res = await fetch('/api/5k-verde/admin/recalc-stats', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Accept': 'application/json', 'Authorization': `Bearer ${getFieldToken()}` },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { if (msg) msg.textContent = data.error === 'UNAUTHORIZED' ? 'Sesión caducada. Vuelve a iniciar sesión.' : 'No se pudo recalcular.'; return; }
        const r = data.recalc || {};
        if (msg) msg.textContent = `Recalculado: ${r.events ?? 0} quedadas, ${r.users ?? 0} usuarios.`;
      } catch { if (msg) msg.textContent = 'No se pudo recalcular.'; }
      finally { recalcBtn.disabled = false; }
    });
  }

  const auditPruneBtn = $('audit-prune-btn');
  if (auditPruneBtn) {
    auditPruneBtn.addEventListener('click', async () => {
      const msg = $('audit-prune-msg');
      try {
        auditPruneBtn.disabled = true;
        if (msg) msg.textContent = 'Limpiando…';
        const csrf = await getCsrf();
        const res = await fetch('/api/5k-verde/admin/audit-logs/prune', {
          method: 'POST', credentials: 'same-origin',
          headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'Authorization': `Bearer ${getFieldToken()}` },
          body: JSON.stringify({}),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { if (msg) msg.textContent = 'No se pudo limpiar la auditoría.'; return; }
        if (msg) msg.textContent = `Auditoría limpiada: ${data.deleted ?? 0} registros antiguos eliminados.`;
        void loadAuditLogs();
      } catch { if (msg) msg.textContent = 'No se pudo limpiar la auditoría.'; }
      finally { auditPruneBtn.disabled = false; }
    });
  }

  const newsManualPublish = $('news-manual-publish');
  if (newsManualPublish) {
    newsManualPublish.addEventListener('click', async () => {
      const msg = $('news-manual-msg');
      const title = ($('news-manual-title')?.value || '').trim();
      const body = ($('news-manual-body')?.value || '').trim();
      if (!title) { if (msg) msg.textContent = 'Escribe un título.'; return; }
      try {
        newsManualPublish.disabled = true;
        const csrf = await getCsrf();
        const res = await fetch('/api/5k-verde/admin/news', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Accept': 'application/json', 'Content-Type': 'application/json', 'X-CSRF-Token': csrf, 'Authorization': `Bearer ${getFieldToken()}` },
          body: JSON.stringify({ title, body, kind: 'notice', courseSlug: adminCourseSlug(), published: true }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) { if (msg) msg.textContent = 'No se pudo publicar la noticia.'; return; }
        const t = $('news-manual-title'); if (t) t.value = '';
        const b = $('news-manual-body'); if (b) b.value = '';
        if (msg) msg.textContent = 'Noticia publicada.';
        await loadAdminNews();
      } catch {
        if (msg) msg.textContent = 'No se pudo publicar la noticia.';
      } finally {
        newsManualPublish.disabled = false;
      }
    });
  }


  updateFieldTools();
  window.addEventListener('online', () => {
    const d = loadDraft();
    if (d.pendingSync) syncDraft({ silent: false });
    if (getFieldToken()) refreshRunnersCache();
  });
  navigator.serviceWorker?.addEventListener?.('message', (event) => {
    if (event?.data?.type === '5k-verde-sync') {
      const d = loadDraft();
      if (d.pendingSync) syncDraft({ silent: true });
    }
  });
  populateRunnersDatalist();
  updateRunnersCacheStatus();
  if (getFieldToken() && navigator.onLine) refreshRunnersCache();
  renderDraft();
  loadFieldCourses();
  if (getFieldToken()) startQrScan();
  // Try pending sync once if online.
  const d = loadDraft();
  if (d.pendingSync && navigator.onLine) syncDraft({ silent: true });
}

function renderCourseCardMap(el, cfg) {
  if (!el) return;
  const mapCfg = cfg.map || {};
  const lat = Number(mapCfg.centerLat);
  const lon = Number(mapCfg.centerLon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || typeof L === 'undefined') {
    el.classList.add('is-empty');
    return;
  }
  const map = L.map(el, { zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, touchZoom: false, keyboard: false }).setView([lat, lon], Number(mapCfg.zoom) || 14);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19 }).addTo(map);
  const coords = Array.isArray(cfg?.coordinates) ? cfg.coordinates.map((p) => [Number(p[0]), Number(p[1])]).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1])) : [];
  if (coords.length) {
    const line = L.polyline(coords, { color: '#1f7a45', weight: 4, opacity: 0.9 }).addTo(map);
    map.fitBounds(line.getBounds().pad(0.15));
  }
  setTimeout(() => map.invalidateSize(), 60);
}

async function loadCourses() {
  const host = $('courses-list');
  if (!host) return;
  try {
    const data = await fetchJson('/api/5k-verde/courses');
    const courses = Array.isArray(data.courses) ? data.courses : [];
    if (!courses.length) { host.innerHTML = '<div class="vk-card"><p class="vk-help">No hay recorridos todavía.</p></div>'; return; }
    host.innerHTML = courses.map((c) => {
      const slug = esc(c.slug || c.id || '');
      const name = esc(c.name || c.locationName || 'Recorrido');
      const km = c.distanceKm ? `${esc(c.distanceKm)} km` : '5 km';
      return `<article class="vk-card vk-course-card">
        <div class="vk-course-card-map" id="course-map-${slug}" aria-label="Mapa de ${name}" role="img"></div>
        <div class="vk-course-card-body">
          <p class="vk-eyebrow">Recorrido</p>
          <h2 class="vk-section-title"><span class="vk-icon-badge" aria-hidden="true"><svg class="vk-icon" viewBox="0 0 24 24"><path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15"/><path d="M15 6v15"/></svg></span>${name}</h2>
          <p class="vk-help">${km} · Caminos de tierra</p>
          <div class="vk-actions"><a class="vk-btn vk-btn-primary" href="/5k-verde/course/${slug}/"><svg class="vk-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5l7 7-7 7"/></svg>Ver recorrido</a><a class="vk-btn" href="/5k-verde/course/${slug}/results/"><svg class="vk-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3v18h18"/><path d="M7 16v-5"/><path d="M12 16V8"/><path d="M17 16v-3"/></svg>Resultados</a></div>
        </div>
      </article>`;
    }).join('');

    for (const c of courses) {
      const slug = String(c.slug || c.id || '').trim();
      const el = document.getElementById(`course-map-${slug}`);
      if (!el) continue;
      try {
        const detail = await fetchJson(`/api/5k-verde/course?courseSlug=${encodeURIComponent(slug)}`);
        renderCourseCardMap(el, detail.course || {});
      } catch {
        el.classList.add('is-empty');
      }
    }
  } catch {
    host.innerHTML = '<div class="vk-card"><p class="vk-help">No se pudieron cargar los recorridos.</p></div>';
  }
}

async function loadFooter() {
  try {
    const data = await fetchJson('/api/5k-verde/course');
    const cfg = data.course || {};
    const footer = cfg.footer || {};
    const sponsors = $('vk-sponsors');
    if (sponsors) {
      const configured = Array.isArray(footer.sponsors) ? footer.sponsors : [];
      const list = [
        ...configured,
        { name: 'Trip Dialer', logoUrl: '/5k-verde/assets/trip-dialer-logo.svg', url: 'https://trip-dialed-app.onrender.com/' },
      ];
      const block = sponsors.closest('.vk-footer-block');
      if (block) block.hidden = false;
      sponsors.innerHTML = list.map((sp) => {
        const name = esc(sp.name || 'Sponsor');
        const logo = sp.logoUrl ? `<img src="${esc(sp.logoUrl)}" alt="${name}">` : name;
        return sp.url ? `<a href="${esc(sp.url)}" target="_blank" rel="noopener noreferrer">${logo}</a>` : `<span>${logo}</span>`;
      }).join('');
    }
    const social = footer.social || {};
    const socialLinks = document.querySelectorAll('[data-social]');
    socialLinks.forEach((a) => {
      const key = a.getAttribute('data-social');
      const url = social[key];
      if (url) { a.href = url; a.hidden = false; }
      else { a.hidden = true; }
    });
    const socialNav = document.querySelector('.vk-footer-social');
    if (socialNav) socialNav.hidden = !Array.from(socialLinks).some((a) => !a.hidden);
    const contact = footer.contact || {};
    if (contact.email) {
      const emailEl = $('contact-email');
      if (emailEl) { emailEl.textContent = ''; const a = document.createElement('a'); a.href = `mailto:${contact.email}`; a.textContent = contact.email; emailEl.appendChild(a); }
      document.querySelectorAll('a[href="/5k-verde/contact"]').forEach((a) => { if (!a.dataset.fixed && a.closest('.vk-footer')) a.href = `mailto:${contact.email}`; });
    }
  } catch {}
}

if ('serviceWorker' in navigator && location.pathname.startsWith('/5k-verde')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/5k-verde/sw.js', { scope: '/5k-verde/' }).catch(() => {});
  });
}

document.addEventListener('click', (e) => {
  const btn = e.target.closest('#results-help-btn');
  if (!btn) return;
  void showAdminActionDialog({
    title: 'Ayuda',
    showCancel: false,
    confirmText: 'Cerrar',
    bodyHtml: `<ul style="margin:0;padding-left:1.2rem;line-height:1.6;">
      <li><strong>Age Grade:</strong> porcentaje relativo a la marca estándar de tu edad y género.</li>
      <li><strong>New PB:</strong> marca personal mejorada respecto a ediciones anteriores.</li>
      <li><strong>First Timer:</strong> primera participación completada en 5K La Vuelta Verde.</li>
      <li><strong>Hitos:</strong> 10, 25, 50, 100, 250 y 500 quedadas completadas.</li>
    </ul>`
  });
});

initThemeToggle();
const year = $('vk-year');
if (year) year.textContent = String(new Date().getFullYear());
function activateAdminTab(tab, focus = false) {
  const buttons = Array.from(document.querySelectorAll('[data-admin-tab]'));
  if (!buttons.length) return;
  const next = buttons.some((b) => b.dataset.adminTab === tab) ? tab : buttons[0].dataset.adminTab;
  buttons.forEach((b) => {
    const on = b.dataset.adminTab === next;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
    b.tabIndex = on ? 0 : -1;
    if (on && focus) b.focus();
  });
  document.querySelectorAll('[data-admin-panel]').forEach((p) => { p.hidden = p.dataset.adminPanel !== next; });
  if (next === 'publish') { renderPublishSummary(); renderAdminPublishSummary(); }
}
document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
  btn.addEventListener('click', () => activateAdminTab(btn.dataset.adminTab));
  btn.addEventListener('keydown', (event) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const buttons = Array.from(document.querySelectorAll('[data-admin-tab]'));
    const index = buttons.indexOf(btn);
    let nextIndex = index;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % buttons.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + buttons.length) % buttons.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = buttons.length - 1;
    activateAdminTab(buttons[nextIndex].dataset.adminTab, true);
  });
});
bindAuth();
bindField();
loadHome();
loadEvents();
loadEventDetail();
loadRunner();
loadCourse();
loadCourses();
loadNews();
updateAccountNav();
loadProfile();
loadFooter();
