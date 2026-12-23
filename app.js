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

/* ---------- hero ---------- */
function renderHero() {
  const s = data.summary;
  document.title = `${data.meta.title} · dashboard`;
  $('#title').textContent = data.meta.title;
  const days = Math.ceil((parseDate(s.depart) - new Date()) / 86400000);
  $('#countdown').textContent = days > 0 ? `${days} days to go` : days > -s.total_days ? `Day ${1 - days} of ${s.total_days}` : 'Trip done';
  $('#status-line').innerHTML = `<span class="view-only">⚠︎ ${esc(data.meta.status)}</span><span class="edit-only">${area('meta.status', 'text', 2)}</span>`;

  const seen = new Set();
  $('#hero-strip').innerHTML = data.stays.filter((st) => !seen.has(st.place_id) && seen.add(st.place_id)).map((st) => {
    const p = placeById(st.place_id) || {};
    const nights = data.stays.filter((x) => x.place_id === st.place_id).reduce((a, x) => a + x.nights, 0);
    const di = data.days.findIndex((d) => d.date === st.check_in);
    return `<button class="hero-panel" data-goto="${di}" data-scroll="1" type="button" aria-label="Jump to ${esc(st.place)}">
      ${p.photo ? `<img src="${esc(p.photo)}" alt="">` : ''}<span class="band r-${p.region}"></span>
      <span class="lbl">${esc(st.place)}<small>${nights} night${nights > 1 ? 's' : ''}</small></span></button>`;
  }).join('');

  const bk = bookings(); const nb = bk.filter((b) => b.status === 'booked').length; const paid = s.flight_paid_usd;
  $('#hero-stats').innerHTML = [
    `<div class="stat"><b>${fmtDate(s.depart, false)} – ${fmtDate(s.return, false)}</b>${s.total_days} days</div>`,
    `<div class="stat"><b>${s.nights.taiwan} nights</b>in Taiwan, ${s.hotel_bases} bases${s.nights.hong_kong ? ` + ${s.nights.hong_kong} in Hong Kong` : ''}</div>`,
    `<div class="stat"><b>${data.travelers.count} of us</b>${data.travelers.adults} adults + kids ${(data.travelers.children_ages || []).join(', ') || data.travelers.children}</div>`,
    isNum(paid) ? `<div class="stat"><b>${money(paid)}</b>flights, booked</div>`
      : `<div class="stat est"><b>~${money(s.flight_estimate_total_usd)}</b>flights, estimate only</div>`,
    `<div class="stat"><b>${nb} / ${bk.length}</b>booked</div>`,
  ].join('');
}

