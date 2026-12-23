/* Taiwan 2027 trip dashboard.
   Everything shown comes from data/trip.json. This file only renders it. In edit mode,
   changes go into an in-browser draft that you then commit to GitHub (see README). */

const DATA_URL = 'data/trip.json';
const REPO = 'samuelling/taiwan';
const EDITOR_URL = `https://github.com/${REPO}/edit/main/data/trip.json`;
const DRAFT_KEY = 'taiwan-trip-draft-v1';
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DOWS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const BOOKING_STATUSES = ['estimate', 'to book', 'booked'];
const BUDGET_STATUSES = ['unknown', 'estimate', 'booked'];
const OPTION_STATUSES = ['favorite', 'option', 'fallback', 'booked', 'ruled out'];
const REGION_LABEL = { hongkong: 'Hong Kong', taipei: 'Taipei', south: 'South', east: 'East coast', transit: 'Travel' };
const MODE_ICON = { flight: '✈️', layover: '⏳', rail: '🚄', car: '🚗' };
const ICONS = [
  [/birthday/i, '🎂'], [/check in/i, '🏨'], [/lunch|dinner|night market|eat/i, '🍜'], [/tide|pool/i, '🦀'],
  [/beach/i, '🏖️'], [/tea/i, '🍵'], [/museum|\bart\b|weiwuying|gallery/i, '🖼️'], [/garden/i, '🌿'],
  [/sunset/i, '🌅'], [/bridge|viewpoint/i, '🌉'], [/rice|plateau|valley/i, '🌾'], [/rail|train/i, '🚄'],
  [/drive|car\b|highway/i, '🚗'], [/flight|depart|\bland\b|connect|airport|logan|boards|the air/i, '✈️'],
  [/free day|slow|nap|jet-lag/i, '😴'], [/family/i, '👵'],
];

let baseText = '', base = null, data = null;
let editing = false, draftStale = false;
let dayIdx = 0, playTimer = null, photoIdx = 0, placeFilter = 'all', stayIdx = 0;
let view = 'trip';
let map = null, mapLayers = null, usMarker = null, usAnim = null;
const routeLines = new Map();

/* ---------- helpers ---------- */
const $ = (s) => document.querySelector(s);
const clone = (o) => JSON.parse(JSON.stringify(o));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isNum = (v) => typeof v === 'number' && !Number.isNaN(v);
const money = (v) => (isNum(v) ? '$' + v.toLocaleString('en-US') : '<span class="unknown">unknown</span>');
const slug = (s) => String(s || 'unknown').toLowerCase().replace(/\s+/g, '-');
const pill = (s) => `<span class="pill s-${slug(s)}">${esc(s || 'unknown')}</span>`;
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const regionColor = (r) => cssVar(`--${r in REGION_LABEL ? r : 'transit'}`);
const iconFor = (t) => (ICONS.find(([re]) => re.test(t)) || [0, '•'])[1];
const hrs = (h) => (h >= 1 ? `${Math.round(h * 4) / 4}h` : `${Math.round(h * 60)}m`).replace('.25h', '¼h').replace('.5h', '½h').replace('.75h', '¾h');

function parseDate(iso) { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); }
function fmtDate(iso, dow = true) { const d = parseDate(iso); return `${dow ? DOWS[d.getDay()] + ' ' : ''}${MONTHS[d.getMonth()]} ${d.getDate()}`; }
function fmtClock(h, m) { return `${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`; }
function fmtTime(isoDT) { const [h, m] = isoDT.slice(11, 16).split(':').map(Number); return fmtClock(h, m); }
function toUTC(isoDT, code) {
  const [d, t] = isoDT.split('T'); const [y, mo, da] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number);
  return Date.UTC(y, mo - 1, da, h, mi) - (data.airports?.[code]?.tz ?? 0) * 3600e3;
}
function inTZ(ms, code) { const d = new Date(ms + (data.airports?.[code]?.tz ?? 0) * 3600e3); return { h: d.getUTCHours(), m: d.getUTCMinutes() }; }

const pickOf = (st) => (st?.lodging_options || []).find((o) => o.status === 'booked') || (st?.lodging_options || []).find((o) => o.status === 'favorite');
const placeById = (id) => (data.places || []).find((p) => p.id === id);
const stayOn = (iso) => data.stays.find((s) => s.check_in <= iso && iso < s.check_out);
const weatherFor = (pl) => pl && data.weather_july_averages.find((w) => w.place === pl.weather);
const daysWith = (id) => data.days.map((d, k) => ((d.places || []).includes(id) ? k : -1)).filter((k) => k >= 0);
const ytLink = (p) => p.video_url || `https://www.youtube.com/results?search_query=${encodeURIComponent(p.video_query || p.name + ' Taiwan')}`;
const mapLink = (p) => (isNum(p.lat) ? `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.name + ' Taiwan')}`);
function placeLinks(p) {
  return `<a class="lnk yt" href="${esc(ytLink(p))}" target="_blank" rel="noopener">▶ Videos</a>
    <a class="lnk" href="${esc(mapLink(p))}" target="_blank" rel="noopener">📍 Map</a>
    ${p.wiki ? `<a class="lnk" href="${esc(p.wiki)}" target="_blank" rel="noopener">Wiki</a>` : ''}`;
}

function getPath(obj, path) { return path.split('.').reduce((o, p) => (o == null ? undefined : p === '*' ? o[0] : o[p]), obj); }
function setPath(obj, path, val) {
  const parts = path.split('.'); const last = parts.pop(); let targets = [obj];
  for (const p of parts) { const next = []; for (const t of targets) { if (p === '*') next.push(...t); else { if (t[p] == null) t[p] = {}; next.push(t[p]); } } targets = next; }
  for (const t of targets) { if (val === undefined) delete t[last]; else t[last] = val; }
}
function sel(path, options) {
  const cur = getPath(data, path);
  return `<select data-path="${path}" data-kind="text" data-rerender="1">${options.map((o) => `<option ${o === cur ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
}
function txt(path, ph = '', kind = 'text') {
  const cur = getPath(data, path);
  return `<input type="${kind === 'number' ? 'number' : 'text'}" data-path="${path}" data-kind="${kind}" value="${esc(cur ?? '')}" placeholder="${esc(ph)}">`;
}
function area(path, kind = 'text', rows = 3) {
  let cur = getPath(data, path); if (kind === 'lines') cur = (cur || []).join('\n');
  return `<textarea rows="${rows}" data-path="${path}" data-kind="${kind}">${esc(cur ?? '')}</textarea>`;
}

/* ---------- draft ---------- */
function loadDraft() { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; } }
function isDirty() { return JSON.stringify(data) !== JSON.stringify(base); }
function saveDraft() {
  try { if (isDirty()) localStorage.setItem(DRAFT_KEY, JSON.stringify({ baseText, data })); else localStorage.removeItem(DRAFT_KEY); } catch { /* memory only */ }
}
function countChanges(a, b) {
  if (a === b) return 0;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return JSON.stringify(a) === JSON.stringify(b) ? 0 : 1;
  if (Array.isArray(a) && Array.isArray(b) && [...a, ...b].every((x) => typeof x !== 'object')) return JSON.stringify(a) === JSON.stringify(b) ? 0 : 1;
  let n = 0; for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) n += countChanges(a[k], b[k]); return n;
}

