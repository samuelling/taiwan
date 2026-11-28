/* Taiwan 2027 trip dashboard.
   All content comes from data/trip.json. This file only renders it, and in edit
   mode writes changes into an in-browser draft that you then commit to GitHub. */

const DATA_URL = 'data/trip.json';
const REPO = 'samuelling/taiwan';
const EDITOR_URL = `https://github.com/${REPO}/edit/main/data/trip.json`;
const DRAFT_KEY = 'taiwan-trip-draft-v1';
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const DOWS = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const BOOKING_STATUSES = ['estimate', 'to book', 'booked'];
const BUDGET_STATUSES = ['unknown', 'estimate', 'booked'];
const REGION_LABEL = { taipei: 'Taipei', south: 'South', east: 'East coast', transit: 'Travel' };

let baseText = '';
let base = null;
let data = null;
let editing = false;
let draftStale = false;

/* ---------- helpers ---------- */
const $ = (sel) => document.querySelector(sel);
const clone = (o) => JSON.parse(JSON.stringify(o));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isNum = (v) => typeof v === 'number' && !Number.isNaN(v);
const money = (v) => (isNum(v) ? '$' + v.toLocaleString('en-US') : '<span class="unknown">unknown</span>');
const unknown = (v, fmt = (x) => esc(x)) => (v === null || v === undefined || v === '' ? '<span class="unknown">unknown</span>' : fmt(v));
const slug = (s) => String(s || 'unknown').toLowerCase().replace(/\s+/g, '-');
const pill = (status) => `<span class="pill s-${slug(status)}">${esc(status || 'unknown')}</span>`;

function parseDate(iso) { const [y, m, d] = iso.slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); }
function fmtDate(iso, withDow = true) { const d = parseDate(iso); return `${withDow ? DOWS[d.getDay()] + ' ' : ''}${MONTHS[d.getMonth()]} ${d.getDate()}`; }
function fmtTime(isoDT) {
  const [h, m] = isoDT.slice(11, 16).split(':').map(Number);
  const ap = h >= 12 ? 'PM' : 'AM'; const hh = ((h + 11) % 12) + 1;
  return `${hh}:${String(m).padStart(2, '0')} ${ap}`;
}
function nightsBetween(a, b) { return Math.round((parseDate(b) - parseDate(a)) / 86400000); }

function getPath(obj, path) { return path.split('.').reduce((o, p) => (o == null ? undefined : p === '*' ? o[0] : o[p]), obj); }
function setPath(obj, path, val) {
  const parts = path.split('.'); const last = parts.pop();
  let targets = [obj];
  for (const p of parts) {
    const next = [];
    for (const t of targets) {
      if (p === '*') next.push(...t);
      else { if (t[p] == null) t[p] = {}; next.push(t[p]); }
    }
    targets = next;
  }
  for (const t of targets) { if (val === undefined) delete t[last]; else t[last] = val; }
}