/* ---------- scrubber ---------- */
function renderScrubber() {
  const days = data.days;
  const segs = data.stays.map((st) => {
    const a = days.findIndex((d) => d.date === st.check_in); if (a < 0) return '';
    const p = placeById(st.place_id) || {};
    return `<button class="base-seg r-${p.region || 'transit'}" style="grid-column:${a + 1} / span ${st.nights}" data-goto="${a}" type="button" title="${esc(st.place)}, ${st.nights} nights">🛏 ${esc(st.place)} · ${st.nights}n</button>`;
  }).join('');
  const chips = days.map((d, i) => {
    const dt = parseDate(d.date);
    const t = (d.travel || []).filter((x) => x.mode !== 'layover');
    const h = t.reduce((a, x) => a + (x.hours || 0), 0);
    const opt = t.length && t.every((x) => x.optional);
    const bar = h > 6 ? '<i class="big">✈️</i>' : h ? `<i class="${opt ? 'opt' : ''}" style="height:${Math.max(3, (h / 6) * 20)}px"></i>` : '';
    return `<button class="chip r-${d.region} ${i === dayIdx ? 'active' : ''}" style="grid-column:${i + 1}" data-goto="${i}" type="button"
      title="${esc(d.place)}${h ? ` · ${hrs(h)} on the move` : ''}"><span class="dow">${DOWS[dt.getDay()]}</span><span class="num">${dt.getDate()}</span><span class="bar">${bar}</span></button>`;
  }).join('');
  $('#scrubber').innerHTML = `<div class="scrub-grid" style="grid-template-columns: repeat(${days.length}, minmax(46px, 1fr))">${segs}${chips}</div>
    <div class="scrub-legend">${Object.entries(REGION_LABEL).map(([k, v]) => `<span><i class="r-${k}"></i>${v}</span>`).join('')}
      <span>white bar = hours on the move (✈️ long-haul, striped = optional)</span><span>← → keys step days</span></div>`;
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
  const pls = (d.places || []).map(placeById).filter((p) => p && p.photo);
  if (photoIdx >= pls.length) photoIdx = 0;
  const p = pls[photoIdx];
  const stay = stayOn(d.date); const bp = stay && placeById(stay.place_id); const w = weatherFor(bp);
  // a transit day shows the journey whose legs touch it or the next day
  const near = (iso) => [d.date, data.days[i + 1]?.date].includes(iso.slice(0, 10));
  const js = d.region === 'transit' ? journeys().filter((legs) => legs.some((l) => near(l.depart_local))).slice(0, 1) : [];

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
        <p class="overnight">🛏 ${esc(d.overnight)}${stay ? ` · night ${data.days.filter((x) => x.date >= stay.check_in && x.date <= d.date).length} of ${stay.nights}` : ''}${pickOf(stay) ? ` · <a href="#stay" data-stay="${data.stays.indexOf(stay)}">${pickOf(stay).status === 'booked' ? '✅' : '⭐'} ${esc(pickOf(stay).name)}</a>` : ''}</p>
        ${(d.travel || []).length ? `<div class="move">${d.travel.map((t) => `<span class="mv ${t.optional ? 'opt' : ''}">${MODE_ICON[t.mode] || '•'} ${isNum(t.hours) ? hrs(t.hours) + ' · ' : ''}${esc(t.label)}${t.optional ? ' (optional)' : ''}</span>`).join('')}</div>` : ''}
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
  $('#map-legend').innerHTML = '<span class="lg-car">drive</span><span class="lg-rail">train</span><span class="lg-flight">flight</span><span class="lg-none">🧳 = where we are · lines approximate · click map, then scroll to zoom · Satellite view top right</span>';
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
      <div class="note">${dv.map((k) => `<a href="#player" data-goto="${k}">Day ${k + 1}</a>`).join(', ')}${p.coords_approx ? ' · pin approximate' : ''}</div>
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
  const sc = $('#scrubber'); const a = sc.querySelector('.chip.active');
  if (a) sc.scrollTo({ left: a.offsetLeft - sc.clientWidth / 2 + a.clientWidth / 2, behavior: 'smooth' });
  if (scroll) $('#player').scrollIntoView({ behavior: 'smooth' });
}
function togglePlay(force) {
  const on = force ?? !playTimer;
  clearInterval(playTimer); playTimer = null;
  if (on) {
    if (dayIdx >= data.days.length - 1) goto(0); else goto(dayIdx + 1);
    playTimer = setInterval(() => { if (dayIdx >= data.days.length - 1) return togglePlay(false); goto(dayIdx + 1); }, 3400);
  }
  $('#play').textContent = playTimer ? '❚❚ Pause' : '▶ Play';
}

function renderAllDays() {
  $('#alldays-body').innerHTML = `<div class="daylist">${data.days.map((d, i) => `<button class="dl" data-goto="${i}" data-scroll="1" type="button">
    <span class="sw r-${d.region}"></span><span><b>${fmtDate(d.date)} · ${esc(d.place)}</b><small>${(d.plan || []).map(esc).join(' · ')}</small></span></button>`).join('')}</div>`;
}