/* ---------- derived ---------- */
function bookings() {
  const f = data.flights; const fs = f.every((l) => l.status === f[0].status) ? f[0].status : 'mixed';
  return [{ status: fs }, ...data.stays, ...data.ground_transport];
}
function journeys() {
  const out = []; let cur = [];
  for (const l of data.flights) {
    const prev = cur[cur.length - 1];
    if (prev && (prev.to !== l.from || toUTC(l.depart_local, l.from) - toUTC(prev.arrive_local, prev.to) > 12 * 3600e3)) { out.push(cur); cur = []; }
    cur.push(l);
  }
  if (cur.length) out.push(cur);
  return out;
}

/* ---------- views (one tab at a time) ---------- */
const VIEWS = ['trip', 'flights', 'stays', 'places', 'todo', 'more'];
const OLD_HASH = { player: 'trip', stay: 'stays', docs: 'flights', plan: 'todo', info: 'more' };
const viewFromHash = () => { const h = location.hash.slice(1); const v = OLD_HASH[h] || h; return VIEWS.includes(v) ? v : 'trip'; };
function showView(v) {
  const changed = v !== view; view = v;
  VIEWS.forEach((k) => { $(`#view-${k}`).hidden = k !== v; });
  document.querySelectorAll('[data-tab]').forEach((a) => { if (a.dataset.tab === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  if (v !== 'trip') togglePlay(false);
  if (changed) scrollTo({ top: 0, behavior: 'instant' });
  if (v === 'trip' && map) { map.invalidateSize(); updateMap(false); centerChip(); }
}
function openView(v) { if (location.hash !== `#${v}`) history.pushState(null, '', `#${v}`); showView(v); }

/* ---------- top of the trip tab ---------- */
function renderTop() {
  const s = data.summary;
  document.title = `${data.meta.title} · family trip`;
  $('#title').textContent = data.meta.title;
  const days = Math.ceil((parseDate(s.depart) - new Date()) / 86400000);
  $('#countdown').textContent = days > 0 ? `${days} days to go` : days > -s.total_days ? `Day ${1 - days} of ${s.total_days}` : 'Trip done';
  const open = data.open_items.filter((x) => x.status !== 'done');
  const now = open.filter((x) => /now/i.test(x.when));
  const badge = $('#todo-badge'); badge.hidden = !now.length; badge.textContent = now.length; badge.title = `${now.length} to do now`;
  const next = now[0] || open[0];
  $('#facts').innerHTML = `<div class="facts"><p><b>${fmtDate(s.depart, false)} – ${fmtDate(s.return, false)}</b> · ${s.nights.taiwan} nights in Taiwan${s.nights.hong_kong ? `, ${s.nights.hong_kong} in Hong Kong` : ''}
      <span class="note view-only">${esc(data.meta.status)}</span></p>
      ${next ? `<a class="nextup" href="#todo"><b>Do next</b><span>${esc(next.task)}</span></a>` : ''}
      <div class="edit-only"><label class="f">Status line${area('meta.status', 'text', 2)}</label></div></div>`;
}

/* ---------- timeline: photo per stop, chip per day ---------- */
function renderScrubber() {
  const days = data.days;
  const covered = new Set();
  const stops = data.stays.map((st) => {
    const a = days.findIndex((d) => d.date === st.check_in); if (a < 0) return '';
    for (let k = a; k < a + st.nights; k++) covered.add(k);
    const p = placeById(st.place_id) || {}; const on = dayIdx >= a && dayIdx < a + st.nights;
    return `<button class="stop ${on ? 'on' : ''} ${st.nights === 1 ? 'tiny' : ''}" style="grid-column:${a + 1} / span ${st.nights}" data-goto="${a}" type="button" aria-label="${esc(st.place)}, ${st.nights} night${st.nights > 1 ? 's' : ''}">
      ${p.photo ? `<img src="${esc(p.photo)}" alt="">` : ''}<span class="lbl"><b>${esc(st.place)}</b>${st.nights > 1 ? `${st.nights} nights` : '1 night'}</span></button>`;
  }).join('');
  let travel = '';
  for (let k = 0; k < days.length; k++) {
    if (covered.has(k)) continue; let n = 1; while (k + n < days.length && !covered.has(k + n)) n++;
    travel += `<button class="stop fly" style="grid-column:${k + 1} / span ${n}" data-goto="${k}" type="button" aria-label="${k ? 'Fly home' : 'Fly out'}"><span class="plane" aria-hidden="true">✈️</span><span class="lbl"><b>${k ? 'Home' : 'Fly out'}</b></span></button>`; k += n - 1;
  }
  const chips = days.map((d, i) => {
    const dt = parseDate(d.date);
    const party = (d.plan || []).some((t) => /birthday/i.test(t));
    return `<button class="chip r-${d.region} ${i === dayIdx ? 'active' : ''}" style="grid-column:${i + 1}" data-goto="${i}" type="button"
      ${i === dayIdx ? 'aria-current="date"' : ''} title="${esc(d.place)}"><span class="dow">${DOWS[dt.getDay()]}</span><span class="num">${dt.getDate()}</span>${party ? '<span class="party">🎂</span>' : ''}</button>`;
  }).join('');
  $('#scrubber').innerHTML = `<div class="scrub-grid" style="grid-template-columns: repeat(${days.length}, minmax(56px, 1fr))">${stops}${travel}${chips}</div>`;
}
function centerChip() {
  const sc = $('#scrubber'); const a = sc.querySelector('.chip.active');
  if (a) sc.scrollTo({ left: a.offsetLeft - sc.clientWidth / 2 + a.clientWidth / 2, behavior: 'smooth' });
}

/* ---------- day panel ---------- */
function journeyHTML(legs) {
  const start = toUTC(legs[0].depart_local, legs[0].from);
  const end = toUTC(legs[legs.length - 1].arrive_local, legs[legs.length - 1].to);
  const segs = []; legs.forEach((l, i) => {
    if (i) { const g = toUTC(l.depart_local, l.from) - toUTC(legs[i - 1].arrive_local, legs[i - 1].to); segs.push({ k: 'layover', ms: g, label: `${legs[i - 1].to} ${hrs(g / 3600e3)}` }); }
    const f = toUTC(l.arrive_local, l.to) - toUTC(l.depart_local, l.from); segs.push({ k: 'flight', ms: f, label: `✈ ${hrs(f / 3600e3)}` });
  });
  const first = legs[0], last = legs[legs.length - 1];
  const home = Object.keys(data.airports || {}).find((c) => (data.airports[c].tz ?? 0) < 0);
  const ah = home && inTZ(end, home);
  const body = home && last.to !== home ? `<div class="bodyclock">🧠 Landing at ${fmtTime(last.arrive_local)} feels like <b>${fmtClock(ah.h, ah.m)}</b> to bodies still on Boston time.</div>` : '';
  return `<div class="journey"><div class="journey-title"><span>${legs.map((l) => esc(l.from)).join(' → ')} → ${esc(last.to)}</span><span class="note">${hrs((end - start) / 3600e3)} door to door</span></div>
    <div class="jbar">${segs.map((s) => `<div class="jseg ${s.k}" style="flex:${s.ms}" title="${esc(s.label)}">${esc(s.label)}</div>`).join('')}</div>
    <div class="jends"><span><b>${fmtDate(first.depart_local)} ${fmtTime(first.depart_local)}</b> ${esc(first.from)}</span><span><b>${fmtDate(last.arrive_local)} ${fmtTime(last.arrive_local)}</b> ${esc(last.to)}</span></div>${body}</div>`;
}

function renderDayPanel() {
  const i = dayIdx; const d = data.days[i];
  const pls = (d.places || []).map(placeById).filter((p) => p && p.photo && p.kind !== 'airport');
  if (photoIdx >= pls.length) photoIdx = 0;
  const p = pls[photoIdx];
  const stay = stayOn(d.date); const bp = stay && placeById(stay.place_id); const w = weatherFor(bp);
  // flights show on the day they leave (day 1 shows the after-midnight departure)
  const leaves = (legs) => legs.some((l) => l.depart_local.slice(0, 10) === d.date) || (i === 0 && legs[0].depart_local.slice(0, 10) === data.days[1]?.date);
  const js = journeys().filter(leaves).slice(0, 1);

  const photo = p ? `<div class="dp-photo"><img src="${esc(p.photo)}" alt="${esc(p.name)}">
      <div class="cap"><div><b>${esc(p.name)}</b><small>${esc(p.photo_caption || '')}</small></div>
      <small><a href="${esc(p.photo_page)}" target="_blank" rel="noopener">photo credit</a></small></div></div>
      ${pls.length > 1 ? `<div class="thumbs">${pls.map((q, k) => `<button class="thumb ${k === photoIdx ? 'on' : ''}" data-photo="${k}" type="button" title="${esc(q.name)}"><img src="${esc(q.photo)}" alt="${esc(q.name)}" loading="lazy"></button>`).join('')}</div>` : ''}
      <div class="links">${placeLinks(p)}</div>`
    : `<div class="dp-photo r-${d.region}"><div class="noimg">${d.region === 'transit' ? '✈️' : '🏮'}</div></div>`;

  $('#daypanel').innerHTML = `${photo}
    <div class="dp-body">
      <div class="dp-kicker">Day ${i + 1} · ${fmtDate(d.date)} <span class="tag r-${d.region}">${REGION_LABEL[d.region] || esc(d.region)}</span></div>
      <div class="view-only">
        <h3>${esc(d.place)}</h3>
        <p class="overnight">🛏 ${esc(d.overnight)}${stay ? ` · night ${data.days.filter((x) => x.date >= stay.check_in && x.date <= d.date).length} of ${stay.nights}` : ''}${pickOf(stay) ? ` · <a href="#stays" data-stay="${data.stays.indexOf(stay)}">${pickOf(stay).status === 'booked' ? '✅' : '⭐'} ${esc(pickOf(stay).name)}</a>` : ''}</p>
        ${(d.travel || []).length && !js.length ? `<div class="move">${d.travel.map((t) => `<span class="mv ${t.optional ? 'opt' : ''}">${MODE_ICON[t.mode] || '•'} ${isNum(t.hours) ? hrs(t.hours) + ' · ' : ''}${esc(t.label)}${t.optional ? ' (optional)' : ''}</span>`).join('')}</div>` : ''}
        ${js.map(journeyHTML).join('')}
        <ul class="plan">${(d.plan || []).map((t) => `<li><span class="ic">${iconFor(t)}</span><span>${esc(t)}</span></li>`).join('')}</ul>
        ${w ? `<div class="wx">🌡️ <span><b>${isNum(w.high_f) ? `${w.high_f}° / ${w.low_f}°F` : '<span class="unknown">temps unknown</span>'}</b> July avg · ${esc(w.rain)}</span></div>` : ''}
      </div>
      <div class="edit-only">
        <label class="f">Place${txt(`days.${i}.place`)}</label>
        <label class="f">Overnight${txt(`days.${i}.overnight`)}</label>
        <label class="f">Region${sel(`days.${i}.region`, Object.keys(REGION_LABEL))}</label>
        <label class="f">Plan (one per line)${area(`days.${i}.plan`, 'lines', Math.max(3, (d.plan || []).length + 1))}</label>
      </div>
    </div>`;
}

/* ---------- map ---------- */
function initMap() {
  if (!window.L) { $('#map').innerHTML = '<p class="note" style="padding:20px">The map could not load.</p>'; return; }
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  map = L.map('map', { scrollWheelZoom: false, zoomSnap: 0.25 }).setView([23.7, 121], 7);
  const street = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors', maxZoom: 19, className: dark ? 'dark-tiles' : '',
  }).addTo(map);
  const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics', maxZoom: 18,
  });
  L.control.layers({ 'Map': street, 'Satellite': sat }, null, { position: 'topright' }).addTo(map);
  map.on('click', () => map.scrollWheelZoom.enable());
  map.on('mouseout', () => map.scrollWheelZoom.disable());
  drawMapLayers();
}

