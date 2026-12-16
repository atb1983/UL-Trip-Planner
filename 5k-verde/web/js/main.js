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

function initCourseMap(cfg) {
  const el = $('course-map-canvas');
  if (!el || !window.L) return;
  const osm = (cfg.map && cfg.map.osm) || {};
  const center = osm.center || { lat: 40.4168, lng: -3.7038 };
  const zoom = osm.zoom || 15;
  const map = window.L.map(el, { scrollWheelZoom: false }).setView([center.lat, center.lng], zoom);
  window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; OpenStreetMap contributors'
  }).addTo(map);
  const bounds = [];
  const track = osm.track && osm.track.data;
  if (track && track.type) {
    try {
      const layer = window.L.geoJSON(track, { style: { color: '#1f6a3a', weight: 4 } }).addTo(map);
      if (layer.getBounds && layer.getBounds().isValid()) bounds.push(layer.getBounds());
    } catch {}
  }
  const addMarker = (pt, label) => {
    if (!pt || typeof pt.lat !== 'number' || typeof pt.lng !== 'number' || (pt.lat === 0 && pt.lng === 0)) return;
    window.L.marker([pt.lat, pt.lng]).addTo(map).bindPopup(esc(label || ''));
    bounds.push(window.L.latLngBounds([[pt.lat, pt.lng], [pt.lat, pt.lng]]));
  };
  addMarker(osm.start, osm.start?.label || 'Salida');
  addMarker(osm.finish, osm.finish?.label || 'Meta');
  if (bounds.length === 1) map.fitBounds(bounds[0], { padding: [20, 20], maxZoom: 17 });
  if (bounds.length > 1) {
    let b = bounds[0];
    for (let i = 1; i < bounds.length; i++) b = b.extend(bounds[i]);
    map.fitBounds(b, { padding: [20, 20] });
  }
  const link = $('course-map-osm-link');
  if (link) link.href = `https://www.openstreetmap.org/#map=${zoom}/${center.lat}/${center.lng}`;
}