/* ---------- where to stay ---------- */
function renderStay() {
  const stays = data.stays; if (stayIdx >= stays.length) stayIdx = 0;
  const st = stays[stayIdx]; const p = placeById(st.place_id) || {};
  const lb = data.summary.lodging_budget_per_night_usd || {};
  const opts = (st.lodging_options || []).map((o, k) => ({ ...o, k, pn: isNum(o.price_total_usd) && o.price_nights ? Math.round(o.price_total_usd / o.price_nights) : null }));
  const band = (pn) => (!isNum(pn) ? 'unknown' : isNum(lb.preferred) && pn <= lb.preferred ? 'ok' : isNum(lb.max) && pn <= lb.max ? 'mid' : 'hi');
  const maxPN = Math.max(lb.max || 0, ...opts.map((o) => o.pn || 0)) * 1.08 || 1;
  const rank = { booked: 0, favorite: 1, option: 2, fallback: 3, 'ruled out': 4 };
  const sorted = [...opts].sort((a, b) => (rank[a.status] ?? 5) - (rank[b.status] ?? 5));
  const chart = opts.some((o) => o.pn) ? `<div class="pchart card">
      <div class="pc-title">Price per night <span class="note">(listed estimate ÷ nights; fees paid at the hotel, like extra beds, not included)</span></div>
      ${sorted.map((o) => `<div class="pc-row"><span class="pc-name">${o.status === 'favorite' ? '⭐ ' : o.status === 'booked' ? '✅ ' : ''}${esc(o.name)}</span>
        <span class="pc-track">${isNum(o.pn) ? `<i class="pc-bar b-${band(o.pn)}" style="width:${(o.pn / maxPN) * 100}%"></i><b>$${o.pn}</b>` : '<span class="unknown">unknown</span>'}</span></div>`).join('')}
      <div class="pc-row pc-axis"><span></span><span class="pc-track">
        ${isNum(lb.preferred) ? `<em style="left:${(lb.preferred / maxPN) * 100}%">$${lb.preferred} preferred</em>` : ''}
        ${isNum(lb.max) ? `<em class="mx" style="left:${(lb.max / maxPN) * 100}%">$${lb.max} max</em>` : ''}</span></div></div>` : '';
  const cards = sorted.map((o) => `<article class="lcard ${o.status === 'favorite' || o.status === 'booked' ? 'fav' : ''} ${o.status === 'ruled out' ? 'out' : ''}">
      <div class="lc-top"><span class="plat ${slug(o.platform)}">${esc(o.platform || '')}</span><span class="view-only">${pill(o.status)}</span>
        <span class="edit-only">${sel(`stays.${stayIdx}.lodging_options.${o.k}.status`, OPTION_STATUSES)}</span></div>
      <h3>${o.status === 'favorite' ? '⭐ ' : ''}${esc(o.name)}</h3>
      <div class="lc-price"><b>${isNum(o.price_total_usd) ? `~$${o.price_total_usd.toLocaleString('en-US')}` : '<span class="unknown">price unknown</span>'}</b>
        ${o.price_nights ? `<span class="note">for ${o.price_nights} night${o.price_nights > 1 ? 's' : ''}</span>` : ''}
        ${isNum(o.pn) ? `<span class="pn b-${band(o.pn)}">≈$${o.pn}/night</span>` : ''}</div>
      <ul class="lc-facts">
        ${o.rating ? `<li>★ ${esc(o.rating)}</li>` : ''}
        ${o.beds ? `<li>🛏 ${esc(o.beds)}</li>` : ''}
        <li>${o.pool ? '🏊 Pool' : '<span class="muted">No pool</span>'}</li></ul>
      ${o.notes ? `<p class="lc-notes">${esc(o.notes)}</p>` : ''}
      ${o.url ? `<a class="btn lc-go" href="${esc(o.url)}" target="_blank" rel="noopener">Open on ${esc(o.platform || 'site')} ↗</a>` : ''}
    </article>`).join('');
  $('#stay').innerHTML = `
    <div class="sec-head"><div><h2>Where to stay</h2><p>Shortlist per base. Prices are estimates from ${fmtDate(data.meta.prepared, false)}, ${data.meta.prepared.slice(0, 4)} searches, not quotes. ⭐ = current favorite.</p></div>
      <div class="filters">${stays.map((s, i) => { const pk = pickOf(s); return `<button class="filt ${i === stayIdx ? 'on' : ''}" data-stay="${i}" type="button">${esc(s.place)} · ${s.nights}n${pk ? (pk.status === 'booked' ? ' ✅' : ' ⭐') : ''}</button>`; }).join('')}</div></div>
    <div class="stay-head card">
      ${p.photo ? `<img src="${esc(p.photo)}" alt="">` : ''}
      <div><div class="dp-kicker">${fmtDate(st.check_in)} → ${fmtDate(st.check_out)} · ${st.nights} night${st.nights > 1 ? 's' : ''} ${pill(st.status)}</div>
        <h3>${esc(st.place)}</h3><p class="note">${esc(st.notes || '')}</p></div></div>
    ${opts.length ? `${chart}<div class="lgrid">${cards}</div>` : '<p class="note card">No options listed yet for this stay.</p>'}`;
}