function drawMapLayers() {
  if (!map) return;
  if (mapLayers) mapLayers.remove();
  mapLayers = L.layerGroup().addTo(map); routeLines.clear();
  const baseIds = [...new Set(data.stays.map((s) => s.place_id))];
  (data.routes || []).forEach((r, k) => {
    const line = L.polyline(r.path, { color: regionColor(data.days.find((d) => d.date === r.date)?.region), weight: 3, opacity: 0.35,
      dashArray: r.mode === 'rail' ? '8 7' : r.mode === 'flight' ? '2 8' : r.optional ? '4 6' : null }).addTo(mapLayers).bindTooltip(esc(r.label));
    routeLines.set(k, line);
  });
  (data.places || []).filter((p) => isNum(p.lat)).forEach((p) => {
    let m;
    if (p.kind === 'base') {
      const n = baseIds.indexOf(p.id) + 1;
      m = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: `<span class="mk-base"><i style="background:${regionColor(p.region)}">${n}</i>${esc(p.name)}</span>`, iconSize: null, iconAnchor: [14, 13] }), zIndexOffset: 500 });
    } else if (p.kind === 'airport') {
      m = L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: '<span class="mk-air">✈️</span>', iconSize: [20, 20], iconAnchor: [10, 10] }) });
    } else {
      m = L.circleMarker([p.lat, p.lon], { radius: 7, color: '#fff', weight: 2, fillColor: regionColor(p.region), fillOpacity: 1 });
    }
    const dv = daysWith(p.id);
    m.bindPopup(`<div class="pop">${p.photo ? `<img src="${esc(p.photo)}" alt="">` : ''}<b>${esc(p.name)}</b>
      <div class="note">${dv.map((k) => `<a href="#trip" data-goto="${k}">Day ${k + 1}</a>`).join(', ')}${p.coords_approx ? ' · pin approximate' : ''}</div>
      <div class="links">${placeLinks(p)}</div></div>`, { maxWidth: 240 });
    m.addTo(mapLayers);
  });
  usMarker = L.marker([25.04, 121.56], { icon: L.divIcon({ className: '', html: '<div class="mk-us">🧳</div>', iconSize: [30, 30], iconAnchor: [15, 42] }), zIndexOffset: 1000, interactive: false }).addTo(mapLayers);
}