/* form controls, all bound to a JSON path */
function sel(path, options, rerender = true) {
  const cur = getPath(data, path);
  return `<select data-path="${path}" data-kind="text" ${rerender ? 'data-rerender="1"' : ''}>${options
    .map((o) => `<option ${o === cur ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
}
function txt(path, placeholder = '', kind = 'text') {
  const cur = getPath(data, path);
  return `<input type="${kind === 'number' ? 'number' : 'text'}" data-path="${path}" data-kind="${kind}" value="${esc(cur ?? '')}" placeholder="${esc(placeholder)}">`;
}
function area(path, kind = 'text', rows = 3) {
  let cur = getPath(data, path);
  if (kind === 'lines') cur = (cur || []).join('\n');
  return `<textarea rows="${rows}" data-path="${path}" data-kind="${kind}">${esc(cur ?? '')}</textarea>`;
}

/* ---------- draft storage ---------- */
function loadDraft() { try { return JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch { return null; } }
function saveDraft() {
  try {
    if (isDirty()) localStorage.setItem(DRAFT_KEY, JSON.stringify({ baseText, data, saved: new Date().toISOString() }));
    else localStorage.removeItem(DRAFT_KEY);
  } catch { /* storage unavailable: changes stay in memory */ }
}
function isDirty() { return JSON.stringify(data) !== JSON.stringify(base); }
function countChanges(a, b) {
  if (a === b) return 0;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return JSON.stringify(a) === JSON.stringify(b) ? 0 : 1;
  if (Array.isArray(a) !== Array.isArray(b)) return 1;
  if (Array.isArray(a) && a.every((x) => typeof x !== 'object') && Array.isArray(b) && b.every((x) => typeof x !== 'object'))
    return JSON.stringify(a) === JSON.stringify(b) ? 0 : 1;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  let n = 0; for (const k of keys) n += countChanges(a[k], b[k]); return n;
}

/* ---------- sections ---------- */
function renderHeader() {
  document.title = `${data.meta.title} · dashboard`;
  $('#title').textContent = data.meta.title;
  $('#status-banner').innerHTML = `<span>⚠︎</span><div style="flex:1"><span class="view-only">${esc(data.meta.status)}</span>
    <div class="edit-only">${area('meta.status', 'text', 2)}</div></div>`;
  $('#updated').textContent = data.meta.updated ? `Last saved ${fmtDate(data.meta.updated, false)}, ${data.meta.updated.slice(0, 4)}.` : '';
}

function allBookings() {
  const flightStatus = data.flights.every((f) => f.status === data.flights[0].status) ? data.flights[0].status : 'mixed';
  return [{ status: flightStatus }, ...data.stays, ...data.ground_transport];
}

function renderGlance() {
  const s = data.summary;
  const t = data.travelers;
  const est = s.flight_estimate_total_usd;
  const budget = s.flight_budget_usd;
  const low = (data.budget.find((b) => /flight/i.test(b.item)) || {}).low;
  const paid = s.flight_paid_usd;
  const shown = isNum(paid) ? paid : est;
  const pct = (v) => Math.min(100, (v / Math.max(budget, shown || 0)) * 100);
  const bk = allBookings();
  const nBooked = bk.filter((b) => b.status === 'booked').length;

  const chips = data.stays.map((st) => {
    const region = (data.days.find((d) => d.date === st.check_in) || {}).region || 'transit';
    return `<span class="base-chip r-${region}">${esc(st.place)} · ${st.nights}n</span>`;
  }).join('<span class="arrow">→</span>');

  const flightValue = isNum(paid)
    ? `<p class="v">${money(paid)} <span class="pill s-booked">booked</span></p>`
    : `<p class="v est">~${money(est)} <span class="pill s-${slug(s.flight_estimate_status)}">${esc(s.flight_estimate_status)}</span></p>`;

  $('#glance').innerHTML = `
    <h2>Trip at a glance</h2>
    <p class="sub">${esc(data.flights[0]?.airline || '')} via ${esc(data.flights[0]?.to || '')}, then a slow pace with ${s.hotel_bases} home bases.</p>
    <div class="grid tiles">
      <div class="card tile"><p class="k">Dates</p><p class="v">${fmtDate(s.depart, false)} – ${fmtDate(s.return, false)}</p>
        <p class="d">${s.total_days} days, ${s.depart.slice(0, 4)}. ${esc(s.depart_note)}</p></div>
      <div class="card tile"><p class="k">Nights in Taiwan</p><p class="v">${s.nights.taiwan}</p>
        <p class="d">plus ${s.nights.in_flight} nights in the air</p></div>
      <div class="card tile"><p class="k">Travelers</p><p class="v">${t.count}</p>
        <p class="d">${t.adults} adults, ${t.children} kids. ${esc(t.notes)}</p></div>
      <div class="card tile"><p class="k">Bookings confirmed</p><p class="v">${nBooked} of ${bk.length}</p>
        <p class="d">Flights, ${data.stays.length} stays, ${data.ground_transport.length} ground legs. <a href="#bookings">Tracker ↓</a></p></div>
      <div class="card tile wide"><p class="k">Home bases</p><div class="bases">${chips}</div></div>
      <div class="card tile wide">
        <p class="k">Flights vs. ~${money(budget)} budget</p>
        ${flightValue}
        <div class="meter" role="img" aria-label="Flight cost against budget">
          <div class="meter-fill ${isNum(paid) ? 'paid' : ''}" style="width:${pct(shown)}%"></div>
          ${!isNum(paid) && isNum(low) ? `<div class="meter-mark" title="Lowest third-party estimate" style="left:${pct(low)}%"></div>` : ''}
        </div>
        <div class="meter-labels"><span>${isNum(paid) ? 'Paid' : `Estimate ${Math.round((shown / budget) * 100)}% of budget${isNum(low) ? ` · mark = lowest third-party ~${money(low)}` : ''}`}</span><span>${money(budget)}</span></div>
        <p class="d">${esc(s.flight_estimate_note)}</p>
        <div class="edit-only"><label class="f">Amount actually paid for flights (leave empty until booked)${txt('summary.flight_paid_usd', 'e.g. 9012', 'number')}</label>
          <label class="f">Flight budget${txt('summary.flight_budget_usd', '', 'number')}</label></div>
      </div>
      <div class="card tile wide"><details class="rules"><summary>The rules this plan was built around (${data.constraints.length})</summary>
        <ul>${data.constraints.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></details>
        ${data.alternatives_considered?.length ? `<details class="alt"><summary>Alternatives we dropped</summary>
          ${data.alternatives_considered.map((a) => `<p><b>${esc(a.option)}.</b> ${esc(a.detail)}</p>`).join('')}</details>` : ''}
      </div>
    </div>`;
}

function renderTimeline() {
  const days = data.days;
  const idx = (iso) => days.findIndex((d) => d.date === iso);
  const cols = `grid-template-columns: repeat(${days.length}, minmax(48px, 1fr));`;

  const bases = data.stays.map((st) => {
    const a = idx(st.check_in); const n = st.nights || nightsBetween(st.check_in, st.check_out);
    if (a < 0) return '';
    const region = days[a].region;
    return `<div class="tl-base r-${region}" style="grid-column:${a + 1} / span ${n}" title="${esc(st.place)}: ${n} nights">${esc(st.place)} <small>${n}&nbsp;night${n === 1 ? '' : 's'}</small></div>`;
  }).join('');

  const dayCells = days.map((d, i) => {
    const dt = parseDate(d.date);
    return `<a class="tl-day r-${d.region}" href="#day-${d.date}" style="grid-column:${i + 1}" title="${esc(d.place)}">
      <span class="dow">${DOWS[dt.getDay()]}</span><span class="num">${dt.getDate()}</span><span class="pl">${esc(d.place.replace(/\s*\(.*\)/, ''))}</span></a>`;
  }).join('');

  const journeys = data.journeys.map((j) => {
    const a = idx(j.start_day); const b = idx(j.end_day);
    if (a < 0 || b < 0) return '';
    return `<div class="tl-journey" style="grid-column:${a + 1} / ${b + 2}" title="${esc(j.label)} ${esc(j.duration)}">✈ ${esc(j.label).replace('→', '→<wbr>')} <small>${esc(j.duration)}</small></div>`;
  }).join('');

  const first = parseDate(days[0].date); const last = parseDate(days[days.length - 1].date);
  $('#timeline').innerHTML = `
    <h2>Timeline</h2>
    <p class="sub">${days.length} days, ${MONTHS[first.getMonth()]} ${first.getDate()} – ${MONTHS[last.getMonth()]} ${last.getDate()}. Tap a day to jump to its plan.</p>
    <div class="card"><div class="tl-scroll"><div class="tl" style="${cols}">
      <div class="tl-row-label">Where we sleep</div>${bases}
      <div class="tl-row-label">Days</div>${dayCells}
      <div class="tl-row-label">Door-to-door journeys</div>${journeys}
    </div></div>
    <div class="legend">${Object.entries(REGION_LABEL).map(([k, v]) => `<span><i class="r-${k}"></i>${v}</span>`).join('')}</div></div>`;
}

function renderDays() {
  $('#days').innerHTML = `
    <h2>Day by day</h2>
    <p class="sub">In edit mode, put one plan bullet per line.</p>
    <div class="grid days">${data.days.map((d, i) => `
      <article class="card day r-${d.region}" id="day-${d.date}">
        <div class="day-head"><span class="day-date">${fmtDate(d.date)}</span><span class="day-num">Day ${i + 1}</span></div>
        <div class="view-only">
          <h3>${esc(d.place)}</h3>
          <p class="overnight">🛏 ${esc(d.overnight)}</p>
          <ul>${(d.plan || []).map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
        </div>
        <div class="edit-only">
          <label class="f">Place${txt(`days.${i}.place`)}</label>
          <label class="f">Overnight${txt(`days.${i}.overnight`)}</label>
          <label class="f">Region${sel(`days.${i}.region`, Object.keys(REGION_LABEL))}</label>
          <label class="f">Plan (one per line)${area(`days.${i}.plan`, 'lines', Math.max(3, (d.plan || []).length + 1))}</label>
        </div>
      </article>`).join('')}</div>`;
}

function bookingMeta(item, path) {
  const view = [];
  if (item.confirmation) view.push(`Confirmation <b>${esc(item.confirmation)}</b>`);
  if (isNum(item.cost_usd)) view.push(`Paid <b>${money(item.cost_usd)}</b>`);
  return `<div class="bk-meta view-only">${view.join(' · ')}</div>
    <div class="edit-only">${path ? `<label class="f">Confirmation #${txt(`${path}.confirmation`, 'optional')}</label>
      <label class="f">Amount paid (USD)${txt(`${path}.cost_usd`, 'optional', 'number')}</label>` : ''}</div>`;
}

function renderBookings() {
  const f = data.flights;
  const fStatus = allBookings()[0].status;
  const bk = allBookings();
  const nBooked = bk.filter((b) => b.status === 'booked').length;

  const flightRows = f.map((l) => `<tr>
      <td>${l.leg}</td><td><b>${esc(l.from)} → ${esc(l.to)}</b><div class="note">${esc(l.airline)}${l.stops === 0 ? ', nonstop' : ''}</div></td>
      <td>${fmtDate(l.depart_local)}<br>${fmtTime(l.depart_local)} <span class="note">${esc(l.from)} time</span></td>
      <td>${fmtDate(l.arrive_local)}<br>${fmtTime(l.arrive_local)} <span class="note">${esc(l.to)} time</span></td>
      <td>${esc(l.duration)}</td><td class="note">${esc(l.note)}</td></tr>`).join('');

  const stayRows = data.stays.map((s, i) => `<tr>
      <td><b>${esc(s.place)}</b></td><td>${fmtDate(s.check_in)} → ${fmtDate(s.check_out)}</td><td class="num">${s.nights}</td>
      <td><span class="view-only">${pill(s.status)}</span><span class="edit-only">${sel(`stays.${i}.status`, BOOKING_STATUSES)}</span></td>
      <td><span class="view-only note">${esc(s.notes)}</span><span class="edit-only">${area(`stays.${i}.notes`, 'text', 2)}</span>
        ${s.hotel ? `<div class="view-only"><b>${esc(s.hotel)}</b></div>` : ''}
        <div class="edit-only"><label class="f">Hotel name${txt(`stays.${i}.hotel`, 'optional')}</label></div>
        ${bookingMeta(s, `stays.${i}`)}</td></tr>`).join('');

  const groundRows = data.ground_transport.map((g, i) => `<tr>
      <td>${fmtDate(g.date)}</td><td><b>${esc(g.mode)}</b></td><td>${esc(g.from)} → ${esc(g.to)}</td><td>${esc(g.duration)}</td>
      <td><span class="view-only">${pill(g.status)}</span><span class="edit-only">${sel(`ground_transport.${i}.status`, BOOKING_STATUSES)}</span></td>
      <td><span class="view-only note">${esc(g.notes || '')}</span><span class="edit-only">${area(`ground_transport.${i}.notes`, 'text', 2)}</span>
        ${bookingMeta(g, `ground_transport.${i}`)}</td></tr>`).join('');

  const known = data.budget.filter((b) => isNum(b.low) || isNum(b.high));
  const sumLow = known.reduce((a, b) => a + (isNum(b.low) ? b.low : 0), 0);
  const sumHigh = known.reduce((a, b) => a + (isNum(b.high) ? b.high : 0), 0);
  const nUnknown = data.budget.length - known.length;
  const budgetRows = data.budget.map((b, i) => `<tr>
      <td><b>${esc(b.item)}</b>${b.notes ? `<div class="note view-only">${esc(b.notes)}</div>` : ''}</td>
      <td class="num"><span class="view-only">${money(b.low)}</span><span class="edit-only">${txt(`budget.${i}.low`, 'unknown', 'number')}</span></td>
      <td class="num"><span class="view-only">${money(b.high)}</span><span class="edit-only">${txt(`budget.${i}.high`, 'unknown', 'number')}</span></td>
      <td><span class="view-only">${pill(b.status)}</span><span class="edit-only">${sel(`budget.${i}.status`, BUDGET_STATUSES)}</span></td></tr>`).join('');

  $('#bookings').innerHTML = `
    <h2>Bookings tracker</h2>
    <p class="sub"><span class="progress">${nBooked} of ${bk.length} booked.</span> Prices marked <span class="pill s-estimate">estimate</span> are search results, not quotes. Times are local to each airport.</p>
    <div class="stack">
      <div class="card">
        <div class="group-title"><h3>Flights · Cathay Pacific round trip</h3>
          <span><span class="view-only">${pill(fStatus)}</span><span class="edit-only">${sel('flights.*.status', BOOKING_STATUSES)}</span></span></div>
        <div class="table-wrap"><table><thead><tr><th>Leg</th><th>Route</th><th>Departs</th><th>Arrives</th><th>Time</th><th>Note</th></tr></thead>
          <tbody>${flightRows}</tbody></table></div>
        <p class="note">${data.summary.fare_options.map((o) => `${esc(o.fare)}: ~${money(o.total_usd)} (${esc(o.bags)}; refunds: ${esc(o.refund)}; changes: ${esc(o.changes)})`).join('<br>')}</p>
        <div class="bk-meta view-only">${f[0].confirmation ? `Confirmation <b>${esc(f[0].confirmation)}</b>` : ''}${isNum(data.summary.flight_paid_usd) ? ` · Paid <b>${money(data.summary.flight_paid_usd)}</b>` : ''}</div>
        <div class="edit-only"><label class="f">Confirmation # (applies to all 4 legs)${txt('flights.*.confirmation', 'optional')}</label>
          <label class="f">Amount paid (USD)${txt('summary.flight_paid_usd', 'optional', 'number')}</label></div>
      </div>
      <div class="card"><div class="group-title"><h3>Stays · ${data.stays.reduce((a, s) => a + s.nights, 0)} nights</h3></div>
        <div class="table-wrap"><table><thead><tr><th>Base</th><th>Dates</th><th class="num">Nights</th><th>Status</th><th>Notes</th></tr></thead>
          <tbody>${stayRows}</tbody></table></div></div>
      <div class="card"><div class="group-title"><h3>Ground transport</h3></div>
        <div class="table-wrap"><table><thead><tr><th>Date</th><th>Mode</th><th>Route</th><th>Duration</th><th>Status</th><th>Notes</th></tr></thead>
          <tbody>${groundRows}</tbody></table></div></div>
      <div class="card"><div class="group-title"><h3>Budget</h3>
          <span class="progress">Known so far: ${money(sumLow)}–${money(sumHigh)}${nUnknown ? ` + ${nUnknown} unknown` : ''}</span></div>
        <div class="table-wrap"><table><thead><tr><th>Item</th><th class="num">Low</th><th class="num">High</th><th>Status</th></tr></thead>
          <tbody>${budgetRows}</tbody></table></div>
        <p class="note">Empty means unknown. Nothing here is filled in by guesswork.</p></div>
    </div>`;
}

function renderChecklist() {
  const items = data.open_items;
  const done = items.filter((x) => x.status === 'done').length;
  $('#checklist').innerHTML = `
    <h2>Checklist</h2>
    <p class="sub">${done} of ${items.length} done. Ticking a box starts a draft; save it to share it.</p>
    <div class="card"><ul class="checklist">${items.map((it, i) => `
      <li class="${it.status === 'done' ? 'done' : ''}">
        <input type="checkbox" id="chk-${i}" data-path="open_items.${i}.status" data-kind="checkbox" data-on="done" data-off="open" data-rerender="1" ${it.status === 'done' ? 'checked' : ''}>
        <div class="task"><label for="chk-${i}" class="task-text view-only">${esc(it.task)}</label>
          <div class="edit-only">${txt(`open_items.${i}.task`)}</div></div>
        <span class="when view-only">${esc(it.when)}</span><span class="edit-only">${txt(`open_items.${i}.when`)}</span>
      </li>`).join('')}</ul>
      <div class="edit-only" style="margin-top:10px"><button class="btn" type="button" id="add-item">+ Add a to-do</button></div>
    </div>`;
}

function renderWeather() {
  $('#weather').innerHTML = `
    <h2>Weather &amp; risks</h2>
    <p class="sub">July averages. Typhoon season starts in July.</p>
    <div class="grid two">
      <div class="card"><h3>July averages</h3><div class="table-wrap"><table>
        <thead><tr><th>Place</th><th class="num">High</th><th class="num">Low</th><th>Rain</th></tr></thead>
        <tbody>${data.weather_july_averages.map((w) => `<tr><td><b>${esc(w.place)}</b></td>
          <td class="num">${unknown(w.high_f, (v) => `${v}°F`)}</td><td class="num">${unknown(w.low_f, (v) => `${v}°F`)}</td>
          <td class="note">${esc(w.rain)}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="card"><h3>Risks</h3><ul class="risks">${data.risks.map((r) => `<li><b>${esc(r.risk)}</b><span class="note">${esc(r.detail)}</span></li>`).join('')}</ul></div>
    </div>`;
}

function renderSources() {
  $('#sources').innerHTML = `
    <h2>Sources</h2>
    <div class="card"><ol class="sources">${data.sources.map((s) => `<li>${s.url
      ? `<a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>`
      : `${esc(s.title)} <span class="note">(no link)</span>`}</li>`).join('')}</ol></div>`;
}

function renderSaveBar() {
  const dirty = isDirty();
  $('#savebar').hidden = !dirty;
  document.body.classList.toggle('has-draft', dirty);
  if (dirty) {
    const n = countChanges(base, data);
    $('#change-count').textContent = `${n} unsaved change${n === 1 ? '' : 's'}`;
  }
  const w = $('#stale-warning');
  w.hidden = !(dirty && draftStale);
  if (!w.hidden) w.innerHTML = `<b>Heads up:</b> the shared plan on GitHub changed after this draft was started (maybe the other person saved).
    Pasting this draft would overwrite their edits. Discard it and redo your changes, or download it and merge by hand.`;
}

function render() {
  document.body.classList.toggle('editing', editing);
  renderHeader(); renderGlance(); renderTimeline(); renderDays(); renderBookings();
  renderChecklist(); renderWeather(); renderSources(); renderSaveBar();
}

/* ---------- events ---------- */
function onFieldChange(e) {
  const el = e.target.closest('[data-path]');
  if (!el) return;
  const kind = el.dataset.kind;
  if (!editing && kind !== 'checkbox') return;
  let v;
  if (kind === 'number') { v = el.value.trim() === '' ? null : Number(el.value); if (Number.isNaN(v)) return; }
  else if (kind === 'lines') v = el.value.split('\n').map((s) => s.trim()).filter(Boolean);
  else if (kind === 'checkbox') v = el.checked ? el.dataset.on : el.dataset.off;
  else v = el.value;
  // optional text fields we added (hotel, confirmation): remove the key when cleared
  if (kind === 'text' && v === '' && /\.(hotel|confirmation)$/.test(el.dataset.path)) v = undefined;
  setPath(data, el.dataset.path, v);
  // paid amounts that were never set before should not leave a stray null behind
  if (v === null && /\.cost_usd$/.test(el.dataset.path)) setPath(data, el.dataset.path, undefined);
  saveDraft();
  if (el.dataset.rerender && e.type === 'change') { const y = window.scrollY; render(); window.scrollTo(0, y); }
  else renderSaveBar();
}
document.addEventListener('input', onFieldChange);
document.addEventListener('change', (e) => { if (e.target.dataset?.rerender) onFieldChange(e); });

document.addEventListener('click', (e) => {
  if (e.target.id === 'add-item') {
    data.open_items.push({ task: 'New to-do', when: '', status: 'open' });
    saveDraft(); render();
    const inputs = document.querySelectorAll('#checklist input[type=text]');
    inputs[inputs.length - 2]?.focus();
  }
});

$('#edit-toggle').addEventListener('click', () => {
  editing = !editing;
  $('#edit-toggle').setAttribute('aria-pressed', String(editing));
  $('#edit-toggle').textContent = editing ? 'Done editing' : 'Edit';
  const y = window.scrollY; render(); window.scrollTo(0, y);
});

function exportText() {
  const today = new Date(); const p = (n) => String(n).padStart(2, '0');
  data.meta.updated = `${today.getFullYear()}-${p(today.getMonth() + 1)}-${p(today.getDate())}`;
  saveDraft();
  return JSON.stringify(data, null, 2) + '\n';
}
$('#copy-json').addEventListener('click', async () => {
  const text = exportText(); const btn = $('#copy-json');
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch { /* ignore */ } ta.remove();
  }
  btn.textContent = 'Copied ✓'; setTimeout(() => (btn.textContent = 'Copy data.json'), 2000);
  renderSaveBar();
});
$('#open-editor').href = EDITOR_URL;
$('#download-json').addEventListener('click', () => {
  const blob = new Blob([exportText()], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'trip.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
$('#discard').addEventListener('click', () => {
  if (!confirm('Throw away the changes in this browser?')) return;
  data = clone(base); draftStale = false; saveDraft(); render();
});

/* ---------- start ---------- */
(async function init() {
  try {
    const res = await fetch(DATA_URL + '?t=' + Date.now(), { cache: 'no-store' });
    baseText = await res.text();
    base = JSON.parse(baseText);
  } catch (err) {
    document.querySelector('main').innerHTML = `<p class="warn">Couldn't load <a href="${DATA_URL}">${DATA_URL}</a>: ${esc(err.message)}. If you just edited it on GitHub, check that it's still valid JSON.</p>`;
    return;
  }
  const draft = loadDraft();
  if (draft && draft.data) {
    data = draft.data;
    if (!isDirty()) { saveDraft(); } // draft already committed: clear it
    else draftStale = draft.baseText !== baseText;
  } else data = clone(base);
  render();
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
})();