function natureHTML() {
  const nh = data.nature_highlights || []; if (!nh.length) return '';
  return `<div class="nature">${nh.map((n) => {
    const p = placeById(n.place_id); const di = n.day ? data.days.findIndex((d) => d.date === n.day.slice(0, 10)) : -1;
    return `<div class="ncard">${p?.photo ? `<img src="${esc(p.photo)}" alt="" loading="lazy">` : ''}<div class="nb">
      <div class="nt"><b>🌿 ${esc(n.name)}</b>${pill(n.status)}</div><div class="note">${esc(n.near)}${di >= 0 ? ` · <a href="#player" data-goto="${di}" data-scroll="1">Day ${di + 1}</a>` : ''}</div>
      <div class="nd">${esc(n.detail)}</div></div></div>`;
  }).join('')}</div>`;
}

/* ---------- places ---------- */
function renderPlaces() {
  const groups = [['all', 'All'], ['hongkong', 'Hong Kong'], ['taipei', 'Taipei'], ['south', 'South'], ['east', 'East coast'], ['transit', 'Getting there']];
  const list = (data.places || []).filter((p) => placeFilter === 'all' || p.region === placeFilter);
  $('#places').innerHTML = `
    <div class="sec-head"><div><h2>Places</h2><p>Photos to picture it, videos to feel it. Tap a photo or day to fly there on the map.</p></div>
      <div class="filters">${groups.map(([k, v]) => `<button class="filt ${placeFilter === k ? 'on' : ''}" data-filter="${k}" type="button">${v}</button>`).join('')}</div></div>
    ${placeFilter === 'all' ? natureHTML() : ''}
    <div class="pgrid">${list.map((p) => {
      const dv = daysWith(p.id);
      return `<article class="pcard"><div class="ph" data-goto="${dv[0] ?? ''}" data-scroll="1">${p.photo ? `<img src="${esc(p.photo)}" alt="${esc(p.name)}" loading="lazy">` : ''}
          <span class="band r-${p.region}">${REGION_LABEL[p.region] || ''}</span><div class="nm">${esc(p.name)}</div></div>
        <div class="pb"><div class="days">${dv.map((k) => `<button class="daytag" data-goto="${k}" data-scroll="1" type="button">Day ${k + 1} · ${fmtDate(data.days[k].date)}</button>`).join('')}</div>
          <div class="links">${placeLinks(p)}</div>
          <div class="credit">${esc(p.photo_caption || '')}${p.photo_caption ? ' · ' : ''}<a href="${esc(p.photo_page)}" target="_blank" rel="noopener">photo credit</a></div></div></article>`;
    }).join('')}</div>`;
}