function updateMap(animate) {
  if (!map) return;
  const d = data.days[dayIdx];
  const routes = data.routes || [];
  routes.forEach((r, k) => {
    const line = routeLines.get(k); if (!line) return;
    const today = r.date === d.date; const past = r.date < d.date;
    line.setStyle({ opacity: today ? 1 : past ? 0.75 : 0.2, weight: today ? 5 : 3 });
    line.getElement()?.classList.toggle('route-today', today);
    if (today) line.bringToFront();
  });
  const stay = stayOn(d.date); const bp = stay && placeById(stay.place_id);
  const todays = routes.filter((r) => r.date === d.date);
  const pts = [...todays.flatMap((r) => r.path), ...(d.places || []).map(placeById).filter((p) => p && isNum(p.lat)).map((p) => [p.lat, p.lon])];
  if (bp) pts.push([bp.lat, bp.lon]);
  let target = bp ? [bp.lat, bp.lon] : null;
  if (!target) { const last = todays[todays.length - 1]; if (last) target = last.path[last.path.length - 1]; }
  if (!pts.length) { const hk = placeById('hkg'), tp = placeById('taipei'); if (hk && tp) pts.push([hk.lat, hk.lon], [tp.lat, tp.lon]); }
  if (pts.length) {
    const b = L.latLngBounds(pts); const opts = { padding: [50, 50], maxZoom: 11 };
    if (animate) map.flyToBounds(b, { ...opts, duration: 1.1 }); else map.fitBounds(b, opts);
  }

  cancelAnimationFrame(usAnim);
  usMarker.setOpacity(target ? 1 : 0);
  const path = todays.filter((r) => !r.optional).flatMap((r) => r.path);
  if (animate && path.length > 1) {
    const seg = []; let tot = 0;
    for (let k = 1; k < path.length; k++) { const l = Math.hypot(path[k][0] - path[k - 1][0], path[k][1] - path[k - 1][1]); seg.push(l); tot += l; }
    const t0 = performance.now(); const dur = 1900;
    const step = (now) => {
      const f = Math.min(1, (now - t0) / dur); let dist = (1 - (1 - f) * (1 - f)) * tot; let k = 0;
      while (k < seg.length - 1 && dist > seg[k]) { dist -= seg[k]; k++; }
      const r = seg[k] ? Math.min(1, dist / seg[k]) : 1;
      usMarker.setLatLng([path[k][0] + (path[k + 1][0] - path[k][0]) * r, path[k][1] + (path[k + 1][1] - path[k][1]) * r]);
      if (f < 1) usAnim = requestAnimationFrame(step); else if (target) usMarker.setLatLng(target);
    };
    usAnim = requestAnimationFrame(step);
  } else if (target) usMarker.setLatLng(target);
}

function goto(i, { animate = true, scroll = false } = {}) {
  dayIdx = Math.max(0, Math.min(data.days.length - 1, i)); photoIdx = 0;
  renderScrubber(); renderDayPanel(); updateMap(animate);
  centerChip();
  if (scroll) openView('trip');
}
function togglePlay(force) {
  const on = force ?? !playTimer;
  clearInterval(playTimer); playTimer = null;
  if (on) {
    if (dayIdx >= data.days.length - 1) goto(0); else goto(dayIdx + 1);
    playTimer = setInterval(() => { if (dayIdx >= data.days.length - 1) return togglePlay(false); goto(dayIdx + 1); }, 3400);
  }
  $('#play').textContent = playTimer ? '❚❚ Pause' : '▶ Play the trip';
}

function renderAllDays() {
  $('#alldays-body').innerHTML = `<div class="daylist">${data.days.map((d, i) => `<button class="dl" data-goto="${i}" data-scroll="1" type="button">
    <span class="sw r-${d.region}"></span><span><b>${fmtDate(d.date)} · ${esc(d.place)}</b><small>${(d.plan || []).map(esc).join(' · ')}</small></span></button>`).join('')}</div>`;
}