async function loadCourse() {
  const latestBody = $('latest-results-body');
  const historyBody = $('event-history-body');
  const safetyList = $('safety-list');
  const mapEl = $('course-map-canvas');
  if (!latestBody && !historyBody && !safetyList && !mapEl) return;
  try {
    const [courseData, resultsData] = await Promise.all([
      fetchJson('/api/5k-verde/course'),
      fetchJson('/api/5k-verde/results'),
    ]);
    const cfg = courseData.course || {};
    initCourseMap(cfg);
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
      if (Array.isArray(gt.onFoot) && gt.onFoot.length) parts.push(`<p><strong>A pie:</strong> ${esc(gt.onFoot.join(' '))}</p>`);
      if (Array.isArray(gt.byCar) && gt.byCar.length) parts.push(`<p><strong>En coche:</strong> ${esc(gt.byCar.join(' '))}</p>`);
      getting.innerHTML = parts.join('') || '<p>Pendiente de confirmar.</p>';
    }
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

async function getCsrf() {
  try {
    const data = await fetchJson('/api/auth/csrf', { credentials: 'same-origin' });
    return data.csrfToken || data.token || '';
  } catch { return ''; }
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

function bindAuth() {
  const reg = $('register-form');
  if (reg) {
    reg.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = $('runner-id-status');
      const fd = new FormData(reg);
      try {
        const runnerId = String(fd.get('runnerId') || '').trim();
        const password = String(fd.get('password') || '');
        const out = await postApi('/api/5k-verde/auth/register', { runnerId, password });
        if (msg) msg.textContent = `Cuenta creada: ${out.user?.displayName || runnerId}`;
        location.href = '/5k-verde/me/';
      } catch (err) {
        if (msg) msg.textContent = err?.data?.error === 'RUNNER_ID_TAKEN' ? 'Ese ID ya existe.' : 'No se pudo registrar.';
      }
    });
  }
  const login = $('login-form');
  if (login) {
    const msg = document.createElement('p'); msg.className = 'vk-help'; msg.id = 'login-msg'; login.appendChild(msg);
    login.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(login);
      try {
        const runnerId = String(fd.get('runnerId') || fd.get('id') || $('login-id')?.value || '').trim();
        const password = String(fd.get('password') || $('login-password')?.value || '');
        await postApi('/api/5k-verde/auth/login', { runnerId, password });
        msg.textContent = 'Sesión iniciada.';
        location.href = '/5k-verde/me/';
      } catch { msg.textContent = 'Credenciales inválidas.'; }
    });
  }
  const forgot = $('forgot-form');
  if (forgot) {
    const msg = document.createElement('p'); msg.className = 'vk-help'; msg.id = 'forgot-msg'; forgot.appendChild(msg);
    forgot.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(forgot);
      try {
        await postApi('/api/5k-verde/auth/forgot-password', { runnerId: String(fd.get('runnerId') || '').trim(), email: String(fd.get('email') || '').trim() });
      } catch {}
      msg.textContent = 'Si los datos coinciden, recibirás un email con instrucciones.';
    });
  }
  const reset = $('reset-form');
  if (reset) {
    const msg = document.createElement('p'); msg.className = 'vk-help'; msg.id = 'reset-msg'; reset.appendChild(msg);
    reset.addEventListener('submit', async (e) => {
      e.preventDefault();
      const token = new URLSearchParams(location.search).get('token') || '';
      const fd = new FormData(reset);
      const newPassword = String(fd.get('password') || fd.get('newPassword') || $('reset-password')?.value || '');
      try {
        await postApi('/api/5k-verde/auth/reset-password', { token, newPassword });
        msg.textContent = 'Contraseña actualizada. Ya puedes iniciar sesión.';
      } catch { msg.textContent = 'No se pudo restablecer la contraseña (enlace inválido o caducado).'; }
    });
  }
  const volunteer = $('volunteer-form');
  if (volunteer) {
    const msg = document.createElement('p'); msg.className = 'vk-help'; msg.id = 'volunteer-msg'; volunteer.appendChild(msg);
    volunteer.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(volunteer);
      try {
        await postApi('/api/5k-verde/volunteer', {
          name: String(fd.get('name') || '').trim(),
          contact: String(fd.get('contact') || fd.get('email') || '').trim(),
          message: String(fd.get('message') || '').trim(),
        });
        msg.textContent = 'Gracias. Hemos recibido tu mensaje.';
        volunteer.reset();
      } catch { msg.textContent = 'No se pudo enviar. Inténtalo de nuevo.'; }
    });
  }
}

async function loadProfile() {
  const form = $('profile-form');
  const title = $('profile-title');
  if (!form || !title) return;
  try {
    const data = await fetchJson('/api/5k-verde/me', { credentials: 'same-origin' });
    const u = data.user || {};
    title.textContent = `Mi perfil (${u.runnerId || ''})`;
    const set = (id, val) => { const el = $(id); if (el && val !== undefined && val !== null) el.value = String(val); };
    set('profile-first', u.firstName || ''); set('profile-last', u.lastName || ''); set('profile-email', u.email || '');
    set('profile-club', u.club || ''); set('profile-gender', u.gender || ''); set('profile-birth-year', u.birthYear || '');
    const show = $('profile-show-full'); if (show) show.checked = !!u.showFullName;
  } catch {
    title.textContent = 'Mi perfil';
    const msg = $('profile-msg'); if (msg) msg.textContent = 'Inicia sesión para ver tu perfil.';
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('profile-msg');
    try {
      const body = {
        firstName: $('profile-first')?.value.trim() || '',
        lastName: $('profile-last')?.value.trim() || '',
        email: $('profile-email')?.value.trim() || '',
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

const year = $('vk-year');
if (year) year.textContent = String(new Date().getFullYear());
bindAuth();
loadHome();
loadEvents();
loadEventDetail();
loadRunner();
loadCourse();
loadProfile();