/* ---------- plan (book & do) ---------- */
function bkMeta(item, path) {
  const v = []; if (item.hotel) v.push(`<b>${esc(item.hotel)}</b>`); if (item.confirmation) v.push(`Conf. <b>${esc(item.confirmation)}</b>`); if (isNum(item.cost_usd)) v.push(`Paid <b>${money(item.cost_usd)}</b>`);
  return `${v.length ? `<div class="x view-only">${v.join(' · ')}</div>` : ''}
    <div class="edit-only">${path.startsWith('stays') ? `<label class="f">Hotel${txt(`${path}.hotel`, 'optional')}</label>` : ''}
      <label class="f">Confirmation #${txt(`${path}.confirmation`, 'optional')}</label><label class="f">Amount paid (USD)${txt(`${path}.cost_usd`, 'optional', 'number')}</label>
      <label class="f">Notes${area(`${path}.notes`, 'text', 2)}</label></div>`;
}
function renderPlan() {
  const s = data.summary; const bk = bookings(); const nb = bk.filter((b) => b.status === 'booked').length;
  const C = 2 * Math.PI * 44; const frac = bk.length ? nb / bk.length : 0;
  const items = data.open_items.map((it, i) => ({ ...it, i }));
  const open = items.filter((x) => x.status !== 'done');
  const paid = s.flight_paid_usd; const est = s.flight_estimate_total_usd; const budget = s.flight_budget_usd;
  const low = (data.budget.find((b) => /flight/i.test(b.item)) || {}).low;
  const shown = isNum(paid) ? paid : est; const pct = (v) => Math.min(100, (v / Math.max(budget, shown || 0)) * 100);
  const known = data.budget.filter((b) => isNum(b.low) || isNum(b.high));
  const sumLow = known.reduce((a, b) => a + (b.low || 0), 0), sumHigh = known.reduce((a, b) => a + (b.high || 0), 0);

  const stayRows = data.stays.map((st, i) => { const p = placeById(st.place_id) || {}; return `<div class="row"><span class="dot r-${p.region}"></span>
    <div><div class="t">${esc(st.place)} <span class="s">· ${st.nights} night${st.nights > 1 ? 's' : ''} · ${fmtDate(st.check_in)} → ${fmtDate(st.check_out)}</span></div>
      <div class="x view-only">${pickOf(st) ? `${pickOf(st).status === 'booked' ? '✅' : '⭐'} <b>${esc(pickOf(st).name)}</b> · ` : ''}${esc(st.notes)} ${(st.lodging_options || []).length ? `<a href="#stay" data-stay="${i}">${st.lodging_options.length} option${st.lodging_options.length > 1 ? 's' : ''} →</a>` : ''}</div>${bkMeta(st, `stays.${i}`)}</div>
    <div><span class="view-only">${pill(st.status)}</span><span class="edit-only">${sel(`stays.${i}.status`, BOOKING_STATUSES)}</span></div></div>`; }).join('');
  const groundRows = data.ground_transport.map((g, i) => `<div class="row"><span class="dot r-${data.days.find((d) => d.date === g.date)?.region}"></span>
    <div><div class="t">${/rail|train/i.test(g.mode) ? '🚄' : '🚗'} ${esc(g.mode)} <span class="s">· ${esc(g.from)} → ${esc(g.to)} · ${fmtDate(g.date)}</span></div>
      <div class="x view-only">${esc(g.duration)}${g.notes ? ` · ${esc(g.notes)}` : ''}</div>${bkMeta(g, `ground_transport.${i}`)}</div>
    <div><span class="view-only">${pill(g.status)}</span><span class="edit-only">${sel(`ground_transport.${i}.status`, BOOKING_STATUSES)}</span></div></div>`).join('');

  $('#plan').innerHTML = `
    <div class="sec-head"><div><h2>Book &amp; do</h2><p>Prices marked <span class="pill s-estimate">estimate</span> are search results, not quotes. Flight times are local to each airport.</p></div></div>
    <div class="card plan-top">
      <div class="ring"><svg width="104" height="104" viewBox="0 0 104 104"><circle cx="52" cy="52" r="44" fill="none" stroke="var(--line)" stroke-width="10"/>
        <circle cx="52" cy="52" r="44" fill="none" stroke="var(--booked-fg)" stroke-width="10" stroke-linecap="round" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - frac)}"/></svg>
        <div class="lbl"><span>${nb}/${bk.length}<small>booked</small></span></div></div>
      <div class="nextup"><h3>Next up</h3><ol>${open.slice(0, 3).map((x) => `<li>${esc(x.task)} <span class="when ${/now/i.test(x.when) ? 'now' : ''}">${esc(x.when)}</span></li>`).join('') || '<li>Everything is done 🎉</li>'}</ol></div>
    </div>
    <div class="plan-grid">
      <div class="card span2">
        <div class="ghead"><h3>✈️ Flights · ${esc(data.flights[0]?.airline || '')}</h3>
          <span><span class="view-only">${pill(bk[0].status)}</span><span class="edit-only">${sel('flights.*.status', BOOKING_STATUSES)}</span></span></div>
        <div class="price">${isNum(paid) ? `<span class="big">${money(paid)}</span> paid` : `<span class="big est">~${money(est)}</span><span class="note">for ${data.travelers.count}, Google Flights estimate, not a quote</span>`}</div>
        <div class="meter"><div class="meter-fill ${isNum(paid) ? 'paid' : ''}" style="width:${pct(shown)}%"></div>
          ${!isNum(paid) && isNum(low) && low < shown ? `<div class="meter-mark" title="Lowest third-party estimate" style="left:${pct(low)}%"></div>` : ''}</div>
        <div class="meter-labels"><span>${isNum(paid) ? 'Paid' : `${Math.round((shown / budget) * 100)}% of the ~${money(budget)} budget${isNum(low) && low < shown ? ` · line = lowest third-party ~${money(low)}` : ''}`}</span><span>${money(budget)}</span></div>
        <div class="plan-grid" style="margin-top:14px">${journeys().map((j) => `<div>${journeyHTML(j)}</div>`).join('')}</div>
        <div class="x view-only">${data.flights[0]?.confirmation ? `Conf. <b>${esc(data.flights[0].confirmation)}</b>` : ''}</div>
        <div class="edit-only"><label class="f">Confirmation # (all legs)${txt('flights.*.confirmation', 'optional')}</label>
          <label class="f">Amount paid for flights (USD)${txt('summary.flight_paid_usd', 'leave empty until booked', 'number')}</label>
          <label class="f">Flight budget${txt('summary.flight_budget_usd', '', 'number')}</label></div>
        <details class="mini"><summary>Leg details and fare notes</summary><div class="table-wrap"><table>
          <thead><tr><th>Leg</th><th>Route</th><th>Departs (local)</th><th>Arrives (local)</th><th>Note</th></tr></thead>
          <tbody>${data.flights.map((l) => `<tr><td>${l.leg}</td><td><b>${esc(l.from)} → ${esc(l.to)}</b><div class="note">${esc(l.duration)}${l.stops === 0 ? ', nonstop' : ''}</div></td>
            <td>${fmtDate(l.depart_local)}, ${fmtTime(l.depart_local)}</td><td>${fmtDate(l.arrive_local)}, ${fmtTime(l.arrive_local)}</td><td class="note">${esc(l.note)}</td></tr>`).join('')}</tbody></table></div>
          <p class="note">${esc(s.flight_estimate_note)}</p>
          ${s.fare_options.map((o) => `<p class="note">${esc(o.fare)}: ~${money(o.total_usd)}; ${esc(o.bags)}; refunds: ${esc(o.refund)}; changes: ${esc(o.changes)}</p>`).join('')}
          ${s.fare_note ? `<p class="note">${esc(s.fare_note)}</p>` : ''}</details>
      </div>
      <div class="card"><div class="ghead"><h3>🛏 Stays · ${data.stays.reduce((a, x) => a + x.nights, 0)} nights</h3></div><div class="rows">${stayRows}</div></div>
      <div class="card"><div class="ghead"><h3>🚆 Getting around</h3></div><div class="rows">${groundRows}</div>
        <div class="ghead" style="margin-top:16px"><h3>💰 Budget</h3><span class="note">Known: ${money(sumLow)}–${money(sumHigh)}${data.budget.length - known.length ? ` + ${data.budget.length - known.length} unknown` : ''}</span></div>
        <details class="mini" ${editing ? 'open' : ''}><summary>Budget lines</summary><div class="table-wrap"><table><thead><tr><th>Item</th><th class="num">Low</th><th class="num">High</th><th>Status</th></tr></thead>
          <tbody>${data.budget.map((b, i) => `<tr><td>${esc(b.item)}</td>
            <td class="num"><span class="view-only">${money(b.low)}</span><span class="edit-only">${txt(`budget.${i}.low`, 'unknown', 'number')}</span></td>
            <td class="num"><span class="view-only">${money(b.high)}</span><span class="edit-only">${txt(`budget.${i}.high`, 'unknown', 'number')}</span></td>
            <td><span class="view-only">${pill(b.status)}</span><span class="edit-only">${sel(`budget.${i}.status`, BUDGET_STATUSES)}</span></td></tr>`).join('')}</tbody></table></div>
          <p class="note">Empty means unknown, not zero.</p></details></div>
      <div class="card span2"><div class="ghead"><h3>✅ Checklist</h3><span class="note">${items.length - open.length} of ${items.length} done · ticking saves to your draft</span></div>
        <ul class="checklist">${[...open, ...items.filter((x) => x.status === 'done')].map((it) => `<li class="${it.status === 'done' ? 'done' : ''}">
          <input type="checkbox" id="chk-${it.i}" data-path="open_items.${it.i}.status" data-kind="checkbox" data-on="done" data-off="open" data-rerender="1" ${it.status === 'done' ? 'checked' : ''}>
          <div class="task"><label for="chk-${it.i}" class="task-text view-only">${esc(it.task)}</label><div class="edit-only">${txt(`open_items.${it.i}.task`)}</div></div>
          <span class="when view-only ${/now/i.test(it.when) ? 'now' : ''}">${esc(it.when)}</span><span class="edit-only">${txt(`open_items.${it.i}.when`, 'when')}</span></li>`).join('')}</ul>
        <div class="edit-only" style="margin-top:10px"><button class="btn" type="button" id="add-item">+ Add a to-do</button></div></div>
    </div>`;
}