/* ---------- stays ---------- */
function renderStay() {
  const stays = data.stays; if (stayIdx >= stays.length) stayIdx = 0;
  const st = stays[stayIdx];
  const lb = data.summary.lodging_budget_per_night_usd || {};
  const opts = (st.lodging_options || []).map((o, k) => ({ ...o, k, pn: isNum(o.price_total_usd) && o.price_nights ? Math.round(o.price_total_usd / o.price_nights) : null }));
  const band = (pn) => (isNum(lb.preferred) && pn <= lb.preferred ? 'ok' : isNum(lb.max) && pn <= lb.max ? 'mid' : 'hi');
  const rank = { booked: 0, favorite: 1, option: 2, fallback: 3, 'ruled out': 4 };
  const sorted = [...opts].sort((a, b) => (rank[a.status] ?? 5) - (rank[b.status] ?? 5));
  const pick = (s) => { const pk = pickOf(s); return pk ? `${pk.status === 'booked' ? '✅' : '⭐'} ${esc(pk.name)}` : `${(s.lodging_options || []).length || 'No'} option${(s.lodging_options || []).length === 1 ? '' : 's'}`; };
  const cards = sorted.map((o) => `<article class="lcard ${o.status === 'favorite' || o.status === 'booked' ? 'fav' : ''} ${o.status === 'ruled out' ? 'out' : ''}">
      <div class="lc-top"><h3>${o.status === 'booked' ? '✅ ' : o.status === 'favorite' ? '⭐ ' : ''}${esc(o.name)}</h3>
        ${isNum(o.pn) ? `<span class="pn b-${band(o.pn)}">~$${o.pn}<small>/night</small></span>` : '<span class="note">price unknown</span>'}</div>
      <div class="edit-only">${sel(`stays.${stayIdx}.lodging_options.${o.k}.status`, OPTION_STATUSES)}</div>
      <p class="lc-facts">${[o.rating && `★ ${esc(o.rating)}`, o.beds && esc(o.beds), o.pool && '🏊 pool'].filter(Boolean).join(' · ')}</p>
      ${o.notes ? `<p class="lc-notes">${esc(o.notes)}</p>` : ''}
      ${o.url ? `<a class="btn lc-go" href="${esc(o.url)}" target="_blank" rel="noopener">${esc(o.platform || 'Site')} ↗</a>` : ''}
    </article>`).join('');
  $('#view-stays').innerHTML = `
    <div class="sec-head"><h2>Where we sleep</h2><p>⭐ is our favorite so far. Prices are Nov 2026 estimates: <i class="key b-ok"></i>up to $${lb.preferred} <i class="key b-mid"></i>up to $${lb.max} <i class="key b-hi"></i>more, per night</p></div>
    <div class="staypick">${stays.map((s, i) => { const p = placeById(s.place_id) || {}; return `<button class="sp ${i === stayIdx ? 'on' : ''}" data-stay="${i}" type="button" aria-pressed="${i === stayIdx}">
      ${p.photo ? `<img src="${esc(p.photo)}" alt="">` : ''}<span><b>${esc(s.place)}</b><small>${fmtDate(s.check_in, false)}, ${s.nights} night${s.nights > 1 ? 's' : ''}</small><small class="sp-pick">${pick(s)}</small></span></button>`; }).join('')}</div>
    <div class="stay-head"><h3>${esc(st.place)}, ${fmtDate(st.check_in)} to ${fmtDate(st.check_out)}</h3><span class="view-only">${pill(st.status)}</span>
      ${st.hotel ? `<p class="view-only">Hotel: <b>${esc(st.hotel)}</b>${isNum(st.cost_usd) ? `, paid ${money(st.cost_usd)}` : ''}</p>` : ''}
      <p class="view-only">${esc(st.notes || '')}</p>
      <div class="edit-only"><label class="f">Status${sel(`stays.${stayIdx}.status`, BOOKING_STATUSES)}</label><label class="f">Hotel${txt(`stays.${stayIdx}.hotel`, 'optional')}</label>${bkMeta(`stays.${stayIdx}`)}</div></div>
    ${opts.length ? `<div class="lgrid">${cards}</div>` : '<p class="empty">🔍 No hotels shortlisted here yet.</p>'}`;
}

/* ---------- places ---------- */
function renderPlaces() {
  const groups = [['all', 'All'], ['taipei', 'Taipei'], ['south', 'South'], ['east', 'East coast'], ['hongkong', 'Hong Kong'], ['transit', 'Getting there']];
  const way = (p) => p.kind === 'airport' || p.kind === 'transport';
  const list = (data.places || []).filter((p) => (placeFilter === 'transit' ? way(p) : !way(p) && (placeFilter === 'all' || p.region === placeFilter)));
  $('#view-places').innerHTML = `
    <div class="sec-head"><h2>Places</h2><p>Tap a photo to see its day on the map.</p></div>
    <div class="filters">${groups.map(([k, v]) => `<button class="filt ${placeFilter === k ? 'on' : ''}" data-filter="${k}" type="button">${v}</button>`).join('')}</div>
    <div class="pgrid">${list.map((p) => {
      const dv = daysWith(p.id); const n = (data.nature_highlights || []).find((x) => x.place_id === p.id);
      const cap = n ? n.detail : p.photo_caption;
      return `<article class="pcard"><button class="ph" ${dv.length ? `data-goto="${dv[0]}" data-scroll="1"` : 'disabled'} type="button">${p.photo ? `<img src="${esc(p.photo)}" alt="" loading="lazy">` : ''}
          <span class="nm">${esc(p.name)}<small>${dv.length ? dv.slice(0, 2).map((k) => fmtDate(data.days[k].date)).join(', ') + (dv.length > 2 ? ` +${dv.length - 2}` : '') : 'Just an idea'}</small></span></button>
        <div class="pb">${cap ? `<p>${esc(cap)}</p>` : ''}<div class="links">${placeLinks(p)}<a class="credit" href="${esc(p.photo_page)}" target="_blank" rel="noopener">photo credit</a></div></div></article>`;
    }).join('')}</div>`;
}

/* ---------- flights & critical docs ---------- */
const GIRLS = ['Emmy', 'Maya', 'Mom'];
function passes() {
  const m = new Map();
  for (const doc of data.critical_docs || []) for (const f of doc.flights || []) {
    const k = f.flight + f.depart_local; if (!m.has(k)) m.set(k, { ...f, people: {}, saved: {} });
    Object.assign(m.get(k).people, f.seating); Object.assign(m.get(k).saved, f.saved_seat);
  }
  return [...m.values()].sort((a, b) => (a.depart_local < b.depart_local ? -1 : 1));
}
function seatMap(f) {
  const at = {}; for (const [n, s] of Object.entries(f.people)) at[s] = n; for (const [n, s] of Object.entries(f.saved)) at[s] = `${n}?`;
  const rows = [...new Set(Object.keys(at).map((s) => parseInt(s, 10)))].sort((a, b) => a - b);
  const say = Object.entries(at).map(([s, n]) => `${n} ${s}`).join(', ');
  return `<div class="seats" role="img" aria-label="Seats: ${esc(say)}">${rows.map((r) => `<div class="srow">${f.cabin.split(' ').map((blk, bi) => `${bi === 1 ? `<span class="rn">${r}</span>` : bi ? '<span class="rn"></span>' : ''}${[...blk].map((c) => {
    const n = at[r + c]; const sv = n?.endsWith('?'); const nm = n?.replace('?', '');
    return `<i class="${n ? (GIRLS.includes(nm) ? 'g' : 'f') : ''} ${sv ? 'sv' : ''}">${n ? (nm === 'Everett' ? 'Ev' : esc(nm)) : ''}</i>`; }).join('')}`).join('')}</div>`).join('')}</div>`;
}
function passHTML(f) {
  const plus = Math.round((parseDate(f.arrive_local) - parseDate(f.depart_local)) / 86400000);
  const who = Object.keys(f.people);
  return `<article class="pass"><div class="pass-main">
      <div class="pass-top"><b>${esc(f.flight)}</b><span>${fmtDate(f.depart_local)}</span></div>
      <div class="pass-route"><div><strong>${esc(f.from)}</strong><span>${fmtTime(f.depart_local)}</span></div><div class="pass-line"><span aria-hidden="true">✈</span><small>${esc(f.duration)}</small></div>
        <div><strong>${esc(f.to)}</strong><span>${fmtTime(f.arrive_local)}${plus ? `<sup>+${plus}</sup>` : ''}</span></div></div>
      <p class="note">${esc(f.from_terminal)} → ${esc(f.to_terminal)} · ${esc(f.aircraft)}</p></div>
    <div class="pass-stub"><div class="note">${who.length === 5 ? 'All 5 of us' : who.map(esc).join(', ')}</div>${seatMap(f)}${Object.entries(f.saved).map(([n, s]) => `<div class="note">${s} saved for their ${esc(n.toLowerCase())}, who books her own ticket</div>`).join('')}</div></article>`;
}
function docHTML(doc) {
  const cancel = doc.free_cancel_until && new Date(doc.free_cancel_until) > new Date();
  const rules = (doc.rules || []).filter((r) => cancel || !/^free cancel/i.test(r.label));
  return `<details class="doc-file"><summary><span class="doc-icon">${/flight/i.test(doc.kind || '') ? '🎫' : '📄'}</span><span class="doc-title">${esc(doc.title)}</span>
      ${isNum(doc.total_usd) ? `<b class="doc-paid">$${doc.total_usd.toLocaleString('en-US', { minimumFractionDigits: 2 })}</b>` : ''}${pill(doc.status)}</summary>
    <div class="doc-body">
      ${doc.note ? `<p>${esc(doc.note)}</p>` : ''}
      ${doc.passengers ? `<p><b>${doc.passengers.map(esc).join(', ')}</b>${doc.fare ? ` · ${esc(doc.fare)}` : ''}${doc.booked_on ? ` · booked ${fmtDate(doc.booked_on, false)}, ${doc.booked_on.slice(0, 4)}` : ''}</p>` : ''}
      ${rules.length ? `<table class="doc-rules"><tbody>${rules.map((r) => `<tr><th>${esc(r.label)}</th><td>${esc(r.value)}</td></tr>`).join('')}
        ${doc.baggage ? `<tr><th>Bags</th><td>${esc(doc.baggage)}</td></tr>` : ''}
        ${(doc.fare_breakdown || []).map((b) => `<tr><th>Price breakdown</th><td>$${b.fare.toLocaleString('en-US', { minimumFractionDigits: 2 })} fare + $${b.carrier_surcharges.toLocaleString('en-US', { minimumFractionDigits: 2 })} surcharges + $${b.taxes.toLocaleString('en-US', { minimumFractionDigits: 2 })} taxes</td></tr>`).join('')}</tbody></table>` : ''}
      ${(doc.warnings || []).map((w) => `<p class="note">⚠︎ ${esc(w)}</p>`).join('')}
      ${doc.reference_note ? `<p class="note">🔒 ${esc(doc.reference_note)}</p>` : ''}
      ${doc.manage_url ? `<p><a href="${esc(doc.manage_url)}" target="_blank" rel="noopener">Cathay Manage Booking ↗</a></p>` : ''}</div></details>`;
}
function renderFlights() {
  const docs = data.critical_docs || []; const all = passes();
  const home = all.filter((f) => f.to === data.travelers.home_airport); const shared = all.filter((f) => !home.includes(f));
  const between = (a, b) => {
    const h = (toUTC(b.depart_local, b.from) - toUTC(a.arrive_local, a.to)) / 3600e3; const nm = data.airports[a.to]?.name || a.to;
    return `<div class="gap">${h < 12 ? `⏳ ${hrs(h)} in ${esc(nm)}` : a.to === 'TPE' ? `🏝️ ${data.summary.nights.taiwan} nights in Taiwan` : `🌃 ${hrs(h)} in ${esc(nm)}`}</div>`;
  };
  const soon = docs.map((x) => x.free_cancel_until).filter((t) => t && new Date(t) > new Date()).sort()[0];
  const D = soon && new Date(soon);
  $('#view-flights').innerHTML = `
    <div class="sec-head"><h2>Flights</h2><p>All booked, all Cathay Pacific. Times are local to each airport.</p></div>
    ${D ? `<p class="deadline">⏰ Free to cancel until <b>${DOWS[D.getDay()]} ${MONTHS[D.getMonth()]} ${D.getDate()}, ${fmtClock(D.getHours(), D.getMinutes())}</b>. After that, fees apply.</p>` : ''}
    <div class="passes">${shared.map((f, i) => (i ? between(shared[i - 1], f) : '') + passHTML(f)).join('')}
      ${home.length && shared.length ? between(shared[shared.length - 1], home[0]) : ''}
      ${home.length > 1 ? '<h3 class="split">Two ways home</h3>' : ''}<div class="homes">${home.map(passHTML).join('')}</div></div>
    <div class="folder"><div class="folder-tab">📁 Critical Docs</div><div class="folder-body">${docs.map(docHTML).join('') || '<p class="note">Nothing filed yet.</p>'}</div></div>`;
}