/* ---------- critical docs ---------- */
function docFlightHTML(f) {
  return `<div class="doc-flight">
    <div class="df-num">${esc(f.flight)}</div>
    <div class="df-route"><b>${esc(f.from)}</b> ${fmtTime(f.depart_local)} <span class="note">${fmtDate(f.depart_local)}</span>
      <span class="df-arrow">→</span> <b>${esc(f.to)}</b> ${fmtTime(f.arrive_local)} <span class="note">${fmtDate(f.arrive_local)}</span></div>
    <div class="df-meta note">${[f.duration, f.aircraft, f.from_terminal ? `${f.from_terminal} → ${f.to_terminal}` : ''].filter(Boolean).map(esc).join(' · ')}</div>
    <div class="df-seat">${f.seats ? `💺 ${esc(f.seats)}` : '<span class="unknown">no seats yet</span>'}</div>
  </div>`;
}
function docHTML(doc, i) {
  const body = doc.flights ? `
      ${doc.reference_note ? `<p class="doc-lock">🔒 ${esc(doc.reference_note)}</p>` : ''}
      <div class="doc-facts">
        ${doc.passengers ? `<div><span class="note">Passengers</span><b>${doc.passengers.map(esc).join(', ')}</b></div>` : ''}
        ${doc.fare ? `<div><span class="note">Fare</span><b>${esc(doc.fare)}</b></div>` : ''}
        ${isNum(doc.total_usd) ? `<div><span class="note">Paid</span><b>$${doc.total_usd.toLocaleString('en-US', { minimumFractionDigits: 2 })}</b></div>` : ''}
        ${doc.booked_on ? `<div><span class="note">Booked</span><b>${fmtDate(doc.booked_on, false)}, ${doc.booked_on.slice(0, 4)}</b></div>` : ''}
      </div>
      <div class="doc-flights">${doc.flights.map(docFlightHTML).join('')}</div>
      ${doc.seats_note ? `<p class="note">💺 ${esc(doc.seats_note)}</p>` : ''}
      ${doc.baggage ? `<p class="note">🧳 ${esc(doc.baggage)}</p>` : ''}
      ${doc.rules?.length ? `<div class="table-wrap"><table class="doc-rules"><tbody>${doc.rules.map((r) => `<tr><th>${esc(r.label)}</th><td>${esc(r.value)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${doc.fare_breakdown?.length ? `<details class="mini"><summary>Fare breakdown</summary><div class="table-wrap"><table><thead><tr><th>Who</th><th class="num">Fare</th><th class="num">Carrier surcharges</th><th class="num">Taxes &amp; fees</th></tr></thead><tbody>
        ${doc.fare_breakdown.map((b) => `<tr><td>${esc(b.who)}</td><td class="num">$${b.fare.toFixed(2)}</td><td class="num">$${b.carrier_surcharges.toFixed(2)}</td><td class="num">$${b.taxes.toFixed(2)}</td></tr>`).join('')}</tbody></table></div></details>` : ''}
      ${(doc.warnings || []).map((w) => `<p class="note">⚠︎ ${esc(w)}</p>`).join('')}
      <p class="note">${doc.manage_url ? `<a href="${esc(doc.manage_url)}" target="_blank" rel="noopener">Cathay Manage Booking ↗</a> · ` : ''}Source: ${esc(doc.source || '')}</p>`
    : `<p class="note">${esc(doc.note || '')}</p>`;
  return `<details class="doc-file" ${i === 0 ? 'open' : ''}>
    <summary><span class="doc-icon">${/flight/i.test(doc.kind || '') ? '✈️' : '📄'}</span><span class="doc-title">${esc(doc.title)}</span>${pill(doc.status)}</summary>
    <div class="doc-body">${body}</div></details>`;
}
function renderDocs() {
  const docs = data.critical_docs || [];
  $('#docs').innerHTML = `
    <div class="sec-head"><div><h2>📁 Critical Docs</h2><p>Bookings and confirmations, copied from our emails. Times are local to each airport.</p></div></div>
    <div class="folder"><div class="folder-tab">Critical Docs · ${docs.length} item${docs.length === 1 ? '' : 's'}</div>
      <div class="folder-body">${docs.map(docHTML).join('') || '<p class="note">Nothing filed yet.</p>'}</div></div>`;
}

/* ---------- info ---------- */
function renderInfo() {
  const wxColor = { Taipei: 'taipei', Kaohsiung: 'south', Kenting: 'south' };
  $('#info').innerHTML = `
    <div class="sec-head"><div><h2>Good to know</h2><p>July is hot and wet, and it's the start of typhoon season.</p></div></div>
    <div class="wxgrid">${data.weather_july_averages.map((w) => `<div class="wxcard r-${wxColor[w.place] || 'east'}">
      <div class="t">${esc(w.place)}</div><div class="temp">${isNum(w.high_f) ? `${w.high_f}° <small style="font-size:16px;opacity:.8">/ ${w.low_f}°F</small>` : '<small style="font-size:16px">temps unknown</small>'}</div>
      <div class="r">${esc(w.rain)}</div></div>`).join('')}</div>
    <div class="riskgrid">${data.risks.map((r) => `<div class="card risk"><b>${/typhoon/i.test(r.risk) ? '🌀' : /heat/i.test(r.risk) ? '☀️' : '🌙'} ${esc(r.risk)}</b><span>${esc(r.detail)}</span></div>`).join('')}</div>
    <div class="folds">
      <details class="fold"><summary>The rules this plan was built around (${data.constraints.length})</summary><div class="fold-body"><ul>${data.constraints.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div></details>
      ${data.alternatives_considered?.length ? `<details class="fold"><summary>Alternatives we dropped</summary><div class="fold-body">${data.alternatives_considered.map((a) => `<p><b>${esc(a.option)}.</b> ${esc(a.detail)}</p>`).join('')}</div></details>` : ''}
      <details class="fold"><summary>Travelers</summary><div class="fold-body"><p>${data.travelers.adults} adults, ${data.travelers.children} kids. ${esc(data.travelers.notes)} Home airport ${esc(data.travelers.home_airport)}.</p></div></details>
      <details class="fold"><summary>Sources (${data.sources.length})</summary><div class="fold-body"><ol class="sources">${data.sources.map((s) => `<li>${s.url ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>` : `${esc(s.title)} <span class="note">(no link)</span>`}</li>`).join('')}</ol></div></details>
    </div>`;
  $('#photo-note').textContent = data.meta.note_on_photos || '';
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
  renderHero(); renderScrubber(); renderDayPanel(); renderAllDays(); renderStay(); renderPlaces(); renderDocs(); renderPlan(); renderInfo(); renderSaveBar();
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
document.addEventListener('change', (e) => { if (e.target.dataset?.rerender) onField(e); });

document.addEventListener('click', (e) => {
  const g = e.target.closest('[data-goto]');
  if (g && g.dataset.goto !== '') { e.preventDefault(); togglePlay(false); map?.closePopup(); goto(+g.dataset.goto, { scroll: !!g.dataset.scroll }); return; }
  const ph = e.target.closest('[data-photo]'); if (ph) { photoIdx = +ph.dataset.photo; renderDayPanel(); return; }
  const sb = e.target.closest('[data-stay]'); if (sb) { stayIdx = +sb.dataset.stay; renderStay(); if (sb.tagName === 'A') { e.preventDefault(); $('#stay').scrollIntoView({ behavior: 'smooth' }); } return; }
  const f = e.target.closest('[data-filter]'); if (f) { placeFilter = f.dataset.filter; renderPlaces(); return; }
  if (e.target.id === 'add-item') { data.open_items.push({ task: 'New to-do', when: '', status: 'open' }); saveDraft(); render(); }
});
document.addEventListener('keydown', (e) => {
  if (/input|textarea|select/i.test(document.activeElement?.tagName || '')) return;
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
  render();
  initMap(); updateMap(false);
})();