/* ---------- to do ---------- */
function bkMeta(path) {
  return `<label class="f">Amount paid (USD)${txt(`${path}.cost_usd`, 'optional', 'number')}</label>
    <label class="f">Notes (this page is public: no confirmation codes)${area(`${path}.notes`, 'text', 2)}</label>`;
}
const WHEN = [['Now', /now|soon/i], ['This winter', /winter|booking/i], ['Spring', /spring/i], ['Closer to the trip', /./]];
function renderPlan() {
  const bk = bookings(); const nb = bk.filter((b) => b.status === 'booked').length;
  const items = data.open_items.map((it, i) => ({ ...it, i })); const done = items.filter((x) => x.status === 'done');
  const groups = WHEN.map(([k]) => [k, []]);
  items.filter((x) => x.status !== 'done').forEach((x) => { const g = WHEN.findIndex(([, re]) => re.test(x.when || '-')); groups[g < 0 ? 3 : g][1].push(x); });
  const li = (it) => `<li class="${it.status === 'done' ? 'done' : ''}">
      <input type="checkbox" id="chk-${it.i}" data-path="open_items.${it.i}.status" data-kind="checkbox" data-on="done" data-off="open" data-rerender="1" ${it.status === 'done' ? 'checked' : ''}>
      <div class="task"><label for="chk-${it.i}" class="task-text view-only">${esc(it.task)}</label><div class="edit-only">${txt(`open_items.${it.i}.task`)}${txt(`open_items.${it.i}.when`, 'when')}</div></div></li>`;
  const known = data.budget.filter((b) => isNum(b.low) || isNum(b.high)); const r0 = (v) => money(Math.round(v));
  const sumLow = known.reduce((a, b) => a + (b.low || 0), 0), sumHigh = known.reduce((a, b) => a + (b.high || 0), 0);
  $('#view-todo').innerHTML = `
    <div class="sec-head"><h2>To do</h2><p>${items.length - done.length} left. Ticks stay in your browser until you save them from the bar at the bottom.</p></div>
    <div class="todo-grid"><div>
      ${groups.filter(([, xs]) => xs.length).map(([k, xs], n) => `<div class="tgroup ${k === 'Now' ? 'hot' : ''}"><h3>${k}</h3><ul class="checklist">${xs.map(li).join('')}</ul></div>`).join('') || '<p class="empty">🎉 Everything is done.</p>'}
      <div class="edit-only"><button class="btn" type="button" id="add-item">+ Add a to-do</button></div>
      ${done.length ? `<details class="fold"><summary>Done (${done.length})</summary><ul class="checklist">${done.map(li).join('')}</ul></details>` : ''}
    </div><div>
      <div class="card"><h3>${nb} of ${bk.length} booked</h3><div class="ticks">${bk.map((b) => `<i class="${b.status === 'booked' ? 'on' : ''}"></i>`).join('')}</div>
        <div class="rows"><a class="row" href="#flights"><span>✈️ Flights</span>${pill(bk[0].status)}</a>
          ${data.stays.map((st, i) => `<a class="row" href="#stays" data-stay="${i}"><span>🛏️ ${esc(st.place)} <small>${fmtDate(st.check_in, false)}, ${st.nights} night${st.nights > 1 ? 's' : ''}</small></span>${pill(st.status)}</a>`).join('')}
          ${data.ground_transport.map((g, i) => `<div class="row"><span>${/rail|train/i.test(g.mode) ? '🚄' : '🚗'} ${esc(g.mode)} <small>${fmtDate(g.date, false)}, ${esc(g.from)} → ${esc(g.to)}</small>${g.notes ? `<small class="view-only gnote">${esc(g.notes)}</small>` : ''}</span><span class="view-only">${pill(g.status)}</span>
            <div class="edit-only">${sel(`ground_transport.${i}.status`, BOOKING_STATUSES)}${bkMeta(`ground_transport.${i}`)}</div></div>`).join('')}</div></div>
      <div class="card"><h3>Budget so far: ${r0(sumLow)} to ${r0(sumHigh)}</h3>
        <div class="rows">${data.budget.map((b, i) => `<div class="row"><span>${esc(b.item)}</span><span class="view-only amt">${isNum(b.low) ? (b.low === b.high ? r0(b.low) : `${r0(b.low)}–${r0(b.high)}`) + (b.status === 'booked' ? ' ✅' : '') : '<span class="unknown">not priced</span>'}</span>
          <div class="edit-only">${txt(`budget.${i}.low`, 'low', 'number')} ${txt(`budget.${i}.high`, 'high', 'number')} ${sel(`budget.${i}.status`, BUDGET_STATUSES)}</div></div>`).join('')}</div>
        <p class="note">Food, tickets and shopping aren't in here. Lodging is an estimate from Nov 2026.</p></div>
    </div></div>`;
}

/* ---------- tips ---------- */
function renderInfo() {
  const wxColor = { Taipei: 'taipei', Kaohsiung: 'south', Kenting: 'south' };
  const icon = (r) => (/typhoon/i.test(r) ? '🌀' : /heat/i.test(r) ? '☀️' : /connection/i.test(r) ? '⏰' : '🌙');
  $('#view-more').innerHTML = `
    <div class="sec-head"><h2>Good to know</h2><p>July is hot, wet, and the start of typhoon season.</p></div>
    <div class="wxgrid">${data.weather_july_averages.map((w) => `<div class="wxcard r-${wxColor[w.place] || 'east'}">
      <b>${esc(w.place)}</b><div class="temp">${isNum(w.high_f) ? `${w.high_f}°<small> / ${w.low_f}°F</small>` : '<small>temps unknown</small>'}</div><span>${esc(w.rain)}</span></div>`).join('')}</div>
    <div class="tips">${data.risks.map((r) => `<div><i>${icon(r.risk)}</i><p><b>${esc(r.risk)}</b> ${esc(r.detail)}</p></div>`).join('')}</div>
    <details class="fold"><summary>How we planned this (${data.constraints.length} rules)</summary><div class="fold-body"><ul>${data.constraints.map((c) => `<li>${esc(c)}</li>`).join('')}</ul><p>${esc(data.travelers.notes)}</p></div></details>
    ${data.alternatives_considered?.length ? `<details class="fold"><summary>Routes we didn't take</summary><div class="fold-body">${data.alternatives_considered.map((a) => `<p><b>${esc(a.option)}.</b> ${esc(a.detail)}</p>`).join('')}</div></details>` : ''}
    <details class="fold"><summary>Sources</summary><div class="fold-body"><ol class="sources">${data.sources.map((s) => `<li>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : esc(s.title)}</li>`).join('')}</ol><p class="note">${esc(data.meta.note_on_photos || '')}</p></div></details>`;
  $('#updated').textContent = data.meta.updated ? `Last saved ${fmtDate(data.meta.updated, false)}, ${data.meta.updated.slice(0, 4)}.` : '';
}

/* ---------- save bar ---------- */
function renderSaveBar() {
  const dirty = isDirty();
  $('#savebar').hidden = !dirty; document.body.classList.toggle('has-draft', dirty);
  if (dirty) { const n = countChanges(base, data); $('#change-count').textContent = `${n} unsaved change${n === 1 ? '' : 's'}`; }
  const w = $('#stale-warning'); w.hidden = !(dirty && draftStale);
  if (!w.hidden) w.innerHTML = '<b>Heads up:</b> the shared plan changed on GitHub after this draft started (maybe the other person saved). Pasting would overwrite their edits. Discard and redo yours, or download and merge by hand.';
}

function render({ keepMap = true } = {}) {
  document.body.classList.toggle('editing', editing);
  renderTop(); renderScrubber(); renderDayPanel(); renderAllDays(); renderStay(); renderPlaces(); renderFlights(); renderPlan(); renderInfo(); renderSaveBar();
  if (!keepMap) { drawMapLayers(); updateMap(false); }
}

/* ---------- events ---------- */
function onField(e) {
  const el = e.target.closest?.('[data-path]'); if (!el) return;
  const kind = el.dataset.kind; if (!editing && kind !== 'checkbox') return;
  let v;
  if (kind === 'number') { v = el.value.trim() === '' ? null : Number(el.value); if (Number.isNaN(v)) return; }
  else if (kind === 'lines') v = el.value.split('\n').map((s) => s.trim()).filter(Boolean);
  else if (kind === 'checkbox') v = el.checked ? el.dataset.on : el.dataset.off;
  else v = el.value;
  if (kind === 'text' && v === '' && /\.(hotel|confirmation)$/.test(el.dataset.path)) v = undefined;
  setPath(data, el.dataset.path, v);
  if (v === null && /\.cost_usd$/.test(el.dataset.path)) setPath(data, el.dataset.path, undefined);
  saveDraft();
  if (el.dataset.rerender && e.type === 'change') { const y = scrollY; render({ keepMap: !/days\.\d+\.region/.test(el.dataset.path) }); scrollTo(0, y); }
  else renderSaveBar();
}
document.addEventListener('input', onField);
document.addEventListener('change', (e) => {
  if (!e.target.dataset?.rerender) return;
  if (e.target.type === 'checkbox' && e.target.checked) { const r = e.target.getBoundingClientRect(); party(r.left + 10, r.top + 10); }
  onField(e);
});
function party(x, y) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  ['🏮', '🧋', '🥟', '🎉', '🍍', '🏮'].forEach((c, i) => {
    const s = document.createElement('span'); s.className = 'pop-emoji'; s.textContent = c; s.style.left = `${x}px`; s.style.top = `${y}px`; document.body.appendChild(s);
    const a = -Math.PI / 2 + (i - 2.5) * 0.42;
    s.animate([{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 1 }, { transform: `translate(${Math.cos(a) * 90}px, ${Math.sin(a) * 90}px) scale(1.2)`, opacity: 1, offset: 0.55 }, { transform: `translate(${Math.cos(a) * 120}px, 60px) scale(1)`, opacity: 0 }], { duration: 1000, easing: 'ease-out' }).onfinish = () => s.remove();
  });
}
// Wikimedia sometimes rate-limits a burst of photos: try once more, then hide the broken icon
document.addEventListener('error', (e) => {
  const im = e.target; if (im.tagName !== 'IMG' || im.closest('#map .leaflet-tile-pane')) return;
  if (im.dataset.retry) { im.style.visibility = 'hidden'; return; }
  im.dataset.retry = '1'; const src = im.src; setTimeout(() => { im.src = ''; im.src = src; }, 1500 + Math.random() * 2000);
}, true);
addEventListener('hashchange', () => showView(viewFromHash())); addEventListener('popstate', () => showView(viewFromHash()));

document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-goto]');
  if (g && g.dataset.goto !== '') { e.preventDefault(); togglePlay(false); map?.closePopup(); goto(+g.dataset.goto, { scroll: !!g.dataset.scroll }); return; }
  const ph = e.target.closest('[data-photo]'); if (ph) { photoIdx = +ph.dataset.photo; renderDayPanel(); return; }
  const sb = e.target.closest('[data-stay]'); if (sb) { stayIdx = +sb.dataset.stay; renderStay(); if (sb.tagName === 'A') { e.preventDefault(); openView('stays'); } return; }
  const f = e.target.closest('[data-filter]'); if (f) { placeFilter = f.dataset.filter; renderPlaces(); return; }
  if (e.target.id === 'add-item') { data.open_items.push({ task: 'New to-do', when: '', status: 'open' }); saveDraft(); render(); }
});
document.addEventListener('keydown', (e) => {
  if (view !== 'trip' || /input|textarea|select/i.test(document.activeElement?.tagName || '')) return;
  if (e.key === 'ArrowRight') { togglePlay(false); goto(dayIdx + 1); }
  else if (e.key === 'ArrowLeft') { togglePlay(false); goto(dayIdx - 1); }
});
$('#play').addEventListener('click', () => togglePlay());
$('#prev-day').addEventListener('click', () => { togglePlay(false); goto(dayIdx - 1); });
$('#next-day').addEventListener('click', () => { togglePlay(false); goto(dayIdx + 1); });
$('#edit-toggle').addEventListener('click', () => {
  editing = !editing; togglePlay(false);
  $('#edit-toggle').setAttribute('aria-pressed', String(editing)); $('#edit-toggle').textContent = editing ? '✓ Done editing' : '✎ Edit';
  const y = scrollY; render(); scrollTo(0, y);
});

function exportText() {
  const t = new Date(); const p = (n) => String(n).padStart(2, '0');
  data.meta.updated = `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`; saveDraft();
  return JSON.stringify(data, null, 2) + '\n';
}
$('#copy-json').addEventListener('click', async () => {
  const text = exportText(); const btn = $('#copy-json');
  try { await navigator.clipboard.writeText(text); } catch { const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch { /* */ } ta.remove(); }
  btn.textContent = 'Copied ✓'; setTimeout(() => (btn.textContent = 'Copy data.json'), 2000); renderSaveBar();
});
$('#open-editor').href = EDITOR_URL;
$('#download-json').addEventListener('click', () => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([exportText()], { type: 'application/json' })); a.download = 'trip.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#discard').addEventListener('click', () => {
  if (!confirm('Throw away the changes in this browser?')) return;
  data = clone(base); draftStale = false; saveDraft(); render({ keepMap: false });
});

/* ---------- start ---------- */
(async function init() {
  try {
    const res = await fetch(DATA_URL + '?t=' + Date.now(), { cache: 'no-store' });
    baseText = await res.text(); base = JSON.parse(baseText);
  } catch (err) {
    document.querySelector('main').innerHTML = `<p class="warn">Couldn't load <a href="${DATA_URL}">${DATA_URL}</a>: ${esc(err.message)}. If you just edited it on GitHub, check it's still valid JSON.</p>`;
    return;
  }
  const draft = loadDraft();
  if (draft?.data) { data = draft.data; if (!isDirty()) saveDraft(); else draftStale = draft.baseText !== baseText; } else data = clone(base);
  // open on today's trip day if mid-trip, else on the first day in Taiwan
  const t = new Date(); const iso = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const ti = data.days.findIndex((d) => d.date === iso);
  dayIdx = ti >= 0 ? ti : Math.max(0, data.days.findIndex((d) => d.region !== 'transit'));
  render(); showView(viewFromHash());
  initMap(); updateMap(false); centerChip();
})();
