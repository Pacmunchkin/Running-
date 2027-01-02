'use strict';
const KM_PER_MI = 1.609344;
// Show any uncaught error on the page instead of failing silently
window.addEventListener('error', e => {
  if (document.querySelector('.errbar')) return;
  const bar = document.createElement('div'); bar.className = 'errbar';
  bar.textContent = `Something went wrong loading this page (${e.message}). Try a hard refresh (Ctrl+Shift+R).`;
  document.body.prepend(bar);
});
// Missing elements (e.g. a cached older page) are ignored rather than crashing the whole script
const $ = id => document.getElementById(id) || document.createElement('div');
const clone = o => JSON.parse(JSON.stringify(o));
let db = clone(SEED);   // data.js is the only source of data
try { localStorage.removeItem('rl_db'); localStorage.removeItem('rl_units'); } catch { /* ignore */ }
const units = 'km';
const openRuns = new Set();
let sort = { key: 'date', dir: -1 };

// ---------- helpers ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => iso(new Date());
const fmtDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '')
  ? parseD(s).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : esc(s);
const weekStart = s => { const d = parseD(s); d.setDate(d.getDate() - (d.getDay() + 1) % 7); return iso(d); }; // weeks run Sat–Fri
const toUnit = km => units === 'mi' ? km / KM_PER_MI : km;
const fromUnit = v => units === 'mi' ? v * KM_PER_MI : v;
const fmtDist = km => toUnit(km).toFixed(2);
const fmtTime = s => {
  s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(sec).padStart(2, '0');
};
const fmtPace = (secs, km) => km > 0 ? fmtTime(secs / toUnit(km)) + '/' + units : '–';
const parseTime = t => {
  const p = String(t).trim().split(':').map(Number);
  if (p.some(isNaN) || p.length < 2 || p.length > 3) return NaN;
  return p.reduce((a, n) => a * 60 + n, 0);
};
const zoneOf = hr => {
  if (hr == null || hr === '') return null;
  for (let n = 5; n >= 1; n--) if (hr >= db.profile['z' + n]) return n;
  return 0;
};
const zoneBadge = hr => { const z = zoneOf(hr); return z == null ? '' : `<span class="z z${z}">${z ? 'Z' + z : '<Z1'}</span>`; };

// ---------- training tab ----------
function renderStats() {
  const runs = db.runs, km = runs.reduce((a, r) => a + r.km, 0), secs = runs.reduce((a, r) => a + r.secs, 0);
  const longest = runs.reduce((m, r) => Math.max(m, r.km), 0);
  const wk = weekStart(today()), mo = today().slice(0, 7);
  const sum = f => runs.filter(f).reduce((a, r) => a + r.km, 0);
  const withHr = runs.filter(r => r.hr), hrSecs = withHr.reduce((a, r) => a + r.secs, 0);
  const items = [
    ['Runs logged', runs.length], [`Total ${units}`, fmtDist(km)],
    ['This week (Sat–Fri)', fmtDist(sum(r => weekStart(r.date) === wk)) + ' ' + units],
    ['This month', fmtDist(sum(r => r.date.startsWith(mo))) + ' ' + units],
    ['Avg pace', fmtPace(secs, km)], ['Longest', fmtDist(longest) + ' ' + units],
    ['Avg HR (time-weighted)', hrSecs ? Math.round(withHr.reduce((a, r) => a + r.hr * r.secs, 0) / hrSecs) : '–'],
    ['Total time', fmtTime(secs)], ['Total ascent', runs.reduce((a, r) => a + (r.asc || 0), 0) + ' m'],
  ];
  $('stats').innerHTML = items.map(([l, v]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  const dm = d => parseD(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), last = arr => arr && arr.length ? arr[arr.length - 1] : null;
  const hs = [], wt = last(db.weight), bpr = last(db.bp), pf = last((db.peakflow || {}).readings), rh = db.garmin && db.garmin.rhrDaily && last(db.garmin.rhrDaily);
  if (wt) hs.push([`Weight (${dm(wt.date)})`, wt.kg + ' kg']); if (bpr) hs.push([`Blood pressure (${dm(bpr.date)})`, bpr.sys + '/' + bpr.dia]);
  if (pf) hs.push([`Peak flow (${dm(pf.date)})`, pf.lpm + ' L/min']); if (rh) hs.push([`Resting HR (${dm(rh[0])})`, rh[1] + ' bpm']);
  $('health-stats').innerHTML = hs.map(([l, v]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
}

function renderNext() {
  const up = db.plan.filter(p => p.date >= today()).sort((a, b) => a.date < b.date ? -1 : 1).slice(0, 5);
  $('next').innerHTML = up.length
    ? up.map(p => `<li><b>${fmtDate(p.date)}</b> — ${esc(p.session)}${p.details ? ' <span class="muted">(' + esc(p.details) + ')</span>' : ''}${p.fuel ? `<span class="flag">Fuel: ${esc(p.fuel)}</span>` : ''}</li>`).join('')
    : '<li class="muted">Nothing scheduled. Add sessions on the Plan &amp; goals tab.</li>';
}

function renderChart() {
  const cur = parseD(weekStart(today())); cur.setDate(cur.getDate() - 77);
  const weeks = [];
  for (let i = 0; i < 12; i++, cur.setDate(cur.getDate() + 7))
    weeks.push({ key: iso(cur), km: 0, label: cur.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) });
  db.runs.forEach(r => { const w = weeks.find(w => w.key === weekStart(r.date)); if (w) w.km += r.km; });
  const max = Math.max(1, ...weeks.map(w => toUnit(w.km))), W = 600, H = 180, bw = W / 12;
  $('chart').innerHTML = `<svg viewBox="0 0 ${W} ${H + 24}" role="img" aria-label="Weekly distance, weeks starting Saturday">` + weeks.map((w, i) => {
    const v = toUnit(w.km), h = v / max * (H - 20);
    return `<rect x="${i * bw + 6}" y="${H - h}" width="${bw - 12}" height="${h}" rx="3"><title>Week from ${w.label}: ${v.toFixed(1)} ${units}</title></rect>` +
      (v ? `<text x="${i * bw + bw / 2}" y="${H - h - 4}" text-anchor="middle">${v.toFixed(0)}</text>` : '') +
      `<text x="${i * bw + bw / 2}" y="${H + 16}" text-anchor="middle">${w.label}</text>`;
  }).join('') + '</svg>';
}

const fmtPaceStr = p => units === 'km' ? p : fmtTime(parseTime(p) * KM_PER_MI);
function detailHtml(r) {
  const meta = [['Start', r.time], ['Location', r.loc], ['Garmin title', r.title], ['Ascent', r.asc != null ? r.asc + ' m' : ''], ['Calories', r.cal],
    ['Est. sweat loss', r.sweat ? r.sweat + ' ml' : ''], ['Cadence', r.cad ? r.cad + ' spm' : ''], ['Stride', r.stride ? r.stride + ' m' : ''],
    ['Moving time', r.moving ? fmtTime(r.moving) : ''], ['Recovery HR', r.recHr ? r.recHr + ' bpm' : '']]
    .filter(([, v]) => v !== '' && v != null).map(([k, v]) => `<span><b>${esc(k)}</b>${esc(v)}</span>`).join('');
  let zones = '';
  if (r.zones) {
    const sum = r.zones.reduce((a, b) => a + b, 0), below = r.secs - sum > 15 ? r.secs - sum : 0, tot = sum + below;
    const parts = [...(below ? [[0, below]] : []), ...r.zones.map((s, i) => [i + 1, s])].filter(p => p[1] > 0);
    const name = n => n ? 'Z' + n : '<Z1';
    zones = `<div class="zbar" role="img" aria-label="Time in HR zones">${parts.map(([n, s]) => `<i class="seg z${n}" style="width:${s / tot * 100}%" title="${name(n)} ${fmtTime(s)}"></i>`).join('')}</div>` +
      `<div class="legend">${parts.map(([n, s]) => `<span><span class="z z${n}">${name(n)}</span> ${fmtTime(s)} (${Math.round(s / tot * 100)}%)</span>`).join('')}</div>`
      + (r.zoneNote ? `<div class="muted legend">${esc(r.zoneNote)}</div>` : '');
  }
  const laps = r.laps ? `<table class="laps"><thead><tr><th>Lap</th><th>Time</th><th>${units}</th><th>Pace</th><th>HR avg / max</th><th>Cadence</th></tr></thead><tbody>` +
    r.laps.map(l => `<tr><td>${esc(l.label)}</td><td>${esc(l.time)}</td><td>${fmtDist(l.km)}</td><td>${fmtPaceStr(l.pace)}/${units}</td><td>${l.hr} / ${l.max} ${zoneBadge(l.hr)}</td><td>${l.cad}</td></tr>`).join('') + '</tbody></table>' : '';
  return `<div class="meta">${meta}</div>${zones}${lapChart(r)}${laps}`;
}

function renderTable() {
  const q = $('search').value.toLowerCase();
  const val = r => ({ pace: r.secs / r.km, dist: r.km, hr: r.hr ?? 0 })[sort.key] ?? r[sort.key];
  const list = db.runs.filter(r => !q || [r.notes, r.type, r.flag, r.shoe].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * sort.dir);
  $('empty').hidden = db.runs.length > 0;
  $('rows').innerHTML = list.map(r => `<tr>
    <td>${fmtDate(r.date)}</td><td>${esc(r.type)}</td><td class="num">${fmtDist(r.km)} ${units}</td><td>${fmtTime(r.secs)}</td><td>${fmtPace(r.secs, r.km)}</td>
    <td>${r.hr ?? ''}${r.maxhr ? ' / ' + r.maxhr : ''} ${zoneBadge(r.hr)}</td>
    <td class="notes">${esc(r.notes)}${r.shoe ? `<span class="flag">👟 ${esc(r.shoe)}</span>` : ''}${r.flag ? `<span class="flag">⚠ ${esc(r.flag)}</span>` : ''}</td>
    <td><button class="link" data-more="${r.id}">${openRuns.has(r.id) ? 'Hide' : 'Details'}</button></td></tr>` +
    (openRuns.has(r.id) ? `<tr class="detail"><td colspan="8">${detailHtml(r)}</td></tr>` : '')).join('');
}

$('search').oninput = renderTable;
(document.querySelector('thead') || document.body).addEventListener('click', e => {
  const k = e.target.dataset.sort; if (!k) return;
  sort = { key: k, dir: sort.key === k ? -sort.dir : -1 }; renderTable();
});
$('rows').addEventListener('click', e => {
  const { more } = e.target.dataset;
  if (more) { openRuns.has(more) ? openRuns.delete(more) : openRuns.add(more); renderTable(); }
});

// ---------- generic editable lists (goals, plan, shoes, …) ----------
// fields: [key, label, input type, required]
const COLS = {
  goals: {
    single: 'goal', fields: [['event', 'Event', 'text', 1], ['race', 'Race', 'text'], ['date', 'Date', 'date'], ['distKm', 'Distance (km)', 'number', 1],
      ['target', 'Target time', 'text', 1], ['notes', 'Notes', 'text']],
    hide: ['distKm'], sort: (a, b) => a.date < b.date ? -1 : 1,
    extra: [['Target pace', g => esc(fmtPace(parseTime(g.target), g.distKm))],
            ['Estimate now', g => { const e = estOf(g.id); return e ? fmtRange(e.est[g.id]) : ''; }],
            ['Days to go', g => { const d = Math.round((parseD(g.date) - parseD(today())) / 864e5); return d >= 0 ? d : 'done'; }]]
  },
  plan: {
    single: 'session', fields: [['date', 'Date', 'date', 1], ['session', 'Session', 'text', 1], ['details', 'Details', 'text', 0, 1], ['fuel', 'Fuelling', 'text', 0, 1]],
    sort: (a, b) => a.date < b.date ? -1 : 1,
    extra: [['Logged', p => { const r = db.runs.filter(r => r.date === p.date); return r.length ? '✓ ' + esc(r.map(r => fmtDist(r.km) + ' ' + units).join(', ')) : ''; }]]
  },
  missed: { single: 'entry', fields: [['when', 'When', 'text', 1], ['status', 'Status', 'text'], ['what', 'What', 'text'], ['reason', 'Reason', 'text']] },
  shoes: {
    single: 'shoe', fields: [['name', 'Name', 'text', 1], ['status', 'Status', 'text'], ['km', 'Mileage (km)', 'number'], ['asOf', 'Mileage as of', 'date'], ['notes', 'Notes', 'text']],
    extra: [['Total', s => {
      if (s.km == null) return '';
      const more = db.runs.filter(r => r.shoe === s.name && (!s.asOf || r.date > s.asOf)).reduce((a, r) => a + r.km, 0);
      return esc(Math.round(toUnit(s.km + more)) + ' ' + units);
    }]]
  },
  nutrition: { single: 'item', fields: [['item', 'Item', 'text', 1], ['use', 'Use', 'text'], ['kcal', 'kcal', 'number'], ['carbs', 'Carbs (g)', 'number'], ['sodium', 'Sodium (mg)', 'number'], ['notes', 'Notes', 'text']] },
  sweat: { single: 'test', fields: [['date', 'Date', 'date'], ['run', 'Run', 'text', 0, 1], ['before', 'Before (kg)', 'number'], ['after', 'After (kg)', 'number'], ['garmin', 'Garmin estimate (ml)', 'number'],
    ['conditions', 'Conditions', 'text', 0, 1], ['result', 'Result', 'text'], ['note', 'Note', 'text', 0, 1]], extra: [['Weight change', t => (t.before - t.after).toFixed(1) + ' kg']] },
  pbs: { single: 'result', fields: [['event', 'Event', 'text', 1], ['time', 'Time', 'text', 1], ['place', 'Place', 'text'], ['when', 'When', 'text'], ['notes', 'Notes', 'text']] },
  caveats: { single: 'caveat', fields: [['note', 'Caveat', 'text', 1]] }
};
function renderCol(key) {
  const c = COLS[key], shown = c.fields.filter(f => !(c.hide || []).includes(f[0]));
  const items = [...db[key]]; if (c.sort) items.sort(c.sort);
  $('c-' + key).innerHTML = items.length
    ? `<table><thead><tr>${shown.map(f => `<th>${esc(f[1])}</th>`).join('')}${(c.extra || []).map(x => `<th>${esc(x[0])}</th>`).join('')}</tr></thead><tbody>` +
      items.map(it => `<tr>${shown.map(([k, , t, , wrap]) => `<td${t === 'number' ? ' class="num"' : wrap ? ' class="notes"' : ''}>${t === 'date' ? fmtDate(it[k]) : esc(it[k])}</td>`).join('')}` +
        (c.extra || []).map(x => `<td>${x[1](it)}</td>`).join('') + '</tr>').join('') + '</tbody></table>'
    : '<p class="muted">Nothing here yet.</p>';
}

// ---------- profile ----------
function renderProfile() {
  const p = db.profile;
  $('who').textContent = [p.name, p.location, p.phase].filter(Boolean).join(' · ');
  $('profile').innerHTML = [['Name', p.name], ['Location', p.location], ['Phase', p.phase], ['Long/tempo day', p.longDay], ['Running week', p.week],
    ['Max HR seen', p.maxHr ? p.maxHr + ' bpm' + (p.maxHrNote ? ` (${p.maxHrNote})` : '') : ''],
    ['Resting HR', p.restHr ? p.restHr + ' bpm' + (p.restHrNote ? ` (${p.restHrNote})` : '') : '']]
    .map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('');
  $('zones').innerHTML = '<table><thead><tr><th>Zone</th><th>Range (bpm)</th></tr></thead><tbody>' +
    [1, 2, 3, 4, 5].map(n => `<tr><td><span class="z z${n}">Z${n}</span></td><td>${p['z' + n]}${n < 5 ? '–' + (p['z' + (n + 1)] - 1) : '+'}</td></tr>`).join('') +
    '</tbody></table>' + (p.zoneNote ? `<p class="muted">${esc(p.zoneNote)}</p>` : '');
}


// ---------- review tab ----------
const sortedEsts = () => [...db.estimates].sort((a, b) => a.date < b.date ? -1 : 1);
const estOf = (gid, back = 0) => { const l = sortedEsts().filter(e => e.est && e.est[gid]); return l[l.length - 1 - back]; };
const fmtRange = r => `${fmtTime(r[0])}–${fmtTime(r[1])}`;
const mid = r => (r[0] + r[1]) / 2;
const secPerUnit = secPerKm => secPerKm * (units === 'mi' ? KM_PER_MI : 1);
const shortName = g => g.event.replace('Half marathon', 'HM');
const signed = x => (x > 0 ? '+' : x < 0 ? '−' : '') + fmtTime(Math.abs(x));
let paceView = 'race';

// Daniels VDOT equations (same model used to build the estimates)
const dVo2 = v => -4.60 + 0.182258 * v + 0.000104 * v * v;
const dPct = t => 0.8 + 0.1894393 * Math.exp(-0.012778 * t) + 0.2989558 * Math.exp(-0.1932605 * t);
const dVdot = (m, s) => { const t = s / 60; return dVo2(m / t) / dPct(t); };
function predictTime(vdot, m) {
  let lo = 60, hi = 21600;
  for (let i = 0; i < 60; i++) { const x = (lo + hi) / 2; dVdot(m, x) > vdot ? lo = x : hi = x; }
  return (lo + hi) / 2;
}

// Projected race-day pace: VDOT rises towards +vdotGain, endurance factor eases to its floor. Anchored on the latest estimate.
function projectionFor(g) {
  const e = estOf(g.id), P = db.projection; if (!e || !P) return null;
  const t0 = parseD(e.date).getTime(), end = parseD(g.date).getTime(); if (end <= t0) return null;
  const m = g.distKm * 1000, mid0 = mid(e.est[g.id]), gap0 = (e.gap || {})[g.id] || 1, floor = Math.min(P.gapFloor[g.id] || gap0, gap0);
  const base = predictTime(e.vdot, m) * gap0, rt = g.distKm > 15 ? 10 : g.distKm > 8 ? 5 : 1;
  const at = t => {
    const w = (t - t0) / (7 * 864e5);
    const v = e.vdot + P.vdotGain * (1 - Math.exp(-w / P.vdotWeeks)), gap = floor + (gap0 - floor) * Math.exp(-w / P.gapWeeks);
    return Math.round(mid0 * predictTime(v, m) * gap / base / rt) * rt;
  };
  const ts = []; for (let t = t0; t < end; t += 28 * 864e5) ts.push(t); ts.push(end);
  return ts.map(t => ({ t, time: at(t) }));
}

function reviewHtml(r) {
  return `<h3>${esc(r.title)}</h3><p class="muted">${fmtDate(r.date)}</p>` +
    r.sections.map(s => `<h4>${esc(s.heading)}</h4><ul>${s.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`).join('');
}

function renderEstimates() {
  const goals = [...db.goals].sort((a, b) => a.date < b.date ? -1 : 1);
  const last = sortedEsts().slice(-1)[0];
  $('est-table').innerHTML = '<table><thead><tr><th>Race</th><th>Date</th><th>Goal</th><th>Estimate now</th><th>Gap to goal</th><th>Projected on race day</th><th>Since last update</th></tr></thead><tbody>' +
    goals.map(g => {
      const e = estOf(g.id), p = estOf(g.id, 1); if (!e) return '';
      const gap = mid(e.est[g.id]) - parseTime(g.target), d = p ? mid(e.est[g.id]) - mid(p.est[g.id]) : null;
      const pr = projectionFor(g), pt = pr && pr[pr.length - 1].time, pg = pt && pt - parseTime(g.target);
      return `<tr><td>${esc(g.event)} <span class="muted">${esc(g.race)}</span></td><td>${fmtDate(g.date)}</td><td>${esc(g.target)}</td>
        <td><b>${fmtRange(e.est[g.id])}</b></td><td>${signed(gap)} ${gap > 0 ? 'slower' : 'faster'}</td>
        <td>${pt ? `<b>${fmtTime(pt)}</b> <span class="muted">(${signed(pg)} vs goal)</span>` : ''}</td>
        <td>${d == null ? '' : d === 0 ? 'no change' : signed(d) + (d < 0 ? ' (faster)' : ' (slower)')}</td></tr>`;
    }).join('') + '</tbody></table>';
  $('est-note').textContent = last ? `Last updated ${fmtDate(last.date)}. VDOT ${last.vdot}. Basis: ${last.basis}.` : 'No estimates yet.';
}

// SVG line chart. series kinds: line, proj (dotted projection), goal (dashed), ref (grey dashed reference)
function lineChart(el, series, o) {
  const pts = series.flatMap(s => s.pts);
  if (!pts.length) { el.innerHTML = '<p class="muted">No data yet.</p>'; return; }
  const W = 640, H = 270, m = { l: 50, r: 132, t: 16, b: 30 };
  const t0 = o.t0 || parseD(db.block.start).getTime(), t1 = o.t1 || Math.max(...pts.map(p => p.t)) + 7 * 864e5;
  let lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v)); if (o.minSpan && hi - lo < o.minSpan) { const c = (hi + lo) / 2; lo = c - o.minSpan / 2; hi = c + o.minSpan / 2; }
  const pad = (hi - lo || 1) * 0.1; lo -= pad; hi += pad;
  const step = o.steps.find(s => (hi - lo) / s <= 6) || o.steps[o.steps.length - 1];
  const yTicks = []; for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) yTicks.push(v);
  const x = t => m.l + (t - t0) / (t1 - t0) * (W - m.l - m.r);
  const y = v => o.faster === 'down' ? m.t + (v - lo) / (hi - lo) * (H - m.t - m.b) : m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);   // 'down': lower values are better and plot higher
  const spanDays = (t1 - t0) / 864e5, xTicks = [];
  if (spanDays > 1000) { for (let yr = new Date(t0).getFullYear() + (new Date(t0).getMonth() ? 1 : 0); new Date(yr, 0, 1).getTime() <= t1; yr++) xTicks.push([new Date(yr, 0, 1), String(yr)]); }
  else if (spanDays > 120) { const d = parseD(iso(new Date(t0))); d.setDate(1); d.setMonth(d.getMonth() + 1); for (; d.getTime() <= t1; d.setMonth(d.getMonth() + (spanDays > 300 ? 2 : 1))) xTicks.push([new Date(d), d.toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })]); }
  else { const d = parseD(iso(new Date(t0))); d.setDate(d.getDate() + (6 - d.getDay() + 7) % 7); for (; d.getTime() <= t1; d.setDate(d.getDate() + 14)) xTicks.push([new Date(d), d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })]); }
  let g = '', labels = '';
  yTicks.forEach(v => { g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${o.fmt(v)}</text>`; });
  xTicks.forEach(([t, l]) => { g += `<text x="${x(t.getTime())}" y="${H - 8}" text-anchor="middle">${l}</text>`; });
  series.forEach(s => {
    if (s.kind === 'ref') { const yy = y(s.pts[0].v); g += `<line x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}" class="ref"/><text class="reflbl" x="${m.l + 4}" y="${yy - 4}">${esc(s.name)}</text>`; return; }
    if (s.kind === 'goal') { const yy = y(s.pts[0].v); g += `<line x1="${m.l}" x2="${W - m.r}" y1="${yy}" y2="${yy}" class="goal ${s.cls}"/>`; return; }
    const poly = s.pts.map(q => `${x(q.t).toFixed(1)},${y(q.v).toFixed(1)}`).join(' ');
    const l = s.pts[s.pts.length - 1];
    if (s.kind === 'proj') {
      g += `<polyline points="${poly}" class="proj ${s.cls}"/><circle cx="${x(l.t)}" cy="${y(l.v)}" r="5" class="pend ${s.cls}"><title>${esc(l.tip)}</title></circle>`;
    } else {
      g += (s.noLine ? '' : `<polyline points="${poly}" class="ln ${s.cls}"/>`) + (s.noDots ? [s.pts[s.pts.length - 1]] : s.pts).map(q => `<circle cx="${x(q.t)}" cy="${y(q.v)}" r="4" class="dot ${s.cls}"><title>${esc(q.tip)}</title></circle>`).join('');
      if (s.topLabel) labels += `<text class="now ${s.cls}" x="${x(l.t)}" y="${y(l.v) - 10}" text-anchor="middle">${esc(s.topLabel)}</text>`;
    }
    if (s.endLabel) labels += `<text class="end ${s.cls}" x="${x(l.t) + 9}" y="${y(l.v) + 4}">${esc(s.endLabel)}</text>`;
  });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)}">${g}${labels}</svg>`;
}

function renderCharts() {
  const ests = sortedEsts(), dt = e => parseD(e.date).getTime();
  const pb = (name, vdot) => ({ kind: 'ref', name: `${name} ${vdot}`, pts: [{ t: 0, v: vdot }] });
  lineChart($('chart-vo2'), [pb('5K PB', 46.8), pb('10K PB', 43.3), pb('HM PB', 41.8),
    ...((db.garmin && db.garmin.vo2Block.length) ? [{ kind: 'line', cls: 'c3', endLabel: `Garmin ${db.garmin.vo2Block[db.garmin.vo2Block.length - 1][1]}`, pts: db.garmin.vo2Block.map(([d, v]) => ({ t: parseD(d).getTime(), v, tip: `${fmtDate(d)}: Garmin VO2 max ${v}` })) }] : []),
    { kind: 'line', cls: 'c0', endLabel: `Est. ${ests.length ? ests[ests.length - 1].vdot.toFixed(1) : ''}`, pts: ests.map(e => ({ t: dt(e), v: e.vdot, tip: `${fmtDate(e.date)}: VDOT ${e.vdot}. ${e.basis}` })) }],
    { steps: [0.5, 1, 2], fmt: v => v.toFixed(1), faster: 'up', label: 'Estimated VO2 max over time' });

  const goals = [...db.goals].sort((a, b) => a.date < b.date ? -1 : 1), cls = ['c1', 'c2', 'c3'];
  const pace = (g, secs) => secPerUnit(secs / g.distKm), series = [], tiles = [];
  let lastRace = 0;
  goals.forEach((g, i) => {
    const c = cls[i % 3], es = ests.filter(e => e.est && e.est[g.id]), n = shortName(g), latest = es[es.length - 1];
    if (!latest) return;
    const now = mid(latest.est[g.id]), pr = projectionFor(g), pend = pr && pr[pr.length - 1];
    series.push({ kind: 'line', cls: c, topLabel: fmtTime(now), endLabel: paceView === 'now' ? `${n} ${fmtTime(pace(g, now))}/${units}` : '',
      pts: es.map(e => ({ t: dt(e), v: pace(g, mid(e.est[g.id])), tip: `${fmtDate(e.date)}: ${n} ${fmtRange(e.est[g.id])} (${fmtTime(pace(g, mid(e.est[g.id])))}/${units})` })) });
    series.push({ kind: 'goal', cls: c, pts: [{ t: 0, v: pace(g, parseTime(g.target)) }] });
    if (paceView === 'race' && pr) {
      lastRace = Math.max(lastRace, pend.t);
      series.push({ kind: 'proj', cls: c, endLabel: `${n} ${parseD(g.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${fmtTime(pend.time)}`,
        pts: pr.map(q => ({ t: q.t, v: pace(g, q.time), tip: `${fmtDate(iso(new Date(q.t)))}: projected ${n} ${fmtTime(q.time)} (${fmtTime(pace(g, q.time))}/${units})` })) });
    }
    tiles.push(`<div class="stat"><b class="${c}">${fmtRange(latest.est[g.id])}</b><span>${esc(g.event)} now. ` +
      `${pend ? `Projected ${fmtTime(pend.time)} on ${fmtDate(g.date)}. ` : ''}Goal ${esc(g.target)}</span></div>`);
  });
  $('pace-tiles').innerHTML = tiles.join('');
  document.querySelectorAll('[data-pv]').forEach(b => b.classList.toggle('on', b.dataset.pv === paceView));
  lineChart($('chart-pace'), series, { steps: [5, 10, 15, 30, 60], fmt: fmtTime, faster: 'down', t1: paceView === 'race' && lastRace ? lastRace + 14 * 864e5 : null,
    label: 'Estimated race pace over time, with projection to race day and goal pace' });
}

function renderBlock() {
  const start = db.block.start, runs = db.runs.filter(r => r.date >= start);
  const range = `${fmtDate(start)} to ${fmtDate(runs.map(r => r.date).sort().pop() || start)}`;
  $('block-title').textContent = range; $('zones-title').textContent = range;
  const km = runs.reduce((a, r) => a + r.km, 0), secs = runs.reduce((a, r) => a + r.secs, 0);
  const weeks = {};
  runs.forEach(r => { const k = weekStart(r.date), w = weeks[k] ||= { n: 0, km: 0, secs: 0, long: 0, runs: [] }; w.n++; w.km += r.km; w.secs += r.secs; w.long = Math.max(w.long, r.km); w.runs.push(r); });
  const wk = Object.entries(weeks).sort();
  const ok = wk.filter(([, w]) => w.km > 10);
  const items = [['Runs', runs.length], [`Total ${units}`, fmtDist(km)], ['Total time', fmtTime(secs)], [`Avg per week (${units})`, ok.length ? fmtDist(ok.reduce((a, [, w]) => a + w.km, 0) / ok.length) : '–'],
    ['Longest run', fmtDist(runs.reduce((a, r) => Math.max(a, r.km), 0)) + ' ' + units], ['Total ascent', runs.reduce((a, r) => a + (r.asc || 0), 0) + ' m']];
  $('block-stats').innerHTML = items.map(([l, v]) => `<div class="stat"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('');
  $('block-weeks').innerHTML = '<table><thead><tr><th>Week from</th><th>Runs</th><th>' + units + '</th><th>Time</th><th>Longest</th></tr></thead><tbody>' +
    wk.map(([k, w]) => `<tr><td>${fmtDate(k)}</td><td>${w.n}</td><td class="num">${fmtDist(w.km)}</td><td>${fmtTime(w.secs)}</td><td class="num">${fmtDist(w.long)}</td></tr>`).join('') + '</tbody></table>';

  // time in zones: whole block, then week by week
  const zoneParts = rs => {
    const z = [0, 0, 0, 0, 0]; let below = 0, tot = 0;
    rs.filter(r => r.zones).forEach(r => { r.zones.forEach((s, i) => z[i] += s); below += Math.max(0, r.secs - r.zones.reduce((a, b) => a + b, 0)); tot += r.secs; });
    return { z, below, tot, parts: [[0, below], ...z.map((s, i) => [i + 1, s])].filter(p => p[1] > 0) };
  };
  const bar = zp => `<div class="zbar" role="img" aria-label="Time in HR zones">${zp.parts.map(([n, s]) => `<i class="seg z${n}" style="width:${s / zp.tot * 100}%" title="${n ? 'Z' + n : '<Z1'} ${fmtTime(s)}"></i>`).join('')}</div>`;
  const all = zoneParts(runs), pct = s => Math.round(s / all.tot * 100);
  $('block-zones').innerHTML = all.tot ? bar(all) +
    `<div class="legend">${all.parts.map(([n, s]) => `<span><span class="z z${n}">${n ? 'Z' + n : '<Z1'}</span> ${fmtTime(s)} (${pct(s)}%)</span>`).join('')}</div>` +
    `<p class="muted">Z1–Z2 and below ${pct(all.below + all.z[0] + all.z[1])}%, Z3 ${pct(all.z[2])}%, Z4–Z5 ${pct(all.z[3] + all.z[4])}%. Includes warm-ups, cool-downs and recoveries.</p>` +
    '<h3>Week by week</h3><div class="zweeks">' + wk.map(([k, w]) => { const zp = zoneParts(w.runs); if (!zp.tot) return '';
      const hard = Math.round((zp.z[2] + zp.z[3] + zp.z[4]) / zp.tot * 100);
      return `<div class="zweek"><span>${fmtDate(k).replace(/^\w+, /, '').replace(/ 20\d\d$/, '')}</span>${bar(zp)}<span class="muted">Z3+ ${hard}%</span></div>`; }).join('') + '</div>'
    : '<p class="muted">No zone data.</p>';

  // quality work: rep/effort laps
  const lt = l => l.time.split(':').reduce((a, n) => a * 60 + +n, 0);
  const q = runs.map(r => {
    if (r.type === 'Long' || /^(Easy|Recovery)/.test(r.type)) return null;
    const L = (r.laps || []).filter(l => /^(Rep \d|Effort|Out|Back)/.test(l.label) && !/abandoned/.test(l.label)); if (!L.length) return null;
    const T = L.reduce((a, l) => a + lt(l), 0), K = L.reduce((a, l) => a + l.km, 0);
    return { r, n: L.length, pace: secPerUnit(T / K), hr: L.reduce((a, l) => a + l.hr * lt(l), 0) / T };
  }).filter(Boolean).sort((a, b) => a.r.date < b.r.date ? -1 : 1);
  $('block-quality').innerHTML = '<table><thead><tr><th>Date</th><th>Session</th><th>Reps</th><th>Avg rep pace</th><th>Avg HR</th></tr></thead><tbody>' +
    q.map(x => `<tr><td>${fmtDate(x.r.date)}</td><td>${esc(x.r.type)}</td><td>${x.n}</td><td>${fmtTime(x.pace)}/${units}</td><td>${Math.round(x.hr)} ${zoneBadge(Math.round(x.hr))}</td></tr>`).join('') + '</tbody></table>';

  const easy = runs.filter(r => ['Easy', 'Recovery'].includes(r.type)).sort((a, b) => a.date < b.date ? -1 : 1);
  $('block-easy').innerHTML = '<table><thead><tr><th>Date</th><th>Type</th><th>' + units + '</th><th>Pace</th><th>Avg HR</th><th>Time in Z3+</th></tr></thead><tbody>' +
    easy.map(r => `<tr><td>${fmtDate(r.date)}</td><td>${esc(r.type)}</td><td class="num">${fmtDist(r.km)}</td><td>${fmtPace(r.secs, r.km)}</td><td>${r.hr} ${zoneBadge(r.hr)}</td>
      <td>${r.zones ? Math.round((r.zones[2] + r.zones[3] + r.zones[4]) / r.secs * 100) + '%' : ''}</td></tr>`).join('') + '</tbody></table>';
}

function renderReview() {
  const rv = [...db.reviews].sort((a, b) => a.date < b.date ? 1 : -1);
  $('review-latest').innerHTML = rv.length ? reviewHtml(rv[0]) : '<p class="muted">No review yet.</p>';
  $('review-older').innerHTML = rv.length > 1 ? rv.slice(1).map(r => `<details><summary>${fmtDate(r.date)}: ${esc(r.title)}</summary>${reviewHtml(r)}</details>`).join('') : '<p class="muted">None yet.</p>';
  renderEstimates(); renderCharts(); renderBlock();
}
document.addEventListener('click', e => { const v = e.target.dataset && e.target.dataset.pv; if (v) { paceView = v; renderCharts(); } });

// ---------- trends tab ----------
const WEEKDAY_FMT = { day: 'numeric', month: 'short' };
const weekKeys = (from, to) => { const out = [], d = parseD(from); while (iso(d) <= to) { out.push(iso(d)); d.setDate(d.getDate() + 7); } return out; };
const wkLabel = k => parseD(k).toLocaleDateString('en-GB', WEEKDAY_FMT);
const ZONE_WEIGHT = [1, 2, 3, 4, 5];   // Edwards-style load: minutes in each zone x zone number
const runLoad = r => r.zones ? r.zones.reduce((a, s, i) => a + s / 60 * ZONE_WEIGHT[i], 0) : r.secs / 60 * (zoneOf(r.hr) || 0);

function niceTop(maxV, steps) {
  const step = steps.find(s => maxV * 1.05 / s <= 7) || steps[steps.length - 1];
  return [step, Math.ceil(maxV * 1.05 / step) * step];
}

// vertical bars (optionally stacked) with optional planned (hollow) bars, a line overlay and reference lines
function barChart(el, cats, stacks, o) {
  const W = 640, H = 250, m = { l: 46, r: 16, t: 18, b: 32 }, n = cats.length;
  const totals = cats.map((_, i) => stacks.reduce((a, s) => a + (s.vals[i] || 0), 0));
  const lineVals = o.line ? o.line.vals.filter(v => v != null) : [];
  const [step, top] = niceTop(Math.max(1e-9, ...totals, ...(o.hollow || []), ...lineVals, ...(o.refs || []).map(r => r.v)), o.steps);
  const y = v => m.t + (1 - v / top) * (H - m.t - m.b), bw = (W - m.l - m.r) / n, bx = i => m.l + i * bw + bw * 0.19, bwid = bw * 0.62;
  let g = '', labels = '';
  for (let v = 0; v <= top + 1e-9; v += step) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${o.axisFmt ? o.axisFmt(v) : v}</text>`;
  cats.forEach((c, i) => { if (i % (o.labelEvery || 1) === 0) g += `<text x="${bx(i) + bwid / 2}" y="${H - 10}" text-anchor="middle">${esc(c.label)}</text>`; });
  const acc = new Array(n).fill(0);
  stacks.forEach(s => s.vals.forEach((v, i) => {
    if (!(v > 0)) return;
    g += `<rect x="${bx(i)}" y="${y(acc[i] + v)}" width="${bwid}" height="${y(acc[i]) - y(acc[i] + v)}" class="${s.cls}"><title>${esc(cats[i].label)}: ${esc(s.name)} ${o.fmt(v)}</title></rect>`;
    acc[i] += v;
  }));
  totals.forEach((t, i) => { if (t > 0 && !o.noTotals) labels += `<text class="tot" x="${bx(i) + bwid / 2}" y="${y(t) - 5}" text-anchor="middle">${o.fmt(t)}</text>`; });
  (o.hollow || []).forEach((h, i) => { if (h > totals[i]) g += `<rect x="${bx(i)}" y="${y(h)}" width="${bwid}" height="${y(0) - y(h)}" class="hollow"><title>${esc(cats[i].label)}: planned ${o.fmt(h)}</title></rect>`;
    if (h > totals[i]) labels += `<text class="tot plan" x="${bx(i) + bwid / 2}" y="${y(h) - 5}" text-anchor="middle">${o.fmt(h)} planned</text>`; });
  if (o.line) {
    const pts = o.line.vals.map((v, i) => v == null ? null : [bx(i) + bwid / 2, y(v), v]).filter(Boolean);
    g += `<polyline points="${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}" class="ln c1"/>` + pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" class="dot c1"><title>${esc(o.line.name)} ${o.fmt(p[2])}</title></circle>`).join('');
  }
  (o.refs || []).forEach(r => { g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(r.v)}" y2="${y(r.v)}" class="ref"/>`; labels += `<text class="reflbl" x="${m.l + 4}" y="${y(r.v) - 4}">${esc(r.label)}</text>`; });
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)}">${g}${labels}</svg>`;
}

// lines over categories (e.g. rep 1..4), one series per session
function catLines(el, cats, series, o) {
  const W = 640, H = 230, m = { l: 50, r: 70, t: 14, b: 28 };
  const all = series.flatMap(s => s.vals.filter(v => v != null));
  let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo || 1) * 0.12; lo -= pad; hi += pad;
  const step = o.steps.find(s => (hi - lo) / s <= 6) || o.steps[o.steps.length - 1];
  const x = i => m.l + (cats.length === 1 ? 0 : i / (cats.length - 1)) * (W - m.l - m.r);
  const y = v => o.faster === 'down' ? m.t + (v - lo) / (hi - lo) * (H - m.t - m.b) : m.t + (hi - v) / (hi - lo) * (H - m.t - m.b);
  let g = '', ends = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${o.fmt(v)}</text>`;
  cats.forEach((c, i) => { if (i % (o.labelEvery || 1) === 0 || i === cats.length - 1) g += `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(c)}</text>`; });
  (o.marks || []).forEach(k => { g += `<line x1="${x(k.i)}" x2="${x(k.i)}" y1="${m.t}" y2="${H - m.b}" class="ref"/><text class="reflbl" x="${x(k.i) - 4}" y="${m.t + 10}" text-anchor="end">${esc(k.label)}</text>`; });
  series.forEach(s => {
    const pts = s.vals.map((v, i) => v == null ? null : [x(i), y(v), v, i]).filter(Boolean);
    g += `<polyline points="${pts.map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ')}" class="ln ${s.cls}"/>` +
      pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="4" class="dot ${s.cls}"><title>${esc(s.name)}, ${esc(cats[p[3]])}: ${o.fmt(p[2])}</title></circle>`).join('');
    const l = pts[pts.length - 1]; ends.push({ y: l[1], text: s.name, cls: s.cls, x: l[0] });
  });
  ends.sort((a, b) => a.y - b.y); ends.forEach((e, i) => { if (i && e.y < ends[i - 1].y + 14) e.y = ends[i - 1].y + 14; });   // keep end labels apart
  g += ends.map(e => `<text class="end ${e.cls}" x="${e.x + 9}" y="${e.y + 4}">${esc(e.text)}</text>`).join('');
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label)}">${g}</svg>`;
}

// bars = pace per lap (taller is faster), line = average HR per lap
function lapChart(r) {
  const L = r.laps; if (!L || L.length < 2) return '';
  const W = 640, H = 200, m = { l: 8, r: 44, t: 18, b: 26 }, n = L.length, bw = (W - m.l - m.r) / n, ph = H - m.t - m.b;
  const speed = l => 3600 / Math.max(1, parseTime(l.pace));
  const vmax = Math.max(...L.map(speed));
  const hrs = L.map(l => l.hr), hmin = Math.min(...hrs) - 6, hmax = Math.max(...hrs) + 6;
  const hy = h => m.t + (1 - (h - hmin) / (hmax - hmin)) * ph;
  const short = l => l.label.replace('Warm up', 'WU').replace('Cool down', 'CD').replace('Recovery', 'Rec').replace(/^Rep (\d)( \(abandoned\))?/, 'R$1').replace('Effort ', 'E').replace(/^Run (\d)/, 'Run$1');
  const isWork = l => /^(Rep|Effort|Out|Back|Run \d)/.test(l.label);
  let g = '', labels = '';
  L.forEach((l, i) => {
    const h = speed(l) / vmax * ph * 0.88, x = m.l + i * bw + 3;
    g += `<rect x="${x}" y="${m.t + ph - h}" width="${bw - 6}" height="${h}" rx="2" class="${isWork(l) ? 'lapw' : 'lapr'}"><title>${esc(l.label)}: ${l.pace}/km, ${l.time}, avg HR ${l.hr}</title></rect>`;
    g += `<text x="${x + (bw - 6) / 2}" y="${H - 8}" text-anchor="middle">${esc(short(l))}</text>`;
    if (bw > 36) labels += `<text class="tot" x="${x + (bw - 6) / 2}" y="${m.t + ph - h - 4}" text-anchor="middle">${esc(l.pace)}</text>`;
  });
  g += `<polyline class="laphr" points="${L.map((l, i) => `${(m.l + i * bw + bw / 2).toFixed(1)},${hy(l.hr).toFixed(1)}`).join(' ')}"/>` +
    L.map((l, i) => `<circle class="lapdot" r="3.5" cx="${m.l + i * bw + bw / 2}" cy="${hy(l.hr)}"><title>${esc(l.label)} avg HR ${l.hr}</title></circle>`).join('');
  [hmin + 6, (hmin + hmax) / 2, hmax - 6].forEach(h => { g += `<text class="hraxis" x="${W - m.r + 6}" y="${hy(h) + 4}">${Math.round(h)}</text>`; });
  return `<div class="chart lapchart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Pace and heart rate by lap">${g}${labels}</svg>` +
    `<p class="muted">Bars: pace per lap in min/km (taller is faster). Line: average HR per lap (bpm, right axis).</p></div>`;
}

function renderWeight() {
  const wts = [...(db.weight || [])].sort((a, b) => a.date < b.date ? -1 : 1);
  if (!wts.length) { $('chart-weight').innerHTML = '<p class="muted">No weigh-ins yet.</p>'; return; }
  const first = wts[0], last = wts[wts.length - 1], change = last.kg - first.kg;
  const WG = db.weightGoal, goalRef = WG ? [{ kind: 'ref', name: `Goal ${WG.kg} kg`, pts: [{ t: 0, v: WG.kg }] }] : [];
  lineChart($('chart-weight'), [...goalRef, { kind: 'line', cls: 'c0', endLabel: `${last.kg} kg`, pts: wts.map(w => ({ t: parseD(w.date).getTime(), v: w.kg, tip: `${fmtDate(w.date)}: ${w.kg} kg${w.note ? '. ' + w.note : ''}` })) }],
    { t0: parseD(first.date).getTime() - 14 * 864e5, minSpan: 4, steps: [0.5, 1, 2], fmt: v => v.toFixed(1), faster: 'up', label: 'Body weight over time' });
  const wkLeft = WG ? Math.max(1, (parseD(WG.by) - parseD(today())) / (7 * 864e5)) : 0;
  $('weight-note').textContent = wts.length > 1 ? `${wts.length} weigh-ins since ${fmtDate(first.date)}. Change: ${change > 0 ? '+' : ''}${change.toFixed(1)} kg.` : `One weigh-in so far: ${last.kg} kg on ${fmtDate(last.date)}.`;
  if (WG) $('weight-note').textContent += ` Goal ${WG.kg} kg by ${fmtDate(WG.by)}: ${(last.kg - WG.kg).toFixed(1)} kg to go, about ${((last.kg - WG.kg) / wkLeft).toFixed(2)} kg a week. ${WG.note}`;
}
function renderBp() {
  const bp = [...(db.bp || [])].sort((a, b) => a.date < b.date ? -1 : 1);
  if (!bp.length) { $('chart-bp').innerHTML = '<p class="muted">No readings yet.</p>'; return; }
  const last = bp[bp.length - 1], tip = (b, k) => `${fmtDate(b.date)}: ${b.sys}/${b.dia}${b.note ? '. ' + b.note : ''}`;
  lineChart($('chart-bp'), [
    { kind: 'line', cls: 'c1', endLabel: `${last.sys} sys`, pts: bp.map(b => ({ t: parseD(b.date).getTime(), v: b.sys, tip: tip(b) })) },
    { kind: 'line', cls: 'c2', endLabel: `${last.dia} dia`, pts: bp.map(b => ({ t: parseD(b.date).getTime(), v: b.dia, tip: tip(b) })) }],
    { t0: parseD(bp[0].date).getTime() - 14 * 864e5, minSpan: 60, steps: [5, 10, 20], fmt: v => v.toFixed(0), faster: 'up', label: 'Blood pressure over time' });
  $('bp-note').textContent = `${bp.length} reading${bp.length > 1 ? 's' : ''}. Latest ${last.sys}/${last.dia} on ${fmtDate(last.date)}${last.note ? ' (' + last.note + ')' : ''}.`;
}
function renderPeakFlow() {
  const P = db.peakflow || {}, pf = [...(P.readings || [])].sort((a, b) => a.date < b.date ? -1 : 1);
  if (!pf.length) { $('chart-pef').innerHTML = '<p class="muted">No readings yet.</p>'; return; }
  const last = pf[pf.length - 1], tip = r => `${fmtDate(r.date)}: ${r.lpm} L/min${r.note ? '. ' + r.note : ''}`;
  const refs = P.best ? [[1, 'Best ' + P.best], [0.8, '80%'], [0.5, '50%']].map(([f, n]) => ({ kind: 'ref', name: n, pts: [{ t: 0, v: Math.round(P.best * f) }] })) : [];
  lineChart($('chart-pef'), [...refs, { kind: 'line', cls: 'c3', endLabel: `${last.lpm} L/min`, pts: pf.map(r => ({ t: parseD(r.date).getTime(), v: r.lpm, tip: tip(r) })) }],
    { t0: parseD(pf[0].date).getTime() - 14 * 864e5, minSpan: 100, steps: [10, 20, 50], fmt: v => v.toFixed(0), faster: 'up', label: 'Peak flow over time' });
  $('pef-note').textContent = `${pf.length} reading${pf.length > 1 ? 's' : ''}. Latest ${last.lpm} L/min on ${fmtDate(last.date)}${last.note ? ' (' + last.note + ')' : ''}.` +
    (P.best ? ` Personal best ${P.best}, so the latest is ${Math.round(100 * last.lpm / P.best)}% of best.` : ' Personal best not set yet, so no green, amber or red bands.');
}
function renderNutrition() {
  const N = (db.meals || {}).nutrition; if (!N) return;
  const K = N.keys, sum = (f, k) => N.items.filter(f).reduce((a, i) => a + i[2 + K.indexOf(k)], 0), kg = (db.weight && db.weight.length) ? db.weight[db.weight.length - 1].kg : null;
  const r1 = v => v >= 100 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '');
  const meals = ['Breakfast', 'Lunch', 'Dinner'], cols = [['kcal', 'kcal'], ['p', 'Protein g'], ['c', 'Carbs g'], ['f', 'Fat g'], ['fib', 'Fibre g']];
  const row = (label, f, bold) => `<tr><td>${bold ? '<b>' : ''}${esc(label)}${bold ? '</b>' : ''}</td>${cols.map(([k]) => `<td class="num">${bold ? '<b>' : ''}${r1(sum(f, k))}${bold ? '</b>' : ''}</td>`).join('')}</tr>`;
  const T = sum(() => true, 'kcal'), R = {};
  (N.ranges || []).forEach(r => {
    const v = sum(() => true, r.k); let lo, hi, rng;
    if (r.perKg && kg) { lo = r.perKg[0] * kg; hi = r.perKg[1] * kg; rng = `${Math.round(lo)} to ${Math.round(hi)} g`; }
    else if (r.pctEnergy) { lo = r.pctEnergy[0] / 900 * T; hi = r.pctEnergy[1] / 900 * T; rng = `${Math.round(lo)} to ${Math.round(hi)} g`; }
    else if (r.min) { lo = r.min; hi = Infinity; rng = `${r.min} g or more`; }
    else return;
    R[r.k] = { rng, st: v < lo ? 'Low' : v > hi ? 'High' : 'OK', r };
  });
  $('nut-macros').innerHTML = `<table><thead><tr><th>Meal</th>${cols.map(c => `<th class="num">${c[1]}</th>`).join('')}</tr></thead><tbody>` + meals.map(m => row(m, i => i[0] === m)).join('') + row('Total', () => true, true) +
    `<tr><td>Healthy range</td>${cols.map(([k]) => `<td class="num">${R[k] ? R[k].rng : '<span class="muted">not rated</span>'}</td>`).join('')}</tr>` +
    `<tr><td><b>Verdict</b></td>${cols.map(([k]) => `<td class="num">${R[k] ? `<span class="st st-${R[k].st}">${R[k].st}</span>` : ''}</td>`).join('')}</tr></tbody></table>` +
    (kg ? `<p class="muted">At ${kg} kg that is ${(sum(() => true, 'p') / kg).toFixed(1)} g protein, ${(sum(() => true, 'c') / kg).toFixed(1)} g carbs and ${(sum(() => true, 'f') / kg).toFixed(1)} g fat per kg. Energy split: ${Math.round(400 * sum(() => true, 'p') / T)}% protein, ${Math.round(400 * sum(() => true, 'c') / T)}% carbs, ${Math.round(900 * sum(() => true, 'f') / T)}% fat.</p>` : '') +
    '<ul class="muted">' + (N.ranges || []).map(r => `<li><b>${esc(r.label)}:</b> ${esc(r.note)}</li>`).join('') + '<li><b>Energy:</b> not rated. It depends on the training day, and your weight is steady, so total intake is probably higher than the meals listed here.</li></ul>';
  $('nut-micros').innerHTML = '<table><thead><tr><th>Nutrient</th><th class="num">From food</th><th class="num">Supplement</th><th class="num">Total a day</th><th class="num">Target</th><th class="num">Of target</th><th>Verdict</th></tr></thead><tbody>' +
    Object.keys(N.targets).map(k => { const f = sum(() => true, k), s = (N.supplements || {})[k] || 0, v = f + s, [t, u] = N.targets[k], pc = 100 * v / t, st = pc >= 100 ? 'OK' : pc >= 70 ? 'Watch' : 'Low';
      return `<tr><td><b>${esc(N.labels[k])}</b></td><td class="num">${r1(f)} ${u}</td><td class="num">${s ? '+' + s + ' ' + u : ''}</td><td class="num"><b>${r1(v)} ${u}</b></td><td class="num">${t} ${u}</td><td class="num">${pc > 500 ? '>500%' : Math.round(pc) + '%'}</td><td><span class="st st-${st}">${st}</span></td></tr>`; }).join('') + '</tbody></table>';
  $('nut-items').innerHTML = '<table><thead><tr><th>Food</th><th class="num">kcal</th><th class="num">Protein</th><th class="num">Carbs</th><th class="num">Fat</th></tr></thead><tbody>' +
    N.items.map(i => `<tr><td>${esc(i[1])}</td><td class="num">${i[2]}</td><td class="num">${i[3]}</td><td class="num">${i[4]}</td><td class="num">${i[5]}</td></tr>`).join('') + '</tbody></table>';
  $('nut-notes').innerHTML = N.notes.map(x => `<li>${esc(x)}</li>`).join('');
  $('nut-assume').innerHTML = N.assumptions.map(x => `<li>${esc(x)}</li>`).join('');
}
function renderSupplements() {
  const S = db.supplements || [];
  $('c-supp').innerHTML = S.length ? '<table><thead><tr><th>Supplement</th><th>Dose</th><th>When</th><th>Why</th></tr></thead><tbody>' + S.map(s => `<tr><td><b>${esc(s.name)}</b><br><span class="muted">from ${fmtDate(s.start)}</span></td><td>${esc(s.dose)}</td><td class="notes">${esc(s.when)}</td><td class="notes">${esc(s.why)}${s.note ? `<br><span class="muted">${esc(s.note)}</span>` : ''}</td></tr>`).join('') + '</tbody></table>' : '<p class="muted">None.</p>';
}
function renderPacking() {
  const P = db.packing; if (!P) return;
  let saved = {}; try { saved = JSON.parse(localStorage.getItem('packed') || '{}'); } catch (e) { }
  const key = (g, i) => g + '|' + i, total = P.groups.reduce((a, g) => a + g.items.length, 0);
  const packedItems = g => g.name === 'Luggage' ? [] : g.items.filter(i => !i[4]);
  const gw = g => packedItems(g).reduce((a, i) => a + i[1] * (i[2] || 0), 0), gv = g => packedItems(g).reduce((a, i) => a + i[1] * (i[3] || 0), 0);
  const kgf = v => (v / 1000).toFixed(1) + ' kg', lf = v => (v / 1000).toFixed(1) + ' L';
  const update = () => { const n = Object.values(saved).filter(Boolean).length; $('pack-count').textContent = `${n} of ${total} packed`; buildSum();
    P.groups.forEach(g => { const c = g.items.filter(i => saved[key(g.name, i[0])]).length; document.querySelectorAll('.gcount').forEach(e => { if (e.dataset.g === g.name) e.textContent = `${c} of ${g.items.length}` + (g.name === 'Luggage' ? '' : `, ${kgf(tk(g, 2))} ticked`); }); }); };
  $('pack-intro').textContent = P.intro;
  const li = (g, i) => `<li><label><input type="checkbox" data-k="${esc(key(g.name, i[0]))}"${saved[key(g.name, i[0])] ? ' checked' : ''}> <span>${esc(i[0])}${i[1] > 1 ? ` x ${i[1]}` : ''} <span class="muted">${i[2] ? Math.round(i[1] * i[2]) + ' g' + (i[3] ? ', ' + Math.round(i[1] * i[3]) + ' ml' : '') : ''}${i[4] ? ' (worn, not counted)' : ''}</span></span></label></li>`;
  $('pack-list').innerHTML = P.groups.map(g => `<h3>${esc(g.name)} <span class="muted gcount" data-g="${esc(g.name)}"></span> <span class="muted">${g.name === 'Luggage' ? '' : kgf(gw(g)) + ', ' + lf(gv(g))}</span></h3><ul class="pack">` + g.items.filter(i => !i[4]).map(i => li(g, i)).join('') + '</ul>' +
    (g.items.some(i => i[4]) ? '<h4>Worn on the way</h4><ul class="pack">' + g.items.filter(i => i[4]).map(i => li(g, i)).join('') + '</ul>' : '')).join('');
  const tk = (g, f) => packedItems(g).filter(i => saved[key(g.name, i[0])]).reduce((a, i) => a + i[1] * (i[f] || 0), 0);
  const buildSum = () => {
    const luggage = P.groups.find(g => g.name === 'Luggage'), caseTicked = n => luggage && saved[key('Luggage', luggage.items[n][0])] ? 3500 : 0;
    const sc = (P.suitcases || []).map((s, n) => ({ s, w: s.groups.reduce((a, nm) => a + gw(P.groups.find(g => g.name === nm)), 0) + 3500, t: s.groups.reduce((a, nm) => a + tk(P.groups.find(g => g.name === nm), 2), 0) + caseTicked(n) }));
    const tkAll = P.groups.reduce((a, g) => a + tk(g, 2), 0), tvAll = P.groups.reduce((a, g) => a + tk(g, 3), 0);
    $('pack-sum').innerHTML = '<table><thead><tr><th>Person</th><th class="num">Items</th><th class="num">Weight</th><th class="num">Volume</th><th class="num">Ticked weight</th><th class="num">Ticked volume</th></tr></thead><tbody>' + P.groups.filter(g => g.name !== 'Luggage').map(g => `<tr><td><b>${esc(g.name)}</b></td><td class="num">${packedItems(g).length}</td><td class="num">${kgf(gw(g))}</td><td class="num">${lf(gv(g))}</td><td class="num">${kgf(tk(g, 2))}</td><td class="num">${lf(tk(g, 3))}</td></tr>`).join('') +
      `<tr><td><b>Everyone</b></td><td class="num"><b>${P.groups.reduce((a, g) => a + packedItems(g).length, 0)}</b></td><td class="num"><b>${kgf(P.groups.reduce((a, g) => a + gw(g), 0))}</b></td><td class="num"><b>${lf(P.groups.reduce((a, g) => a + gv(g), 0))}</b></td><td class="num"><b>${kgf(tkAll)}</b></td><td class="num"><b>${lf(tvAll)}</b></td></tr></tbody></table>` +
      (sc.length ? '<h3>Suitcases</h3><table><thead><tr><th>Suitcase</th><th class="num">Estimate with empty case</th><th class="num">Ticked so far</th><th class="num">Last trip, weighed</th></tr></thead><tbody>' + sc.map(x => `<tr><td>${esc(x.s.name)}</td><td class="num">${kgf(x.w)}</td><td class="num"><b>${kgf(x.t)}</b></td><td class="num">${x.s.last} kg</td></tr>`).join('') + '</tbody></table><p class="muted">Tick the suitcase itself under Luggage to add its 3.5 kg empty weight to "Ticked so far". Worn items are never counted.</p>' : '') +
      `<p class="muted">${esc(P.note || '')}</p>`;
    $('pack-count').textContent = `${Object.values(saved).filter(Boolean).length} of ${total} packed, ${kgf(tkAll + caseTicked(0) + caseTicked(1))} ticked`;
  };
  const L = P.lastTrip;
  $('pack-last').innerHTML = L ? '<table><thead><tr><th>Item</th><th class="num">Weight</th><th>Notes</th></tr></thead><tbody>' + L.rows.map(r => `<tr><td>${esc(r[0])}</td><td class="num">${r[1]} kg</td><td class="notes">${esc(r[2])}</td></tr>`).join('') +
    `<tr><td><b>Both suitcases, contents only</b></td><td class="num"><b>${(L.rows[0][1] + L.rows[1][1] - 2 * L.suitcaseEmpty).toFixed(1)} kg</b></td><td class="notes">This list now estimates ${kgf(P.groups.reduce((a, g) => a + gw(g), 0))} in total. That includes items that probably went in hand luggage (phones, passports, snacks, bottles) and some double counting, so it should come out higher than what was in the suitcases.</td></tr></tbody></table><p class="muted">${esc(L.note)}</p>` : '';
  $('pack-sugg').innerHTML = (P.suggestions || []).map(s => `<li>${esc(s)}</li>`).join('');
  $('pack-list').onchange = e => { const k = e.target.dataset.k; if (!k) return; saved[k] = e.target.checked; try { localStorage.setItem('packed', JSON.stringify(saved)); } catch (x) { } update(); };
  $('pack-clear').onclick = () => { saved = {}; try { localStorage.removeItem('packed'); } catch (x) { } renderPacking(); };
  update();
}
function renderNT() {
  const N = db.nt; if (!N) return;
  const V = {}; (N.visited || []).forEach(v => { const [n, d] = Array.isArray(v) ? v : [v, '']; V[n] = d || true; });
  const all = [...new Set(N.counties.flatMap(c => c.places))];
  const q = ($('nt-search').value || '').toLowerCase(), mode = $('nt-filter').value || 'all';
  const show = p => (!q || p.toLowerCase().includes(q)) && (mode === 'all' || (mode === 'visited') === !!V[p]);
  const n = all.filter(p => V[p]).length;
  $('nt-count').textContent = `${n} of ${all.length} visited (${(100 * n / all.length).toFixed(1)}%)`;
  $('nt-note').textContent = N.note + ' Source: ' + N.source + '.';
  const countries = [...new Set(N.counties.map(c => c.country || 'England'))];
  $('nt-list').innerHTML = countries.map(co => {
    const cs = N.counties.filter(c => (c.country || 'England') === co), ps0 = [...new Set(cs.flatMap(c => c.places))];
    const body = cs.map(c => {
      const vis = c.places.filter(p => V[p]).length, ps = c.places.filter(show);
      if (!ps.length) return '';
      return `<details${q || mode !== 'all' ? ' open' : ''}><summary>${esc(c.name)} <span class="muted">${vis} of ${c.places.length}</span></summary><ul class="pack">${ps.map(p => `<li class="${V[p] ? 'ntyes' : 'ntno'}"><span class="ntmark">${V[p] ? '&#10003;' : '&#9675;'}</span> ${esc(p)}${typeof V[p] === 'string' ? ` <span class="muted">${fmtDate(V[p])}</span>` : ''}</li>`).join('')}</ul></details>`;
    }).join('');
    return body ? `<h3>${esc(co)} <span class="muted">${ps0.filter(p => V[p]).length} of ${ps0.length}</span></h3>${body}` : '';
  }).join('') || '<p class="muted">Nothing matches.</p>';
  $('nt-search').oninput = renderNT; $('nt-filter').onchange = renderNT;
}
// ---------- Wrapped graphics (bullet-journal style spreads) ----------
const gHash = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const gPal = ['#ff7a33', '#5cc98a', '#5b8def', '#e05d7b', '#f2c14e', '#9b7bd8', '#3fb8c4', '#d9824b', '#8bbf5a', '#c77dba'];
const gWrap = (s, n) => { const out = []; let line = ''; String(s).split(/\s+/).forEach(w => { if ((line + ' ' + w).trim().length > n && line) { out.push(line); line = w; } else line = (line + ' ' + w).trim(); }); if (line) out.push(line); return out; };
const gPanel = (id, title, svg, cap, wide) => `<div class="gfx${wide ? ' gfx-wide' : ''}" data-g="${id}"><h3>${esc(title)}</h3><div class="gfx-svg">${svg}</div>${cap ? `<p class="muted">${cap}</p>` : ''}</div>`;
const gSvg = (w, h, body, label) => `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${esc(label)}">${body}</svg>`;
const gT = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.fs || 11}" fill="${o.fill || 'currentColor'}" text-anchor="${o.a || 'middle'}"${o.w ? ` font-weight="${o.w}"` : ''}${o.op ? ` opacity="${o.op}"` : ''}>${esc(s)}</text>`;

function wrappedGfx(y, R) {
  const t = today(), out = [], ys = String(y), pad2 = n => String(n).padStart(2, '0');
  const kmByDay = {}; R.forEach(r => { kmByDay[r.date] = (kmByDay[r.date] || 0) + r.km; });

  // 1. year in pixels
  {
    const cell = 15, gap = 2, L = 34, T = 18, cols = ['#2a313e', '#2e6b4f', '#3f9a6b', '#5cc98a', '#a7e8b8', '#ffd166'];
    const lvl = k => !k ? 0 : k < 5 ? 1 : k < 10 ? 2 : k < 15 ? 3 : k < 21 ? 4 : 5;
    let b = '';
    for (let d = 1; d <= 31; d++) if (d === 1 || d % 5 === 0) b += gT(L + (d - 1) * (cell + gap) + cell / 2, T - 6, d, { fs: 9, fill: 'var(--muted)' });
    for (let m = 0; m < 12; m++) {
      const yy = T + m * (cell + gap); b += gT(L - 6, yy + cell - 3, parseD(`${ys}-${pad2(m + 1)}-01`).toLocaleDateString('en-GB', { month: 'short' }), { fs: 10, a: 'end', fill: 'var(--muted)' });
      const dim = new Date(y, m + 1, 0).getDate();
      for (let d = 1; d <= dim; d++) {
        const ds = `${ys}-${pad2(m + 1)}-${pad2(d)}`, k = kmByDay[ds] || 0, fut = ds > t, x = L + (d - 1) * (cell + gap);
        b += fut ? `<rect x="${x + .5}" y="${yy + .5}" width="${cell - 1}" height="${cell - 1}" rx="3" fill="none" stroke="#2a313e"/>`
          : `<rect x="${x}" y="${yy}" width="${cell}" height="${cell}" rx="3" fill="${cols[lvl(k)]}"><title>${fmtDate(ds)}: ${k ? k.toFixed(1) + ' km' : 'no run'}</title></rect>`;
      }
    }
    const lab = ['Rest', 'Under 5 km', '5-10', '10-15', '15-21', '21+'], ly = T + 12 * (cell + gap) + 10;
    lab.forEach((s, i) => { const x = L + i * 82; b += `<rect x="${x}" y="${ly}" width="12" height="12" rx="3" fill="${cols[i]}"/>` + gT(x + 17, ly + 10, s, { fs: 10, a: 'start', fill: 'var(--muted)' }); });
    const days = Object.keys(kmByDay).filter(d => d.startsWith(ys)).length;
    out.push(gPanel('pixels', `Year in pixels ${y}`, gSvg(L + 31 * (cell + gap), ly + 18, b, 'Year in pixels: one square per day, coloured by distance run'),
      `One square per day, coloured by how far you ran. ${days} running days. Gold is 21 km or more. Hover a square for the day.`, true));
  }

  // 2. habit tracker (this month)
  {
    const mo = t.slice(0, 7), dim = new Date(+mo.slice(0, 4), +mo.slice(5, 7), 0).getDate(), cell = 16, L = 78, T = 18;
    const yogaG = ((db.yearGoals || []).find(x => x.year === +mo.slice(0, 4)) || { goals: [] }).goals.find(g => g.auto === 'yoga') || {};
    const yogaD = new Set([...(yogaG.log || []).map(x => x[0]), ...rtAllLog().filter(r => /^yoga/.test(r.rid) && !r.stopped).map(r => r.date)]);
    const rows = [['Ran', d => db.runs.some(r => r.date === d), '#5cc98a'], ['Yoga', d => yogaD.has(d), '#9b7bd8'],
      ['Weighed', d => (db.weight || []).some(w => w.date === d), '#5b8def'], ['Peak flow', d => ((db.peakflow || {}).readings || []).some(p => p.date === d), '#f2c14e'],
      ['Resting HR', d => ((db.garmin || {}).rhrDaily || []).some(x => x[0] === d), '#e05d7b']];
    let b = '';
    for (let d = 1; d <= dim; d++) b += gT(L + (d - 1) * cell + cell / 2, T - 6, d, { fs: 8, fill: 'var(--muted)' });
    rows.forEach(([name, fn, col], i) => {
      const yy = T + i * (cell + 4); let n = 0;
      for (let d = 1; d <= dim; d++) {
        const ds = `${mo}-${pad2(d)}`, cx = L + (d - 1) * cell + cell / 2, cy = yy + cell / 2;
        if (ds > t) { b += `<circle cx="${cx}" cy="${cy}" r="5" fill="none" stroke="#2a313e"/>`; continue; }
        const ok = fn(ds); if (ok) n++;
        b += ok ? `<circle cx="${cx}" cy="${cy}" r="6" fill="${col}"><title>${name}: ${fmtDate(ds)}</title></circle>` : `<circle cx="${cx}" cy="${cy}" r="2" fill="#3a4252"/>`;
      }
      b += gT(L - 8, yy + cell - 4, name, { fs: 11, a: 'end' }) + gT(L + dim * cell + 8, yy + cell - 4, n, { fs: 11, a: 'start', w: 600, fill: col });
    });
    const mName = parseD(mo + '-01').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    out.push(gPanel('habits', `Habit tracker: ${mName}`, gSvg(L + dim * cell + 30, T + rows.length * (cell + 4), b, 'Habit tracker for this month'),
      'A dot for each day something was done or logged. Totals on the right. Starts a fresh month on the 1st.', true));
  }

  // 3. the journey north
  const totKm = R.reduce((a, r) => a + r.km, 0);
  {
    const W0 = db.wrapped || {}, stops = W0.route || [], maxK = stops.length ? stops[stops.length - 1][1] : totKm, Wd = 700, L = 20, Rr = 30, yL = 70;
    const X = k => L + Math.min(k, maxK) / maxK * (Wd - L - Rr);
    let b = `<line x1="${X(0)}" y1="${yL}" x2="${X(maxK)}" y2="${yL}" stroke="#2a313e" stroke-width="6" stroke-linecap="round"/>` +
      `<line x1="${X(0)}" y1="${yL}" x2="${X(totKm)}" y2="${yL}" stroke="var(--accent)" stroke-width="6" stroke-linecap="round"/>`;
    stops.forEach(([n, k], i) => { const x = X(k), up = i % 2 === 0, done = totKm >= k;
      b += `<circle cx="${x}" cy="${yL}" r="5" fill="${done ? 'var(--accent)' : 'var(--card)'}" stroke="${done ? 'var(--accent)' : '#4a5366'}" stroke-width="2"/>` +
        gT(x, up ? yL - 16 : yL + 24, n, { fs: 10, fill: done ? 'var(--text)' : 'var(--muted)' }) + gT(x, up ? yL - 4 - 24 : yL + 36, k + ' km', { fs: 8, fill: 'var(--muted)' }); });
    const xr = X(totKm);
    b += `<circle cx="${xr}" cy="${yL}" r="9" fill="var(--accent)"/><text x="${xr}" y="${yL + 4}" font-size="10" text-anchor="middle" fill="#fff">🏃</text>`;
    const next = stops.find(s => s[1] > totKm);
    out.push(gPanel('journey', 'How far is 836 km?'.replace('836', Math.round(totKm)), gSvg(Wd, 115, b, 'Distance run this year drawn as a journey north from Bath'),
      `Your ${Math.round(totKm)} km as the crow flies from Bath${next ? `: ${Math.round(next[1] - totKm)} km short of ${esc(next[0])}` : ''}. ${esc(W0.routeNote || '')}`, true));
  }

  // 4. mountains climbed
  {
    const asc = R.reduce((a, r) => a + (r.asc || 0), 0), ev = 8849, n = asc / ev, Wd = 330, H = 170, base = 150, pw = 130;
    let b = '';
    for (let i = 0; i < Math.max(1, Math.ceil(n)); i++) {
      const x0 = 15 + i * (pw + 20), f = Math.min(1, n - i), id = `mc${i}`, tip = `${x0 + pw / 2},${base - 120}`;
      b += `<clipPath id="${id}"><rect x="${x0}" y="${base - 120 * f}" width="${pw}" height="${120 * f}"/></clipPath>` +
        `<polygon points="${x0},${base} ${tip} ${x0 + pw},${base}" fill="#2a313e"/>` +
        `<polygon points="${x0},${base} ${tip} ${x0 + pw},${base}" fill="#5b8def" clip-path="url(#${id})"/>` +
        `<polygon points="${x0 + pw / 2 - 18},${base - 120 + 26} ${tip} ${x0 + pw / 2 + 18},${base - 120 + 26} ${x0 + pw / 2 + 8},${base - 120 + 32} ${x0 + pw / 2},${base - 120 + 24} ${x0 + pw / 2 - 8},${base - 120 + 32}" fill="#fff" opacity=".85"/>` +
        gT(x0 + pw / 2, base + 14, f >= 1 ? 'Everest' : Math.round(f * 100) + '% of Everest', { fs: 10, fill: 'var(--muted)' });
    }
    b = `<line x1="0" y1="${base}" x2="${Wd}" y2="${base}" stroke="#4a5366"/>` + b;
    out.push(gPanel('climb', 'Mountains climbed', gSvg(Wd, H, b, 'Metres climbed this year compared with Everest'),
      `${Math.round(asc).toLocaleString('en-GB')} m of climbing: ${n.toFixed(2)} Everests, or ${(asc / 1345).toFixed(1)} Ben Nevises.`));
  }

  // 5. goal rings and countdowns
  {
    const rows = (typeof yearGoalRows === 'function' ? yearGoalRows(y) : []).filter(x => x.g.target && x.v != null);
    const races = (db.goals || []).filter(g => g.date >= t).sort((a, b) => a.date < b.date ? -1 : 1);
    const r0 = 34, C = 2 * Math.PI * r0, step = 108; let b = '', i = 0;
    rows.forEach(x => { const cx = 50 + i * step, cy = 50, p = Math.min(1, x.v / x.g.target), col = gPal[i % gPal.length];
      b += `<circle cx="${cx}" cy="${cy}" r="${r0}" fill="none" stroke="#2a313e" stroke-width="9"/><circle cx="${cx}" cy="${cy}" r="${r0}" fill="none" stroke="${col}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${C * p} ${C}" transform="rotate(-90 ${cx} ${cy})"/>` +
        gT(cx, cy + 2, Math.round(p * 100) + '%', { fs: 15, w: 700 }) + gT(cx, cy + 16, `${x.v.toLocaleString('en-GB')} / ${x.g.target.toLocaleString('en-GB')}`, { fs: 8, fill: 'var(--muted)' }) +
        gWrap(x.g.label, 16).map((l, j) => gT(cx, cy + r0 + 20 + j * 12, l, { fs: 10 })).join(''); i++; });
    races.forEach(g => { const cx = 50 + i * step, cy = 50, days = Math.round((parseD(g.date) - parseD(t)) / 864e5);
      b += `<circle cx="${cx}" cy="${cy}" r="${r0}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-dasharray="4 4"/>` + gT(cx, cy + 4, days, { fs: 20, w: 700 }) + gT(cx, cy + 18, 'days', { fs: 9, fill: 'var(--muted)' }) +
        gT(cx, cy + r0 + 20, `${g.event === 'Half marathon' ? 'HM' : g.event} ${g.target}`, { fs: 10 }) + gT(cx, cy + r0 + 32, fmtDate(g.date).replace(/^\w+, /, ''), { fs: 9, fill: 'var(--muted)' }); i++; });
    if (i) out.push(gPanel('rings', `${y} goals and race countdown`, gSvg(i * step, 140, b, 'Progress rings for this year\'s goals and countdowns to race day'),
      'Rings show progress on this year\'s goals. Dashed circles count down to the 2027 races.', true));
  }

  // 6. National Trust passport
  {
    const vs = ((db.nt || {}).visited || []).map(v => Array.isArray(v) ? v : [v, '']).filter(v => (v[1] || '').startsWith(ys)).sort((a, b) => a[1] < b[1] ? -1 : 1);
    if (vs.length) {
      const per = 4, sw = 120, sh = 118; let b = '';
      vs.forEach(([n, d], i) => { const cx = 60 + (i % per) * sw, cy = 58 + Math.floor(i / per) * sh, col = gPal[gHash(n) % gPal.length], rot = (gHash(n) % 21) - 10, lines = gWrap(n.replace(/,.*$/, ''), 13).slice(0, 3);
        b += `<g transform="rotate(${rot} ${cx} ${cy})" opacity=".92"><circle cx="${cx}" cy="${cy}" r="50" fill="none" stroke="${col}" stroke-width="3"/><circle cx="${cx}" cy="${cy}" r="43" fill="none" stroke="${col}" stroke-width="1" stroke-dasharray="3 3"/>` +
          gT(cx, cy - 26, '★ NATIONAL TRUST ★', { fs: 6, fill: col }) + lines.map((l, j) => gT(cx, cy - (lines.length - 1) * 6 + j * 12 + 2, l, { fs: 10, w: 700, fill: col })).join('') +
          gT(cx, cy + 32, d ? fmtDate(d).replace(/^\w+, /, '') : '', { fs: 8, fill: col }) + `<title>${esc(n)}${d ? ', ' + fmtDate(d) : ''}</title></g>`; });
      out.push(gPanel('passport', `National Trust passport ${y}`, gSvg(Math.min(vs.length, per) * sw, Math.ceil(vs.length / per) * sh, b, 'National Trust places visited this year as passport stamps'),
        `${vs.length} places stamped this year, in date order.`));
    }
  }

  // 7. record wall
  {
    const al = ((db.media || {}).items || []).filter(i => i.type === 'Music' && ((i.released || '').startsWith(ys) || (i.note || '').includes(ys))).sort((a, b) => (a.released || '9') < (b.released || '9') ? -1 : 1);
    if (al.length) {
      const per = 7, cw = 100, ch = 128; let b = '';
      al.forEach((a, i) => { const cx = 50 + (i % per) * cw, cy = 48 + Math.floor(i / per) * ch, col = gPal[gHash(a.title + a.creator) % gPal.length];
        b += `<g><title>${esc(a.title)}, ${esc(a.creator)}${a.released ? ', ' + fmtDate(a.released) : ''}</title><circle cx="${cx}" cy="${cy}" r="42" fill="#0b0d11"/>` +
          [36, 30, 24].map(r => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#22262e" stroke-width="1"/>`).join('') +
          `<path d="M${cx - 30} ${cy - 22} A 38 38 0 0 1 ${cx + 10} ${cy - 37}" stroke="#fff" stroke-opacity=".12" stroke-width="3" fill="none"/>` +
          `<circle cx="${cx}" cy="${cy}" r="15" fill="${col}"/><circle cx="${cx}" cy="${cy}" r="2" fill="#0b0d11"/>` +
          gWrap(a.title, 15).slice(0, 2).map((l, j) => gT(cx, cy + 56 + j * 11, l, { fs: 9, w: 600 })).join('') + gT(cx, cy + 79, a.creator.replace(/ \(.*\)/, '').slice(0, 18), { fs: 8, fill: 'var(--muted)' }) + '</g>'; });
      out.push(gPanel('records', `Record wall ${y}`, gSvg(Math.min(al.length, per) * cw, Math.ceil(al.length / per) * ch, b, 'Albums saved this year as vinyl records'),
        `${al.length} albums from ${y}, in release order. Hover a record for details.`, true));
    }
  }

  // 8. TV tracker
  {
    const tv = ((db.media || {}).items || []).filter(i => i.type === 'TV' && i.status === 'Finished' && ((i.finished || '').startsWith(ys) || (i.highlight || '').includes(ys)))
      .sort((a, b) => (b.rating || 0) - (a.rating || 0));
    if (tv.length) {
      const per = 5, cw = 132, ch = 112, col = r => !r ? '#3a4252' : r >= 4.5 ? '#ffd166' : r >= 4 ? '#5cc98a' : r >= 3.5 ? '#3fb8c4' : r >= 3 ? '#5b8def' : '#e05d7b'; let b = '';
      tv.forEach((s, i) => { const x = 8 + (i % per) * cw, y0 = 14 + Math.floor(i / per) * ch, c = col(s.rating), lines = gWrap(s.title, 14).slice(0, 2);
        b += `<g><title>${esc(s.title)}${s.series ? ', ' + esc(s.series) : ''}${s.rating ? ': ' + s.rating : ''}</title>` +
          `<line x1="${x + 46}" y1="${y0}" x2="${x + 58}" y2="${y0 + 10}" stroke="#4a5366" stroke-width="2"/><line x1="${x + 70}" y1="${y0}" x2="${x + 58}" y2="${y0 + 10}" stroke="#4a5366" stroke-width="2"/>` +
          `<rect x="${x}" y="${y0 + 10}" width="116" height="66" rx="8" fill="#0f1218" stroke="${c}" stroke-width="3"/>` +
          lines.map((l, j) => gT(x + 58, y0 + 38 + j * 13 - (lines.length - 1) * 6, l, { fs: 10, w: 700, fill: c })).join('') +
          gT(x + 58, y0 + 66, (s.series || '').replace(/^Season /, 'S').replace(/^Series /, 'S').slice(0, 20), { fs: 8, fill: 'var(--muted)' }) +
          `<rect x="${x + 50}" y="${y0 + 76}" width="16" height="5" fill="#4a5366"/>` +
          gT(x + 58, y0 + 94, s.rating ? '★'.repeat(Math.floor(s.rating)) + (s.rating % 1 >= .5 ? '½' : '') + ' ' + s.rating : 'not rated', { fs: 9, fill: c }) + '</g>'; });
      out.push(gPanel('tv', `TV tracker ${y}`, gSvg(Math.min(tv.length, per) * cw + 8, Math.ceil(tv.length / per) * ch + 8, b, 'TV seasons finished this year, coloured by rating'),
        'Every season finished this year, best first. Gold 4.5+, green 4+, teal 3.5+, blue 3+, red below.', true));
    }
  }

  // 9. shoe life gauge
  {
    const sh = (db.shoes || []).filter(s => s.km).map(s => {
      const m = /(?:limit|of) ([\d,]+)/.exec(s.notes || ''), life = m ? +m[1].replace(/,/g, '') : 800;
      const km = s.status === 'In use' ? s.km + db.runs.filter(r => r.shoe === s.name && (!s.asOf || r.date > s.asOf)).reduce((a, r) => a + r.km, 0) : s.km;
      return { ...s, km, life }; });
    if (sh.length) {
      const Wd = 420, L = 160, bw = Wd - L - 60; let b = '';
      sh.forEach((s, i) => { const yy = 10 + i * 34, p = s.km / s.life, c = p >= 1 ? '#e05d7b' : p >= .8 ? '#f2c14e' : '#5cc98a';
        b += gT(L - 10, yy + 13, s.name, { fs: 11, a: 'end' }) + gT(L - 10, yy + 25, s.status, { fs: 9, a: 'end', fill: 'var(--muted)' }) +
          `<rect x="${L}" y="${yy + 4}" width="${bw}" height="14" rx="7" fill="#2a313e"/><rect x="${L}" y="${yy + 4}" width="${Math.min(1, p) * bw}" height="14" rx="7" fill="${c}"/>` +
          gT(L + bw + 8, yy + 15, `${Math.round(s.km)} / ${s.life.toLocaleString('en-GB')}`, { fs: 9, a: 'start', fill: 'var(--muted)' }); });
      out.push(gPanel('shoes', 'Shoe life', gSvg(Wd + 50, 10 + sh.length * 34, b, 'Kilometres on each pair of shoes against their expected life'),
        'Kilometres on each pair against the Garmin limit. Amber from 80%, red when it is time to retire them.'));
    }
  }
  return `<h3 class="gfx-head">${y} in pictures</h3><div class="gfx-grid">${out.join('')}</div>`;
}

function shelfSvg(items, colours) {
  const H = 230, base = H - 18, gap = 3, pal = ['#6b5b95', '#88b04b', '#955251', '#009b77', '#dd4124', '#45b8ac'];
  let x = 10; const parts = [];
  items.forEach((it, n) => {
    const c = colours[it.title] || {}, bg = c.bg || pal[n % pal.length], fg = c.fg || '#fff', title = c.short || it.title;
    const pages = it.pages || 200, w = Math.max(30, Math.min(78, 18 + pages * 0.11)), h = (it.type === 'Play' ? 150 : 175) + (n * 37 % 30);
    const top = base - h, cx = x + w / 2, room = h - 60, fs = Math.max(9, Math.min(15, w * 0.42, room / (title.length * 0.5))), maxCh = Math.floor(room / (fs * 0.5));
    const t = title.length > maxCh ? title.slice(0, maxCh - 1) + '…' : title, au = (it.creator || '').replace(/\s*\(.*\)/, '').split(' ').slice(-1)[0], afs = Math.min(9, (w - 4) / (au.length * 0.58));
    const stars = it.rating ? '★'.repeat(Math.floor(it.rating)) + (it.rating % 1 >= 0.5 ? '½' : '') : '';
    parts.push(`<g><title>${esc(it.title)}${it.creator ? ', ' + esc(it.creator) : ''}. ${it.pages ? it.pages + ' pages. ' : ''}${it.rating ? 'Rated ' + it.rating + '. ' : ''}Finished ${fmtDate(it.finished)}</title>` +
      `<rect x="${x}" y="${top}" width="${w}" height="${h}" rx="3" fill="${bg}"/>` +
      `<rect x="${x}" y="${top + 10}" width="${w}" height="2" fill="${fg}" opacity=".35"/><rect x="${x}" y="${base - 34}" width="${w}" height="2" fill="${fg}" opacity=".35"/>` +
      `<text x="${cx}" y="${top + 18 + (h - 56) / 2}" fill="${fg}" font-size="${fs}" font-weight="600" text-anchor="middle" dominant-baseline="central" transform="rotate(90 ${cx} ${top + 18 + (h - 56) / 2})" style="font-family:Georgia,serif">${esc(t)}</text>` +
      `<text x="${cx}" y="${base - 22}" fill="${fg}" font-size="${afs.toFixed(1)}" text-anchor="middle" opacity=".85">${esc(au)}</text>` +
      `<text x="${cx}" y="${base - 8}" fill="${fg}" font-size="${Math.min(8, (w - 4) / (stars.length * 0.95)).toFixed(1)}" text-anchor="middle">${stars}</text></g>`);
    x += w + gap;
  });
  const W = x + 10;
  return `<svg class="shelf" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Spines of the books and plays read">` +
    parts.join('') + `<rect x="0" y="${base}" width="${W}" height="10" rx="2" fill="#7a5a3a"/><rect x="0" y="${base + 10}" width="${W}" height="4" fill="#4f3a25"/></svg>`;
}

function renderWrapped() {
  const W = db.wrapped, el = $('home-wrapped'); if (!W || !el) return;
  const y = W.year, H = db.history || {}, cut = H.exportEnd || '';
  const R = [...(H.runsAll || []).filter(r => +r[0].slice(0, 4) === y).map(r => ({ date: r[0], km: r[1], secs: r[2], asc: r[4] || 0 })),
    ...db.runs.filter(r => r.date > cut && +r.date.slice(0, 4) === y).map(r => ({ date: r.date, km: r.km, secs: r.secs, asc: r.asc || 0 }))];
  const km = R.reduce((a, r) => a + r.km, 0), hrs = R.reduce((a, r) => a + r.secs, 0) / 3600, asc = R.reduce((a, r) => a + r.asc, 0);
  const M = {}; R.forEach(r => { const m = r.date.slice(0, 7); M[m] = (M[m] || 0) + r.km; });
  const bm = Object.entries(M).sort((a, b) => b[1] - a[1])[0];
  const mName = m => parseD(m + '-01').toLocaleDateString('en-GB', { month: 'long' });
  const shelfItems = ((db.media || {}).items || []).filter(i => (i.type === 'Book' || i.type === 'Play') && i.status === 'Finished' && (i.finished || '').startsWith(String(y))).sort((p, q) => p.finished < q.finished ? -1 : 1);
  const tiles = [['Runs', R.length], ['Kilometres', Math.round(km).toLocaleString('en-GB')], ['Hours on your feet', Math.round(hrs)],
    ['Metres climbed', Math.round(asc).toLocaleString('en-GB')], ['Longest run', R.length ? Math.max(...R.map(r => r.km)).toFixed(1) + ' km' : '-'],
    ['Biggest month', bm ? `${mName(bm[0])}, ${Math.round(bm[1])} km` : '-']];
  el.innerHTML = `<h2>${y} Wrapped</h2><p class="muted">${esc(W.intro)}</p>` +
    `<div class="stats small">${tiles.map(([l, v]) => `<div class="stat"><b>${esc(String(v))}</b><span>${esc(l)}</span></div>`).join('')}</div>` +
    `<div class="wrap-grid">${W.sections.map(s => `<div class="wrap-sec"><h3>${esc(s.title)}</h3><ul>${s.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('')}</div>` +
    (shelfItems.length ? `<h3>Bookshelf ${y}</h3><div class="shelf-wrap">${shelfSvg(shelfItems, W.spines || {})}</div><p class="muted">Books and plays finished in ${y}, in the order you finished them. Spine width follows the page count; stars are your rating. Hover a spine for details.</p>` : '') + wrappedGfx(y, R);
}

function renderHome() {
  if (!$('home-grid')) return;
  renderWrapped();
  const fd = d => parseD(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), last = arr => arr && arr.length ? arr[arr.length - 1] : null, t = today();
  $('home-date').textContent = `${parseD(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}. Click a card to open it.`;
  const kv = rows => '<div class="kv">' + rows.filter(r => r && r[1] != null && r[1] !== '').map(([k, v]) => `<div class="kvr"><span class="k">${esc(k)}</span><span class="v">${v}</span></div>`).join('') + '</div>';
  const card = (tab, title, body) => `<a class="card home-card" href="#${tab}" data-go="${tab}"><h2>${esc(title)}</h2>${body}</a>`;
  const cards = [];
  // running
  const runs = db.runs.slice().sort((a, b) => a.date < b.date ? -1 : 1), lr = last(runs), wk = weekStart(t);
  const wkKm = runs.filter(r => weekStart(r.date) === wk).reduce((a, r) => a + r.km, 0);
  const nx = db.plan.filter(p => p.date > t || (p.date === t && !runs.some(r => r.date === t))).sort((a, b) => a.date < b.date ? -1 : 1).slice(0, 3);
  cards.push(card('running', 'Running', kv([
    ['This week', fmtDist(wkKm) + ' ' + units], ['Latest run', lr ? `${fd(lr.date)}: ${lr.type}, ${fmtDist(lr.km)} ${units} at ${fmtPace(lr.secs, lr.km)}${lr.hr ? ', HR ' + lr.hr : ''}` : ''],
    ...nx.map((p, i) => [i ? '' : 'Next up', `${fd(p.date)}: ${esc(p.session)}${p.km ? ' ' + p.km + ' km' : ''}`])]) + `<div class="stats wide small">${$('pace-tiles').innerHTML}</div>`));
  // health
  const wt = last(db.weight), bp = last(db.bp), pf = last((db.peakflow || {}).readings), rh = db.garmin && db.garmin.rhrDaily && last(db.garmin.rhrDaily);
  cards.push(card('health', 'Health', kv([wt && ['Weight', `${wt.kg} kg <span class="muted">${fd(wt.date)}</span>`], bp && ['Blood pressure', `${bp.sys}/${bp.dia} <span class="muted">${fd(bp.date)}</span>`],
    pf && ['Peak flow', `${pf.lpm} L/min <span class="muted">${fd(pf.date)}</span>`], rh && ['Resting HR', `${rh[1]} bpm <span class="muted">${fd(rh[0])}</span>`]])));
  // gear and fuel
  const shoe0 = (db.shoes || []).find(g => g.status === 'In use' && g.km), sups = db.supplements || [];
  const shoe = shoe0 && { name: shoe0.name, km: (shoe0.km + db.runs.filter(r => r.shoe === shoe0.name && (!shoe0.asOf || r.date > shoe0.asOf)).reduce((a, r) => a + r.km, 0)).toFixed(1) };
  cards.push(card('gear', 'Gear & fuel', kv([shoe && ['Shoes', `${esc(shoe.name)}: ${shoe.km} km`], ['Supplements', sups.map(s => esc(s.name + ' ' + s.dose)).join(', ')], ['Fuel recipes', (db.fuelRecipes || []).length + ' recipes']])));
  // meals
  const N = (db.meals || {}).nutrition, M = db.meals;
  if (N) {
    const K = N.keys, sum = k => N.items.reduce((a, i) => a + i[2 + K.indexOf(k)], 0), kg = wt ? wt.kg : 77, cr = (N.ranges || []).find(r => r.k === 'c'), cv = sum('c');
    const cl = cr && cr.perKg ? (cv < cr.perKg[0] * kg ? 'Low' : cv > cr.perKg[1] * kg ? 'High' : 'OK') : '';
    const wkLast = M.weeks.filter(w => w.order && w.order <= t).sort((x, y) => x.order < y.order ? -1 : 1).slice(-1)[0];
    cards.push(card('meals', 'Meals', kv([['Typical day', `${Math.round(sum('kcal'))} kcal, ${Math.round(sum('p'))} g protein`], ['Carbs', `${Math.round(cv)} g ${cl ? `<span class="st st-${cl}">${cl}</span>` : ''}`],
      wkLast && ['Latest week', `Week ${wkLast.week}: ${wkLast.dishes.length} dishes`]])));
  }
  // shopping
  const S = db.shop;
  if (S && S.orders.length) {
    const os = S.orders.filter(o => !o.store).sort((a, b) => a.date < b.date ? -1 : 1), lo = last(os), avg = os.reduce((a, o) => a + o.paid, 0) / os.length;
    cards.push(card('shop', 'Shopping', kv([['Last order', `£${lo.paid.toFixed(2)} <span class="muted">${fd(lo.date)}</span>`], ['Average a week', `£${avg.toFixed(2)} over ${os.length} orders`]])));
  }
  // garden
  const G = db.garden;
  if (G) { const nj = gardenNow(G); cards.push(card('garden', 'Garden', kv([['Plot', `${esc(G.plot)}, ${G.crops.length} varieties`], ['Next job', nj ? `${esc(nj[0])}: ${esc(nj[1])}` : '']]))); }
  // packing
  const P = db.packing;
  if (P) {
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('packed') || '{}'); } catch (e) { }
    const tot = P.groups.reduce((a, g) => a + g.items.length, 0), n = Object.values(saved).filter(Boolean).length;
    cards.push(card('pack', 'Packing', kv([['Packed', `${n} of ${tot} items`], ['Everyone', `about ${(P.groups.reduce((a, g) => a + (g.name === 'Luggage' ? 0 : g.items.filter(i => !i[4]).reduce((b, i) => b + i[1] * (i[2] || 0), 0)), 0) / 1000).toFixed(1)} kg`]])));
  }
  // national trust
  const NT = db.nt;
  if (NT) {
    const all = [...new Set(NT.counties.flatMap(c => c.places))], vs = (NT.visited || []).map(v => Array.isArray(v) ? v : [v, '']).sort((a, b) => a[1] < b[1] ? -1 : 1), lv = last(vs);
    cards.push(card('nt', 'National Trust', kv([['Visited', `${vs.length} of ${all.length}`], lv && ['Latest', `${esc(lv[0])}${lv[1] ? ` <span class="muted">${fd(lv[1])}</span>` : ''}`]])));
  }
  if ((db.routines || []).length) { const lg = rtAllLog(), lr = lg[0];
    cards.push(card('routines', 'Routines', kv([...db.routines.map(r0 => { const r = rtBuild(r0); return [r.name, `${r.steps.length} steps, ${fmtMin(r.steps.reduce((a, s) => a + s[1], 0))}`]; }), ['Last run', lr ? `${esc(lr.name)} ${fmtDate(lr.date)}, ${mmss(lr.active * 1000)}` : 'None yet'], ['Runs logged', String(lg.length)]]))); }
  const MD = db.media;
  if (MD) {
    const now = MD.items.filter(i => i.status === 'Now'), done = MD.items.filter(i => i.status === 'Finished'), rt = done.filter(i => i.rating);
    cards.push(card('media', 'Media', kv([['Now', now.length ? now.map(i => esc(i.title)).join(', ') : (MD.items.length ? 'Nothing' : 'Nothing logged yet')], ['Finished', MD.items.length ? `${done.length}${rt.length ? `, average ${(rt.reduce((a, i) => a + i.rating, 0) / rt.length).toFixed(1)} / 5` : ''}` : '']])));
  }
  const OF = ((db.outfits || {}).looks || []).slice().sort((p, q) => p.date < q.date ? 1 : -1);
  if (OF.length) cards.push(card('outfits', 'Outfits', kv([['Looks', OF.length], ['Latest', `${esc(OF[0].name)} <span class="muted">${fd(OF[0].date)}</span>`]])));
  const ygY = +t.slice(0, 4), ygR = yearGoalRows(ygY);
  if (ygR.length) cards.push(card('journal', `${ygY} goals`, kv(ygR.map(x => [x.g.label, goalLine(x, ygY).text]))));
  $('home-grid').innerHTML = cards.join('');
}
function renderCurriculum() {
  const C = (db.media || {}).curriculum; if (!C || !$('cur-units')) return;
  const norm = s => String(s || '').toLowerCase().replace(/^the /, '').replace(/[^a-z0-9]/g, '');
  const find = t => (db.media.items || []).find(i => norm(i.title) === norm(t) || norm(i.title).startsWith(norm(t).slice(0, 18)));
  const all = C.units.flatMap(u => u.plays), done = all.filter(p => { const m = find(p[0]); return m && m.status === 'Finished'; }).length;
  const next = all.find(p => { const m = find(p[0]); return !m || m.status !== 'Finished'; });
  $('cur-title').textContent = `Reading course: ${C.name}`;
  $('cur-intro').innerHTML = `${esc(C.intro)} <b>${done} of ${all.length} read.</b>${next ? ` Next up: <i>${esc(next[0])}</i> by ${esc(next[1])}.` : ''}`;
  $('cur-units').innerHTML = C.units.map(u => `<h3>${esc(u.name)}</h3><ol class="cur">` + u.plays.map(p => { const m = find(p[0]), st = m ? m.status : '';
    const tag = st === 'Finished' ? `<span class="st st-OK">Read${m.rating ? ' ' + m.rating + '/5' : ''}</span>` : st === 'Now' ? '<span class="st st-Watch">Reading</span>' : '';
    return `<li class="${st === 'Finished' ? 'curdone' : ''}"><b>${esc(p[0])}</b> <span class="muted">${esc(p[1])}, ${p[2]}</span> ${tag}<br><span class="small muted">${esc(p[3])}</span></li>`; }).join('') + '</ol>').join('');
}
// ---------- outfits: lookbook drawn as graphics (no photos) ----------
function outfitFigure(look) {
  const P = {}; (look.pieces || []).forEach(p => { P[p.part] = p.hex; });
  const sk = '#cdb8a2', top = P.top || '#888', out = P.outer, bot = P.bottom || '#556', sh = P.shoes || '#222';
  const shade = (hex, f) => '#' + [1, 3, 5].map(i => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * f))).toString(16).padStart(2, '0')).join('');
  const tp = (look.pieces || []).find(p => p.part === 'top') || {}, pid = 'pt' + (look.id || 'x');
  let defs = '';
  if (tp.pattern && tp.pattern.type === 'stripes') {
    const C = tp.pattern.colours || [];
    if (tp.pattern.dense) { // irregular all-over stripes: each colour a band, with gaps of the base colour
      const W = [3.5, 1.5, 2.5, 1, 3, 2], G = [2, 1.5, 3, 1.5, 2.5, 1]; let y = 0, r = '';
      C.forEach((c, i) => { y += G[i % G.length]; const w = W[i % W.length]; r += `<rect x="0" y="${y}" width="12" height="${w}" fill="${c}"/>`; y += w; });
      defs = `<pattern id="${pid}" width="12" height="${y}" patternUnits="userSpaceOnUse"><rect width="12" height="${y}" fill="${top}"/>${r}</pattern>`;
    } else { const h = 46;
    defs = `<pattern id="${pid}" width="12" height="${h}" patternUnits="userSpaceOnUse"><rect width="12" height="${h}" fill="${top}"/>` +
      C.map((c, i) => `<line x1="0" x2="12" y1="${6 + i * 5}" y2="${6 + i * 5}" stroke="${c}" stroke-width="${i % 2 ? 2.2 : 1.6}" stroke-dasharray="${i % 2 ? '2 1.5' : '3 1'}"/>`).join('') + '</pattern>'; }
  }
  const tf = defs ? `url(#${pid})` : top;
  let s = `<ellipse cx="100" cy="38" rx="21" ry="26" fill="${sk}"/><rect x="92" y="60" width="16" height="16" fill="${shade(sk, .9)}"/>`;
  // legs
  s += `<polygon points="66,212 100,212 98,238 93,414 70,414 64,262" fill="${bot}"/><polygon points="100,212 134,212 136,262 130,414 107,414 102,238" fill="${shade(bot, .88)}"/>` +
    `<line x1="100" y1="214" x2="100" y2="236" stroke="${shade(bot, .7)}" stroke-width="1.5"/><path d="M72 300 q8 6 18 0 M110 330 q8 6 18 0" stroke="${shade(bot, .78)}" fill="none" stroke-width="1.2"/>`;
  // shoes
  s += `<path d="M66 410 h28 v10 q0 8 -8 8 h-28 q-6 0 -4 -6 z" fill="${sh}"/><path d="M106 410 h28 l8 12 q2 6 -4 6 h-28 q-4 0 -4 -6 z" fill="${sh}"/>`;
  // torso (top)
  s += `<path d="M62 86 Q100 74 138 86 L134 216 L66 216 Z" fill="${tf}"/>${tp.knit ? `<rect x="66" y="204" width="68" height="12" fill="${shade(top, .85)}"/>` : ''}<path d="M90 76 Q100 86 110 76" stroke="${shade(top, .7)}" fill="none" stroke-width="2"/>`;
  if (out) {
    const o2 = shade(out, .8), o3 = shade(out, .65), op = (look.pieces || []).find(p => p.part === 'outer') || {};
    if (op.hood) s += `<path d="M66 88 Q70 62 100 64 Q130 62 134 88 L124 90 Q100 74 76 90 Z" fill="${o3}"/>`;
    s += `<path d="M62 86 L40 100 L30 226 L48 230 L58 128 Z" fill="${out}"/><path d="M138 86 L160 100 L170 226 L152 230 L142 128 Z" fill="${o2}"/>` +
      `<ellipse cx="38" cy="236" rx="7" ry="10" fill="${sk}"/><ellipse cx="162" cy="236" rx="7" ry="10" fill="${sk}"/>` +
      `<path d="M62 84 L90 76 L88 232 L58 234 L56 120 Z" fill="${out}"/><path d="M138 84 L110 76 L112 232 L142 234 L144 120 Z" fill="${o2}"/>` +
      `<path d="M90 76 L80 104 L72 86 Z" fill="${o3}"/><path d="M110 76 L120 104 L128 86 Z" fill="${shade(out, .55)}"/>` +
      [112, 138, 164, 190, 214].map(y => `<circle cx="86" cy="${y}" r="2.4" fill="#d8d2c4"/>`).join('') +
      `<rect x="60" y="180" width="20" height="24" rx="2" fill="none" stroke="${o3}" stroke-width="1.5"/><rect x="117" y="180" width="22" height="24" rx="2" fill="none" stroke="${shade(out, .55)}" stroke-width="1.5"/>` +
      `<rect x="118" y="118" width="16" height="16" rx="2" fill="none" stroke="${shade(out, .55)}" stroke-width="1.2"/>`;
    if (op.hood) s += `<path d="M86 82 L84 122 M114 82 L116 122" stroke="#d8d2c4" stroke-width="1.5"/><rect x="82" y="120" width="4" height="7" rx="2" fill="#efeae0"/><rect x="114" y="120" width="4" height="7" rx="2" fill="#efeae0"/>`;
  } else if (tp.sleeves === 'long') {
    s += `<path d="M62 86 L40 100 L32 222 L48 226 L58 128 Z" fill="${tf}"/><path d="M138 86 L160 100 L168 222 L152 226 L142 128 Z" fill="${tf}"/>` +
      `<path d="M32 214 L48 218 L48 228 L31 224 Z" fill="${shade(top, .85)}"/><path d="M168 214 L152 218 L152 228 L169 224 Z" fill="${shade(top, .8)}"/>` +
      `<ellipse cx="40" cy="236" rx="7" ry="10" fill="${sk}"/><ellipse cx="160" cy="236" rx="7" ry="10" fill="${sk}"/>` +
      `<path d="M90 76 Q100 86 110 76" stroke="${shade(top, .8)}" fill="none" stroke-width="4"/><rect x="0" y="0" width="0" height="0" fill="${shade(top, .7)}"/>`;
  } else {
    s += `<path d="M62 86 L44 100 L38 150 L52 152 L60 118 Z" fill="${top}"/><path d="M138 86 L156 100 L162 150 L148 152 L140 118 Z" fill="${shade(top, .88)}"/>` +
      `<path d="M40 150 L34 226 L48 228 L52 152 Z" fill="${sk}"/><path d="M160 150 L166 226 L152 228 L148 152 Z" fill="${sk}"/>`;
  }
  if (tp.print === 'club') { const pc = tp.printHex || '#223';
    s += `<g fill="${pc}" opacity=".9"><rect x="88" y="96" width="24" height="3" rx="1"/><path d="M90 112 l4 -6 l3 4 l8 -6 l1 2 l-8 6 l2 6 h-3 l-2 -5 l-3 5 h-3 z"/><path d="M110 104 l3 2 l-1 10 h-2 z"/><rect x="90" y="122" width="20" height="3" rx="1"/></g>`; }
  if (tp.print === 'santa') { const pc = tp.printHex || '#9a9a9a', ln = shade(top, .6);
    s += `<g opacity=".95"><path d="M78 124 Q100 92 124 112 Q132 104 136 116 Q126 112 122 122 Z" fill="${pc}"/><rect x="76" y="120" width="48" height="8" rx="4" fill="${shade(pc, 1.15)}"/>` +
      `<ellipse cx="100" cy="166" rx="26" ry="34" fill="${pc}"/><ellipse cx="100" cy="140" rx="17" ry="11" fill="${shade(pc, .75)}"/>` +
      `<path d="M86 146 q7 -6 14 0 q7 -6 14 0" stroke="${ln}" stroke-width="2.5" fill="none"/><circle cx="100" cy="144" r="3.5" fill="${shade(pc, 1.1)}"/></g>`; }
  if (defs) s = `<defs>${defs}</defs>` + s;
  return `<svg viewBox="0 0 200 440" width="200" height="440" role="img" aria-label="Drawing of the outfit: ${esc((look.pieces || []).map(p => p.name).join(', '))}">${s}</svg>`;
}
function renderOutfits() {
  const O = db.outfits; if (!O || !$('of-looks')) return;
  $('of-intro').textContent = O.intro || '';
  const looks = (O.looks || []).slice().sort((a, b) => a.date < b.date ? 1 : -1);
  const sw = (hex, label) => `<span class="sw" style="background:${esc(hex)}" title="${esc(label || hex)}"></span>`;
  $('of-looks').innerHTML = looks.length ? looks.map(l => `<article class="look"><div class="look-fig">${outfitFigure(l)}<div class="look-strip">${(l.pieces || []).map(p => `<span style="background:${esc(p.hex)}"></span>`).join('')}</div></div>` +
    `<div class="look-txt"><h3>${esc(l.name)}</h3><p class="muted">${fmtDate(l.date)}${l.occasion ? ', ' + esc(l.occasion) : ''}${l.season ? ' · ' + esc(l.season) : ''}</p>` +
    `<ul class="pieces">${(l.pieces || []).map(p => `<li>${sw(p.hex, p.name)}<div><b>${esc(p.name)}</b>${p.detail ? `<br><span class="small muted">${esc(p.detail)}</span>` : ''}</div></li>`).join('')}</ul>` +
    (l.palette ? `<div class="pal"><span class="small muted">Palette: ${esc(l.palette.name)}${l.palette.source ? ' (' + esc(l.palette.source) + ')' : ''}</span><div class="pal-row">${l.palette.colours.map(([n, h]) => `<div><span style="background:${esc(h)}"></span><small>${esc(n)}</small></div>`).join('')}</div></div>` : '') +
    (l.notes ? `<p>${esc(l.notes)}</p>` : '') + '</div></article>').join('') : '<p class="muted">No looks yet.</p>';
  const W = O.wardrobe || [];
  $('of-wardrobe').innerHTML = W.length ? `<h3>Wardrobe (${W.length} pieces)</h3><p class="muted">${esc(O.wardrobeNote || '')}</p>` +
    ['Outer', 'Top', 'Bottom', 'Shoes', 'Other'].map(t => { const ps = W.filter(w => (w.type || 'Other') === t); return ps.length ? `<h4>${t}</h4><div class="wd">${ps.map(w => `<div class="wd-i"><span class="sw" style="background:${esc(w.hex)}"></span><div><b>${esc(w.name)}</b><br><span class="small muted">${esc(w.season || '')}</span></div></div>`).join('')}</div>` : ''; }).join('') : '';
}
function renderMedia() {
  const M = db.media; if (!M) return;
  const mkey = i => i.finished || i.started || i.released || '', items = M.items.slice().sort((a, b) => mkey(b) < mkey(a) ? -1 : mkey(b) > mkey(a) ? 1 : 0), yr = today().slice(0, 4);
  const stars = r => { if (!r) return ''; const f = Math.floor(r), h = r - f >= 0.5 ? 1 : 0; return '\u2605'.repeat(f) + (h ? '\u00bd' : '') + '\u2606'.repeat(5 - f - h) + ' ' + r; };
  const fin = items.filter(i => i.status === 'Finished'), thisYr = fin.filter(i => (i.finished || '').startsWith(yr)), rated = fin.filter(i => i.rating);
  const avg = rated.length ? rated.reduce((a, i) => a + i.rating, 0) / rated.length : 0;
  $('media-stats').innerHTML = items.length ? [[items.filter(i => i.status === 'Now').length, 'Now'], [thisYr.length, `Finished in ${yr}`], [fin.length, 'Finished in all'], [avg ? avg.toFixed(2) + ' / 5' : '-', 'Average rating'], [fin.reduce((a, i) => a + (i.pages || 0), 0).toLocaleString('en-GB'), 'Pages finished']].map(([v, l]) => `<div class="stat"><b>${v}</b><span>${esc(l)}</span></div>`).join('') : '';
  const q = ($('media-search').value || '').toLowerCase(), ft = $('media-type').value, fs = $('media-status').value;
  const list = items.filter(i => (!q || [i.title, i.creator, i.review, i.tags, i.series].join(' ').toLowerCase().includes(q)) && (!ft || i.type === ft) && (!fs || i.status === fs));
  const shown = M.types.filter(t => items.some(i => i.type === t));
  $('media-key').innerHTML = shown.map(t => `<button type="button" class="mkey mt-${mtKey(t)}${ft === t ? ' on' : ''}" data-t="${esc(t)}"><span class="mtag">${esc(t)}</span> ${items.filter(i => i.type === t).length}</button>`).join('');
  $('media-key').querySelectorAll('button').forEach(b => b.onclick = () => { $('media-type').value = $('media-type').value === b.dataset.t ? '' : b.dataset.t; renderMedia(); });
  $('media-list').innerHTML = !items.length ? '<p class="muted">Nothing here yet. Tell me what you are reading, watching or listening to, what you think of it, and a rating out of 5, and I will add it.</p>' :
    list.length ? '<div class="media">' + list.map(i => `<div class="mediacard mt-${mtKey(i.type)}"><div class="mh"><span class="mtag">${esc(i.type)}</span> <b>${esc(i.title)}</b> <span class="muted">${i.creator ? esc(i.creator) : ''}${i.series ? ' (' + esc(i.series) + ')' : ''}</span></div>` +
      `<div class="ms"><span class="st st-${i.status === 'Finished' ? 'OK' : i.status === 'Now' ? 'Watch' : i.status === 'Gave up' ? 'Low' : 'High'}">${esc(i.status)}</span> <span class="stars">${stars(i.rating)}</span> <span class="muted">${i.finished ? fmtDate(i.finished) : i.started ? 'started ' + fmtDate(i.started) : i.released ? 'released ' + fmtDate(i.released) : ''}</span></div>` +
      (i.highlight ? `<div class="best">\u2605 ${esc(i.highlight)}</div>` : '') + (i.pages || i.year ? `<div class="muted">${[i.pages ? i.pages + ' pages' : '', i.year || ''].filter(Boolean).join(', ')}</div>` : '') + (i.tags ? `<div class="tags">${esc(i.tags)}</div>` : '') + (i.review ? `<p>${esc(i.review)}</p>` : '') + '</div>').join('') + '</div>' : '<p class="muted">Nothing matches.</p>';
  $('media-search').oninput = renderMedia; $('media-type').onchange = renderMedia; $('media-status').onchange = renderMedia;
  if (!$('media-type').options.length) { $('media-type').innerHTML = '<option value="">All types</option>' + M.types.map(t => `<option>${esc(t)}</option>`).join(''); $('media-status').innerHTML = '<option value="">All</option>' + M.statuses.map(t => `<option>${esc(t)}</option>`).join(''); $('media-type').value = ft; $('media-status').value = fs; }
}
// ---------- reading stats (StoryGraph style) ----------
const RS_MOODS = ['adventurous', 'challenging', 'dark', 'emotional', 'funny', 'hopeful', 'informative', 'inspiring', 'lighthearted', 'mysterious', 'reflective', 'relaxing', 'sad', 'tense'];
const RS_PACE = ['slow-paced', 'medium-paced', 'fast-paced'];
function rsBars(rows, opts = {}) { // horizontal bars: rows [[label, n, tip]]
  if (!rows.length) return '<p class="muted small">Nothing yet.</p>';
  const max = Math.max(1, ...rows.map(r => r[1])), L = opts.L || 110, W = 340, bw = W - L - 34, rh = 22;
  const body = rows.map((r, k) => { const y = k * rh, w = Math.max(2, bw * r[1] / max);
    return `<g><title>${esc(r[2] || `${r[0]}: ${r[1]}`)}</title><text x="${L - 8}" y="${y + 15}" text-anchor="end" class="rs-l">${esc(r[0])}</text><rect x="${L}" y="${y + 4}" width="${w.toFixed(1)}" height="14" rx="4" class="rs-b"/><text x="${(L + w + 6).toFixed(1)}" y="${y + 15}" class="rs-v">${r[1]}</text></g>`; }).join('');
  return gSvg(W, rows.length * rh + 4, body, opts.label || 'Bar chart');
}
function renderReadStats() {
  if (!$('rs-body')) return;
  const M = db.media || { items: [] }, cur = today().slice(0, 4), isRead = i => /^(Book|Play|Poem)$/.test(i.type) && i.status === 'Finished' && i.finished && i.pages;
  const years = [...new Set(M.items.filter(isRead).map(i => i.finished.slice(0, 4)).concat([cur]))].sort().reverse();
  const sel = $('rs-year'); if (!sel.options.length) { sel.innerHTML = years.map(y => `<option>${y}</option>`).join(''); sel.onchange = renderReadStats; }
  const y = sel.value || cur, fin = M.items.filter(i => isRead(i) && i.finished.startsWith(y)).sort((a, b) => a.finished < b.finished ? -1 : 1);
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pm = MON.map((_, m) => fin.filter(i => +i.finished.slice(5, 7) === m + 1)), pages = pm.map(a => a.reduce((s, i) => s + i.pages, 0)), tot = pages.reduce((a, b) => a + b, 0);
  const goal = (((db.yearGoals || []).find(g => g.year === +y) || {}).goals || []).find(g => g.auto === 'pages'), per = goal ? goal.target / 12 : 0;
  const nowM = y === cur ? +today().slice(5, 7) : 12, f0 = n => Math.round(n).toLocaleString('en-GB');
  // pages per month
  const W = 680, H = 210, L = 40, B = 34, T = 14, cw = (W - L - 8) / 12, yMax = Math.max(per * 1.25, ...pages, 100), sy = v => T + (H - T - B) * (1 - v / yMax);
  let g = [0, 0.5, 1].map(f => { const v = Math.round(yMax * f / 50) * 50; return `<line x1="${L}" x2="${W - 4}" y1="${sy(v)}" y2="${sy(v)}" class="rs-grid"/><text x="${L - 6}" y="${sy(v) + 4}" text-anchor="end" class="rs-v">${f0(v)}</text>`; }).join('');
  g += pages.map((v, m) => { const x = L + m * cw + 6, w = cw - 12, h = (H - T - B) * v / yMax, n = pm[m].length;
    return `<g><title>${MON[m]} ${y}: ${f0(v)} pages${n ? ` (${pm[m].map(i => i.title).join(', ')})` : ''}</title><rect x="${x}" y="${T}" width="${w}" height="${H - T - B}" fill="transparent"/>` +
      (v ? `<rect x="${x}" y="${(sy(v)).toFixed(1)}" width="${w}" height="${h.toFixed(1)}" rx="4" class="rs-b"/><text x="${x + w / 2}" y="${sy(v) - 4}" text-anchor="middle" class="rs-v">${f0(v)}</text>` : '') +
      `<text x="${x + w / 2}" y="${H - B + 15}" text-anchor="middle" class="rs-l${m + 1 === nowM && y === cur ? ' rs-now' : ''}">${MON[m]}</text>${n ? `<text x="${x + w / 2}" y="${H - B + 28}" text-anchor="middle" class="rs-v">${n} ${n === 1 ? 'book' : 'books'}</text>` : ''}</g>`; }).join('');
  if (per) g += `<line x1="${L}" x2="${W - 4}" y1="${sy(per)}" y2="${sy(per)}" class="rs-goal"/><text x="${L + 4}" y="${sy(per) - 5}" class="rs-v">goal pace ${f0(per)} a month</text>`;
  const chart = gPanel('rs-pm', `Pages per month, ${y}`, gSvg(W, H, g, `Pages read per month in ${y}`),
    `${f0(tot)} pages${goal ? ` of ${f0(goal.target)} (${Math.round(100 * tot / goal.target)}%)` : ''}. ${y === cur && nowM < 12 && goal ? `On an even pace you would have ${f0(per * (nowM - 1 + (+today().slice(8, 10)) / 31))} by now.` : ''}`, true);
  // tiles
  const rated = fin.filter(i => i.rating), days = fin.filter(i => i.started).map(i => Math.max(1, (parseD(i.finished) - parseD(i.started)) / 864e5 + 1));
  const tiles = [[fin.length, 'Finished'], [f0(tot), 'Pages'], [rated.length ? (rated.reduce((a, i) => a + i.rating, 0) / rated.length).toFixed(2) : '-', 'Average rating'],
    [fin.length ? f0(tot / fin.length) : '-', 'Average length'], [days.length ? f0(days.reduce((a, b) => a + b, 0) / days.length) : '-', 'Average days to read'],
    [y === cur ? (tot / Math.max(1, (parseD(today()) - new Date(+y, 0, 1)) / 864e5 + 1)).toFixed(1) : (tot / 365).toFixed(1), 'Pages a day']];
  // tags
  const tags = i => (i.tags || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean), cnt = list => { const c = {}; list.forEach(t => c[t] = (c[t] || 0) + 1); return c; };
  const all = fin.flatMap(tags), moods = cnt(all.filter(t => RS_MOODS.includes(t))), genres = cnt(all.filter(t => !RS_MOODS.includes(t) && !RS_PACE.includes(t) && !['curriculum', 'chekhov'].includes(t)));
  const paceC = cnt(fin.map(i => tags(i).find(t => RS_PACE.includes(t))).filter(Boolean)), paceN = RS_PACE.reduce((a, k) => a + (paceC[k] || 0), 0);
  const topN = (c, n) => Object.entries(c).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, n).map(([k, v]) => [k[0].toUpperCase() + k.slice(1), v, `${k}: ${v} of ${fin.length} books`]);
  let pace = '<p class="muted small">Nothing yet.</p>';
  if (paceN) { let x = 0; const PW = 320, cls = ['rs-p1', 'rs-p2', 'rs-p3'];
    pace = gSvg(PW + 20, 64, RS_PACE.map((k, j) => { const n = paceC[k] || 0, w = PW * n / paceN; if (!n) return ''; const r = `<g><title>${k}: ${n}</title><rect x="${x + 1}" y="6" width="${Math.max(1, w - 2)}" height="22" rx="4" class="${cls[j]}"/><text x="${x + w / 2}" y="46" text-anchor="middle" class="rs-l">${k.replace('-paced', '')}</text><text x="${x + w / 2}" y="60" text-anchor="middle" class="rs-v">${Math.round(100 * n / paceN)}%</text></g>`; x += w; return r; }).join(''), 'Pace of books read'); }
  const stars = [5, 4, 3, 2, 1].map(s => [`${s} star${s > 1 ? 's' : ''}`, rated.filter(i => Math.floor(i.rating) === s || (s === 1 && i.rating < 1)).length]).map(r => [r[0], r[1], `${r[0]} (including halves): ${r[1]}`]);
  const lens = [['Under 200', 0, 199], ['200-299', 200, 299], ['300-399', 300, 399], ['400-499', 400, 499], ['500+', 500, 1e9]].map(([l, a, b]) => [l, fin.filter(i => i.pages >= a && i.pages <= b).length]);
  $('rs-body').innerHTML = `<div class="stats rs-tiles">${tiles.map(t => `<div class="stat"><b>${t[0]}</b><span>${t[1]}</span></div>`).join('')}</div><div class="gfx-grid">${chart}` +
    gPanel('rs-moods', 'Moods', rsBars(topN(moods, 8), { label: 'Moods of books read' })) + gPanel('rs-pace', 'Pace', pace) +
    gPanel('rs-genres', 'Genres', rsBars(topN(genres, 8), { label: 'Genres of books read' })) + gPanel('rs-stars', 'Star ratings', fin.length ? rsBars(stars, { label: 'Ratings given' }) : '<p class="muted small">Nothing yet.</p>') +
    gPanel('rs-len', 'Book length (pages)', fin.length ? rsBars(lens, { label: 'Book lengths' }) : '<p class="muted small">Nothing yet.</p>') + '</div>' +
    (y === cur && !fin.length ? `<p class="muted">Nothing finished yet in ${y}. Pick ${years[1] || 'another year'} above to see how these look.</p>` : '');
}
// ---------- journal: future log (bullet journal style) ----------
// ---------- yearly goals: progress worked out from the rest of the site where it can be ----------
function yearGoalRows(y) {
  const H = db.history || {}, t = today(), cur = +t.slice(0, 4);
  const runsIn = () => (H.runsAll || []).filter(r => +r[0].slice(0, 4) === y).length + db.runs.filter(r => r.date > (H.exportEnd || '') && +r.date.slice(0, 4) === y).length;
  const pagesIn = () => { const its = ((db.media || {}).items || []).filter(i => i.pages); const fin = its.filter(i => i.status === 'Finished' && i.finished && +i.finished.slice(0, 4) === y);
    return { n: fin.reduce((a, i) => a + i.pages, 0), books: fin.length }; };
  const yogaIn = g => { const logged = new Set((g.log || []).filter(x => x[0] > (H.exportEnd || '')).map(x => x[0])), ry = rtAllLog().filter(r => /^yoga/.test(r.rid) && !r.stopped && r.date > (H.exportEnd || '') && +r.date.slice(0, 4) === y && !logged.has(r.date));
    return (((H.other || {})[y] || {}).Yoga || 0) + logged.size + ry.length; };
  const frac = y < cur ? 1 : y > cur ? 0 : (parseD(t) - new Date(y, 0, 1)) / (new Date(y + 1, 0, 1) - new Date(y, 0, 1));
  return (((db.yearGoals || []).find(x => x.year === y) || {}).goals || []).map(g => {
    let v = null, extra = '';
    if (g.auto === 'runs') v = runsIn();
    else if (g.auto === 'pages') { const p = pagesIn(); v = p.n; extra = `${p.books} finished`; }
    else if (g.auto === 'yoga') v = yogaIn(g);
    else if (g.auto === 'nt') v = (((db.nt || {}).visited) || []).filter(x => String(Array.isArray(x) ? x[1] : '').startsWith(String(y))).length;
    else if (g.log && (g.log.length || y >= +today().slice(0, 4))) v = g.unit === 'kg' ? g.log.reduce((a, x) => a + x[1], 0) : g.log.length;
    const exp = g.target ? g.target * frac : null;
    return { g, v, extra, exp, frac };
  });
}
function goalLine(x, y) {
  const { g, v, extra, exp } = x, cur = +today().slice(0, 4), f0 = n => Math.round(n).toLocaleString('en-GB');
  if (!g.target || v == null) { const r = g.result, c = /Pass|Done/.test(r) ? 'OK' : /Fail/.test(r) ? 'High' : 'Watch';
    return { bar: '', text: g.status ? esc(g.status) + (r ? ` <span class="st st-${c}">${esc(r)}</span>` : '') : esc(r || (g.target ? 'Nothing logged yet' : '')) }; }
  const pct = Math.min(100, 100 * v / g.target), ep = exp != null ? Math.min(100, 100 * exp / g.target) : null;
  const st = g.result ? g.result : v >= g.target ? 'Done' : y === cur ? (v >= exp ? 'On pace' : 'Behind') : '';
  const cls = /Pass|Done|On pace/.test(st) ? 'OK' : /Fail|Behind/.test(st) ? 'High' : 'Watch';
  const left = y === cur && v < g.target ? `. ${f0(g.target - v)} to go, about ${((w => w >= 20 ? f0(w) : w.toFixed(1)))(7 * (g.target - v) / Math.max(1, (new Date(y + 1, 0, 1) - parseD(today())) / 864e5))} a week` : '';
  return { bar: `<div class="ygbar"><span style="width:${pct.toFixed(1)}%"></span>${y === cur && ep != null ? `<i style="left:${ep.toFixed(1)}%"></i>` : ''}</div>`,
    text: `<b>${f0(v)}</b> of ${f0(g.target)} ${esc(g.unit)}${extra ? ` <span class="muted">(${esc(extra)})</span>` : ''}${y === cur && !g.result ? ` <span class="muted">(pace line ${f0(exp)})</span>` : ''}${left} ${st ? `<span class="st st-${cls}">${esc(st)}</span>` : ''}` };
}
function renderYearGoals() {
  if (!$('yg')) return;
  const ys = (db.yearGoals || []).map(x => x.year).sort((a, b) => b - a);
  $('yg').innerHTML = ys.map(y => `<h3>${y}</h3><ul class="yg">` + yearGoalRows(y).map(x => { const l = goalLine(x, y); return `<li><div><b>${esc(x.g.label)}</b> <span class="muted">${esc(x.g.why || '')}</span></div>${l.bar}<div class="small">${l.text}</div></li>`; }).join('') + '</ul>').join('');
}
function renderJournal() {
  if (!$('fl-grid')) return;
  const J = db.journal || {}, t = today(), MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const items = []; // {d: 'YYYY-MM-DD' or 'YYYY-MM', text, kind: event|task|note, src}
  (J.future || []).forEach(x => items.push({ d: x.date, text: x.text, kind: x.kind || 'event', src: x.src || '', done: x.done }));
  (db.goals || []).forEach(g => items.push({ d: g.date, text: `${g.race}: ${g.event}, goal ${g.target}`, kind: 'event', src: 'Race', star: true }));
  const LP = db.longPlan || {};
  const raceDays = new Set((db.goals || []).map(g => g.date));
  (LP.checkpoints || []).filter(c => !raceDays.has(c.date)).forEach(c => items.push({ d: c.date, text: c.what, kind: 'task', src: 'Running checkpoint' }));
  (LP.phases || []).forEach(p => items.push({ d: p.start, text: `Training phase starts: ${p.name}`, kind: 'note', src: 'Running plan' }));
  const G = db.garden; if (G) { const season = +((G.intro || '').match(/20\d\d/) || [t.slice(0, 4)])[0];
    (G.schedule || []).forEach(r => { const m = MON.indexOf(r[0]); if (m < 0) return; [1, 2, 3].forEach(k => { if (r[k] && gjFirst(r[k])) items.push({ d: `${season}-${String(m + 1).padStart(2, '0')}-${['05', '15', '25'][k - 1]}`, text: `Garden: ${gjFirst(r[k])}`, kind: 'task', src: 'Garden' }); }); }); }
  const start = new Date(+t.slice(0, 4), +t.slice(5, 7) - 1, 1), months = Array.from({ length: 12 }, (_, k) => { const x = new Date(start.getFullYear(), start.getMonth() + k, 1); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; });
  const mark = x => x.done ? '&times;' : x.kind === 'task' ? '&bull;' : x.kind === 'note' ? '&ndash;' : '&#9675;';
  $('fl-grid').innerHTML = months.map(m => {
    const es = items.filter(x => x.d.slice(0, 7) === m).sort((a, b) => (a.d.length === 7 ? '00' : a.d.slice(8)) < (b.d.length === 7 ? '00' : b.d.slice(8)) ? -1 : 1);
    const [y, mm] = m.split('-');
    return `<div class="flm${m === t.slice(0, 7) ? ' now' : ''}"><h3>${MON[+mm - 1]} <span class="muted">${y}</span></h3>${es.length ? '<ul class="fl">' + es.map(x => `<li class="${x.d < t && x.d.length > 7 ? 'past' : ''}"><span class="flb">${x.star ? '*' : ''}${mark(x)}</span><span class="fld">${x.d.length > 7 ? +x.d.slice(8) : ''}</span><span>${esc(x.text)}${x.src ? ` <span class="muted">${esc(x.src)}</span>` : ''}</span></li>`).join('') + '</ul>' : '<p class="muted">Nothing yet.</p>'}</div>`;
  }).join('');
}
// ---------- yoga pose figures (own simple line drawings) ----------
// each pose: h head, n neck, p pelvis, c optional spine bend, a/A near/far arm [elbow, hand], l/L near/far leg [knee, foot]
const POSES = {
  seat: { name: 'Easy seat', h: [56, 33], n: [57, 42], p: [58, 74], a: [[64, 58], [80, 70]], A: [[60, 58], [76, 68]], l: [[84, 75], [64, 80]], L: [[80, 71], [60, 77]] },
  cat: { name: 'Cat-cow', h: [33, 58], n: [40, 50], p: [78, 50], c: [59, 38], a: [[40, 65], [40, 80]], A: [[43, 65], [44, 80]], l: [[78, 80], [100, 80]], L: [[81, 80], [102, 79]] },
  child: { name: "Child's pose", h: [44, 75], n: [52, 72], p: [82, 72], c: [66, 62], a: [[34, 78], [20, 79]], A: [[36, 76], [22, 77]], l: [[62, 79], [88, 80]], L: [[64, 78], [90, 79]] },
  dog: { name: 'Downward dog', h: [43, 65], n: [46, 58], p: [68, 32], a: [[36, 69], [26, 80]], A: [[39, 69], [30, 80]], l: [[79, 56], [90, 80]], L: [[82, 56], [94, 80]] },
  lunge: { name: 'Low lunge', h: [56, 22], n: [56, 31], p: [57, 61], a: [[55, 18], [54, 4]], A: [[58, 18], [58, 4]], l: [[36, 62], [36, 80]], L: [[76, 79], [98, 80]] },
  halfsplit: { name: 'Half splits', h: [38, 52], n: [46, 49], p: [72, 56], c: [58, 42], a: [[45, 64], [44, 80]], A: [[48, 64], [48, 80]], l: [[52, 66], [28, 74]], L: [[72, 80], [94, 80]] },
  fold: { name: 'Standing forward fold', h: [51, 73], n: [53, 64], p: [66, 36], c: [48, 40], a: [[52, 72], [56, 80]], A: [[55, 72], [59, 80]], l: [[65, 58], [64, 80]], L: [[68, 58], [68, 80]] },
  mountain: { name: 'Mountain', h: [60, 9], n: [60, 18], p: [60, 46], a: [[57, 32], [57, 46]], A: [[63, 32], [63, 46]], l: [[58, 63], [58, 80]], L: [[62, 63], [62, 80]] },
  warrior2: { name: 'Warrior II', h: [61, 16], n: [62, 25], p: [62, 52], a: [[46, 25], [30, 25]], A: [[78, 25], [94, 25]], l: [[41, 56], [37, 80]], L: [[77, 66], [93, 80]] },
  triangle: { name: 'Triangle', h: [33, 31], n: [40, 36], p: [62, 50], a: [[38, 48], [36, 61]], A: [[42, 22], [44, 7]], l: [[49, 65], [36, 80]], L: [[76, 65], [90, 80]] },
  sphinx: { name: 'Sphinx', h: [40, 54], n: [44, 62], p: [72, 77], c: [56, 74], a: [[44, 79], [30, 79]], A: [[47, 78], [33, 78]], l: [[90, 79], [108, 79]], L: [[91, 78], [109, 77]] },
  pigeon: { name: 'Pigeon', h: [60, 35], n: [60, 44], p: [62, 72], a: [[57, 60], [52, 79]], A: [[63, 60], [68, 79]], l: [[44, 77], [62, 79]], L: [[82, 79], [103, 79]] },
  bridge: { name: 'Bridge', h: [16, 73], n: [27, 76], p: [52, 58], c: [40, 62], a: [[40, 79], [54, 80]], A: [[41, 78], [55, 79]], l: [[70, 55], [73, 80]], L: [[72, 54], [76, 79]] },
  fig4: { name: 'Figure four', h: [14, 73], n: [25, 76], p: [54, 76], a: [[40, 63], [60, 58]], A: [[42, 66], [62, 60]], l: [[78, 46], [66, 56]], L: [[64, 55], [84, 56]] },
  twist: { name: 'Lying twist', top: true, h: [60, 13], n: [60, 23], p: [60, 52], a: [[45, 23], [29, 24]], A: [[75, 23], [91, 24]], l: [[80, 58], [77, 75]], L: [[78, 61], [72, 74]] },
  knees: { name: 'Knees to chest', h: [14, 73], n: [25, 76], p: [54, 76], a: [[36, 66], [48, 56]], A: [[38, 68], [50, 58]], l: [[44, 56], [61, 51]], L: [[46, 58], [63, 54]] },
  savasana: { name: 'Savasana', h: [14, 73], n: [25, 77], p: [56, 77], a: [[40, 79], [54, 80]], A: [[41, 78], [55, 78]], l: [[76, 78], [96, 78]], L: [[77, 77], [97, 76]] }
};
function poseSVG(key, cls) {
  const [k, side] = String(key || '').split(':'), P = POSES[k]; if (!P) return '';
  const seg = (a, b, c) => `M${a[0]} ${a[1]}L${b[0]} ${b[1]}L${c[0]} ${c[1]}`;
  const far = [P.A && seg(P.n, P.A[0], P.A[1]), P.L && seg(P.p, P.L[0], P.L[1])].filter(Boolean).join(''), near = [seg(P.p, P.l[0], P.l[1]), seg(P.n, P.a[0], P.a[1])].join('');
  const spine = P.c ? `M${P.n[0]} ${P.n[1]}Q${P.c[0]} ${P.c[1]} ${P.p[0]} ${P.p[1]}` : `M${P.n[0]} ${P.n[1]}L${P.p[0]} ${P.p[1]}`;
  const g = `<path class="pf" d="${far}"/><path class="pb" d="${spine}"/><path class="pb" d="${near}"/><circle class="ph" cx="${P.h[0]}" cy="${P.h[1]}" r="6"/>`;
  return `<svg class="pose ${cls || ''}" viewBox="0 0 120 88" role="img" aria-label="${esc(P.name)}${side ? ', ' + (side === 'L' ? 'left' : 'right') + ' side' : ''}">${P.top ? '<rect class="pmat" x="20" y="4" width="80" height="80" rx="4"/>' : '<line class="pfl" x1="4" y1="84" x2="116" y2="84"/>'}<g transform="${side === 'L' ? 'translate(120 0) scale(-1 1)' : ''} translate(0 3)">${g}</g></svg>`;
}
// ---------- routines: press Go and it runs step by step ----------
const RT = { state: null, timer: null, audio: null, lock: null, swReg: null };
const rtPrefs = () => { try { return Object.assign({ sound: true, vibrate: true, notify: false, speak: true }, JSON.parse(localStorage.getItem('rtPrefs') || '{}')); } catch (e) { return { sound: true, vibrate: true, notify: false }; } };
const rtSavePrefs = p => { try { localStorage.setItem('rtPrefs', JSON.stringify(p)); } catch (e) { } };
const rtSave = () => { try { RT.state ? localStorage.setItem('rtState', JSON.stringify(RT.state)) : localStorage.removeItem('rtState'); } catch (e) { } };
const rtLocalLog = () => { try { return JSON.parse(localStorage.getItem('rtLog') || '[]'); } catch (e) { return []; } };
const rtAllLog = () => { const seen = new Set(), out = []; [...(db.routineLog || []), ...rtLocalLog()].forEach(r => { if (!seen.has(r.start)) { seen.add(r.start); out.push(r); } }); return out.sort((a, b) => b.start - a.start); };
const fmtMin = m => { const s = Math.round(m * 60); return s < 60 ? s + ' s' : s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : s / 60 + ' min'; };
const mmss = ms => { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const rtClock = ms => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
// a routine with a "build" picks blocks by priority to fit the chosen length, then scales the holds
const rtLens = () => { try { return JSON.parse(localStorage.getItem('rtLen') || '{}'); } catch (e) { return {}; } };
function rtBuild(R, mins) {
  const B = R.build; if (!B) return R;
  const len = mins || rtLens()[R.id] || B.default, rest = R.steps[B.rest];
  const sav = Math.min(6, Math.max(2, Math.round(len * 0.1 * 2) / 2)), budget = len - sav;
  const order = B.blocks.map((b, k) => ({ p: b[0], idx: b[1], k })).sort((a, b) => a.p - b.p || a.k - b.k), pick = new Set();
  let tot = 0; for (const b of order) { if (tot >= budget) break; b.idx.forEach(i => pick.add(i)); tot += b.idx.reduce((a, i) => a + R.steps[i][1], 0); }
  const f = budget / tot, steps = [...pick].sort((a, b) => a - b).map(i => { const s = R.steps[i].slice(), raw = s[1] * f; s[1] = Math.max(0.25, Math.floor(raw * 4) / 4); s.r = raw - s[1]; return s; });
  // hand out the spare 15 s slots; right and left sides of a pose always get the same time
  let q = Math.round((budget - steps.reduce((a, s) => a + s[1], 0)) * 4);
  const G = {}; steps.forEach(s => { const k = s[0].replace(/, (right|left)$/, '') + '|' + s[2].split(':')[0]; (G[k] = G[k] || []).push(s); });
  const gs = Object.values(G).sort((a, b) => b[0].r - a[0].r);
  for (let pass = 0, gave = true; q > 0 && gave; pass++) { gave = false; for (const g of gs) if (q >= g.length) { g.forEach(s => { s[1] += 0.25; }); q -= g.length; gave = true; } }
  steps.forEach(s => delete s.r);
  const last = rest.slice(); last[1] = Math.round((len - steps.reduce((a, s) => a + s[1], 0)) * 4) / 4; steps.push(last);
  return Object.assign({}, R, { name: `${R.name} (${len} min)`, steps, len });
}
function rtRoutine() { if (!RT.state) return null; const R = (db.routines || []).find(r => r.id === RT.state.rid); return R && RT.state.steps ? Object.assign({}, R, { name: RT.state.name || R.name, steps: RT.state.steps }) : R; }
function rtChime() {
  const p = rtPrefs();
  if (p.vibrate && navigator.vibrate) navigator.vibrate([300, 150, 300]);
  if (p.sound && RT.audio) {
    const c = RT.audio, t0 = c.currentTime;
    [0, 0.25].forEach((dt, k) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = k ? 880 : 660; o.connect(g); g.connect(c.destination);
      g.gain.setValueAtTime(0.0001, t0 + dt); g.gain.exponentialRampToValueAtTime(0.4, t0 + dt + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + 0.22); o.start(t0 + dt); o.stop(t0 + dt + 0.25); });
  }
}
function rtNotify(title, body) {
  if (!rtPrefs().notify || !('Notification' in window) || Notification.permission !== 'granted') return;
  const opt = { body, tag: 'routine', renotify: true, vibrate: [300, 150, 300] };
  if (RT.swReg) RT.swReg.showNotification(title, opt).catch(() => { }); else { try { new Notification(title, opt); } catch (e) { } }
}
async function rtWake(on) {
  try { if (on && 'wakeLock' in navigator && !RT.lock) { RT.lock = await navigator.wakeLock.request('screen'); RT.lock.addEventListener('release', () => { RT.lock = null; }); } if (!on && RT.lock) { await RT.lock.release(); RT.lock = null; } } catch (e) { RT.lock = null; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && RT.state && RT.state.running) rtWake(true); });
// time actually spent on the current step (pauses excluded); 'at' lets a timed-out step close at its planned end
const rtElapsed = (s, at) => s.acc + (s.running ? (at || Date.now()) - s.from : 0);
function rtClose(status, at) { // record the current step and move to the next one
  const s = RT.state, R = rtRoutine(), st = R.steps[s.i];
  s.log.push({ name: st[0], planned: st[1], actual: Math.round(rtElapsed(s, at) / 1000), status });
  s.i++; s.acc = 0; s.from = at || Date.now();
  if (s.i < R.steps.length) s.end = s.from + R.steps[s.i][1] * 60000;
}
function rtFinish() {
  const s = RT.state, R = rtRoutine(), end = Date.now();
  const rec = { rid: s.rid, name: R.name, start: s.started, end, date: iso(new Date(s.started)), active: s.log.reduce((a, x) => a + x.actual, 0), planned: R.steps.reduce((a, x) => a + x[1], 0), steps: s.log };
  const L = rtLocalLog(); L.push(rec); try { localStorage.setItem('rtLog', JSON.stringify(L)); } catch (e) { }
  RT.state = null; rtSave(); rtWake(false); clearInterval(RT.timer); rtChime();
  const done = rec.steps.filter(x => x.status !== 'skipped').length;
  rtNotify(`${R.name} routine done`, `${done} of ${rec.steps.length} steps in ${mmss(rec.active * 1000)}.`);
  $('rt-run').innerHTML = `<div class="rtdone"><b>${esc(R.name)} done</b><span>${done} of ${rec.steps.length} steps in ${mmss(rec.active * 1000)} (planned ${mmss(rec.planned * 60000)})</span><button class="ghost" data-rt="close">Close</button></div>`;
  renderRtLog();
}
function rtSpeak(txt) { try { if (!rtPrefs().speak || !('speechSynthesis' in window)) return; speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(txt); u.lang = 'en-GB'; u.rate = 0.95; speechSynthesis.speak(u); } catch (e) { } }
function rtAnnounce() { const R = rtRoutine(), s = RT.state, st = R.steps[s.i], nx = R.steps[s.i + 1]; rtChime(); rtNotify(`${st[0]} (${fmtMin(st[1])})`, nx ? `Next: ${nx[0]}` : 'Last step'); if (st[2]) setTimeout(() => rtSpeak(`${st[0]}. ${st[3] || ''}`), 600); }
function rtTick() {
  const s = RT.state; if (!s) return;
  const R = rtRoutine();
  if (s.running && Date.now() >= s.end) {
    while (s.i < R.steps.length && Date.now() >= s.end) rtClose('time up', s.end);
    rtSave(); if (s.i >= R.steps.length) return rtFinish(); rtAnnounce();
  }
  const st = R.steps[s.i], dur = st[1] * 60000, left = s.running ? s.end - Date.now() : s.left;
  const restMs = R.steps.slice(s.i + 1).reduce((a, x) => a + x[1] * 60000, 0) + Math.max(0, left), totMs = R.steps.reduce((a, x) => a + x[1] * 60000, 0);
  $('rt-run').innerHTML = `<div class="rtrun"><div class="muted">${esc(R.name)}, step ${s.i + 1} of ${R.steps.length}</div><div class="rtname">${esc(st[0])}</div>${st[2] ? poseSVG(st[2], 'big') : ''}${st[3] ? `<p class="rtcue">${esc(st[3])}</p>` : ''}<div class="rtclock">${mmss(Math.ceil(Math.max(0, left) / 1000) * 1000)}</div>` +
    `<div class="rtbar"><i style="width:${Math.min(100, 100 * (1 - left / dur)).toFixed(1)}%"></i></div><div class="muted">${R.steps[s.i + 1] ? 'Next: ' + esc(R.steps[s.i + 1][0]) + ` (${fmtMin(R.steps[s.i + 1][1])})` : 'Last step'}</div>` +
    `<div class="rtbar thin"><i style="width:${(100 * (1 - restMs / totMs)).toFixed(1)}%"></i></div><div class="muted">${mmss(restMs)} left in total</div>` +
    `<div class="rtbtns"><button class="rtok" data-rt="complete">Complete</button></div>` +
    `<div class="rtbtns"><button class="ghost" data-rt="back">Back</button><button class="ghost" data-rt="${s.running ? 'pause' : 'resume'}">${s.running ? 'Pause' : 'Resume'}</button><button class="ghost" data-rt="skip">Skip</button><button class="ghost" data-rt="plus">+1 min</button><button class="ghost" data-rt="stop">Stop</button></div></div>`;
}
function rtStart(rid) {
  const R0 = (db.routines || []).find(r => r.id === rid); if (!R0) return; const R = rtBuild(R0);
  try { RT.audio = RT.audio || new (window.AudioContext || window.webkitAudioContext)(); RT.audio.resume(); } catch (e) { }
  const now = Date.now();
  RT.state = { rid, i: 0, running: true, started: now, from: now, acc: 0, end: now + R.steps[0][1] * 60000, log: [] };
  if (R0.build) { RT.state.steps = R.steps; RT.state.name = R.name; }
  rtSave(); rtWake(true); rtAnnounce(); clearInterval(RT.timer); RT.timer = setInterval(rtTick, 250); rtTick();
  $('rt-run').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function rtAction(act) {
  if (act === 'close') { $('rt-run').innerHTML = ''; return; }
  if (act === 'clearlog') { if (confirm('Clear the routine history saved in this browser?')) { try { localStorage.removeItem('rtLog'); } catch (e) { } renderRtLog(); } return; }
  const s = RT.state, R = rtRoutine(); if (!s) return;
  const now = Date.now();
  if (act === 'pause' && s.running) { s.acc += now - s.from; s.left = s.end - now; s.running = false; rtWake(false); }
  else if (act === 'resume' && !s.running) { s.from = now; s.end = now + s.left; s.running = true; rtWake(true); }
  else if (act === 'plus') { if (s.running) s.end += 60000; else s.left += 60000; }
  else if (act === 'complete' || act === 'skip') {
    const wasRunning = s.running; if (!wasRunning) { s.running = true; s.from = now; } // closing a paused step counts its time so far
    rtClose(act === 'complete' ? 'done' : 'skipped');
    if (!wasRunning && s.i < R.steps.length) { s.running = false; s.left = R.steps[s.i][1] * 60000; }
    rtSave(); if (s.i >= R.steps.length) return rtFinish(); rtAnnounce();
  }
  else if (act === 'back' && s.i > 0) {
    s.log.pop(); s.i--; s.acc = 0; s.from = now; const ms = R.steps[s.i][1] * 60000; if (s.running) s.end = now + ms; else s.left = ms; rtAnnounce();
  }
  else if (act === 'stop') {
    if (!confirm('Stop this routine? Steps done so far are saved to the history.')) return;
    if (s.log.length) { const rec = { rid: s.rid, name: R.name, start: s.started, end: now, date: iso(new Date(s.started)), active: s.log.reduce((a, x) => a + x.actual, 0), planned: R.steps.reduce((a, x) => a + x[1], 0), steps: s.log, stopped: true };
      const L = rtLocalLog(); L.push(rec); try { localStorage.setItem('rtLog', JSON.stringify(L)); } catch (e) { } }
    RT.state = null; rtSave(); rtWake(false); clearInterval(RT.timer); $('rt-run').innerHTML = ''; renderRtLog(); return;
  }
  rtSave(); rtTick();
}
function renderRtLog() {
  if (!$('rt-log')) return;
  const L = rtAllLog();
  if (!L.length) { $('rt-log').innerHTML = '<p class="muted">No routines run yet. Each one you run is saved here with the time taken for every step.</p>'; return; }
  const by = {}; L.forEach(r => (by[r.name] = by[r.name] || []).push(r));
  const sum = '<table><thead><tr><th>Routine</th><th class="num">Runs</th><th class="num">Average</th><th class="num">Fastest</th><th class="num">Planned</th><th>Last</th></tr></thead><tbody>' +
    Object.entries(by).map(([n, rs]) => { const full = rs.filter(r => !r.stopped), av = full.length ? full.reduce((a, r) => a + r.active, 0) / full.length : 0;
      return `<tr><td><b>${esc(n)}</b></td><td class="num">${rs.length}</td><td class="num">${full.length ? mmss(av * 1000) : '-'}</td><td class="num">${full.length ? mmss(Math.min(...full.map(r => r.active)) * 1000) : '-'}</td><td class="num">${mmss(rs[0].planned * 60000)}</td><td>${fmtDate(rs[0].date)}</td></tr>`; }).join('') + '</tbody></table>';
  const runs = L.slice(0, 30).map(r => { const done = r.steps.filter(x => x.status !== 'skipped').length;
    return `<details><summary>${fmtDate(r.date)}, ${rtClock(r.start)}: ${esc(r.name)} in ${mmss(r.active * 1000)} <span class="muted">(${done} of ${r.steps.length} steps${r.stopped ? ', stopped early' : ''})</span></summary><table><thead><tr><th>Step</th><th class="num">Planned</th><th class="num">Actual</th><th>How it ended</th></tr></thead><tbody>` +
      r.steps.map(x => `<tr><td>${esc(x.name)}</td><td class="num">${mmss(x.planned * 60000)}</td><td class="num">${mmss(x.actual * 1000)}</td><td class="notes">${esc(x.status)}</td></tr>`).join('') + '</tbody></table></details>'; }).join('');
  $('rt-log').innerHTML = sum + '<h3>Runs</h3>' + runs + `<p><button class="ghost" data-rt="copylog" type="button">Copy history</button> <button class="ghost" data-rt="clearlog" type="button">Clear history</button></p><p class="muted">History is saved in this browser. To keep it on the site for every device, tap Copy history and paste it to me in the chat.</p>`;
  $('rt-log').onclick = e => { const a = e.target.dataset && e.target.dataset.rt; if (a === 'clearlog') rtAction('clearlog');
    if (a === 'copylog') { const txt = 'Routine history:\n' + rtLocalLog().map(r => `${r.date} ${rtClock(r.start)} ${r.name}: ${mmss(r.active * 1000)}${r.stopped ? ' (stopped)' : ''}. ` + r.steps.map(x => `${x.name} ${mmss(x.actual * 1000)} ${x.status}`).join('; ')).join('\n');
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => { e.target.textContent = 'Copied'; }).catch(() => { prompt('Copy this:', txt); }); } };
}
function renderRoutines() {
  const L = db.routines || []; if (!$('rt-list')) return;
  const p = rtPrefs();
  $('rt-list').innerHTML = L.map(r0 => { const r = rtBuild(r0), tot = r.steps.reduce((a, s) => a + s[1], 0), lens = r0.build ? r0.build.lengths : null;
    return `<section class="card"><div class="row"><h2>${esc(r0.name)} <small>${r.steps.length} steps, ${fmtMin(tot)}</small></h2>${lens ? `<select data-rt-len="${esc(r.id)}" aria-label="Length">${lens.map(m => `<option value="${m}"${m === r.len ? ' selected' : ''}>${m} min</option>`).join('')}</select>` : ''}<button data-rt-go="${esc(r.id)}">Go</button></div>${r.intro ? `<p class="muted">${esc(r.intro)}</p>` : ''}<ol class="rtsteps${r.steps.some(s => s[2]) ? ' yoga' : ''}">${r.steps.map(s => `<li>${s[2] ? poseSVG(s[2], 'thumb') : ''}<span>${esc(s[0])}${s[3] ? `<small class="rtcue2">${esc(s[3])}</small>` : ''}</span><span class="muted">${fmtMin(s[1])}</span></li>`).join('')}</ol></section>`; }).join('');
  $('rt-prefs').innerHTML = `<label><input type="checkbox" data-rp="sound"${p.sound ? ' checked' : ''}> Chime</label> <label><input type="checkbox" data-rp="vibrate"${p.vibrate ? ' checked' : ''}> Vibrate</label> <label><input type="checkbox" data-rp="notify"${p.notify ? ' checked' : ''}> Notifications</label> <label><input type="checkbox" data-rp="speak"${p.speak ? ' checked' : ''}> Spoken cues (yoga)</label>` +
    (('Notification' in window) ? (Notification.permission === 'denied' ? ' <span class="muted">Notifications are blocked for this site in the browser settings.</span>' : '') : ' <span class="muted">This browser does not support notifications.</span>');
  $('rt-prefs').onchange = async e => { const k = e.target.dataset.rp; if (!k) return; const q = rtPrefs(); q[k] = e.target.checked;
    if (k === 'notify' && q.notify && 'Notification' in window && Notification.permission !== 'granted') { const res = await Notification.requestPermission(); q.notify = res === 'granted'; }
    rtSavePrefs(q); renderRoutines(); };
  $('rt-list').onchange = e => { const id = e.target.dataset && e.target.dataset.rtLen; if (!id) return; const m = rtLens(); m[id] = +e.target.value; try { localStorage.setItem('rtLen', JSON.stringify(m)); } catch (x) { } renderRoutines(); };
  $('rt-list').onclick = e => { const g = e.target.dataset && e.target.dataset.rtGo; if (g) rtStart(g); };
  $('rt-run').onclick = e => { const a = e.target.dataset && e.target.dataset.rt; if (a) rtAction(a); };
  if (!RT.swReg && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').then(r => { RT.swReg = r; }).catch(() => { });
  if (!RT.state) { try { const s = JSON.parse(localStorage.getItem('rtState') || 'null'); if (s && s.log && L.find(r => r.id === s.rid)) { RT.state = s; clearInterval(RT.timer); RT.timer = setInterval(rtTick, 250); rtTick(); if (s.running) rtWake(true); } } catch (e) { } }
  renderRtLog();
}
function renderFoodLog() {
  const F = db.foodLog || [], N = (db.meals || {}).nutrition; if (!$('food-log') || !N) return;
  if (!F.length) { $('food-log').innerHTML = '<p class="muted">No days logged yet.</p>'; return; }
  const K = N.keys, ix = k => 2 + K.indexOf(k), wt = (db.weight || []).slice(-1)[0], kg = wt ? wt.kg : 77;
  const r1 = v => v >= 100 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, '');
  const cols = [['kcal', 'kcal'], ['p', 'Protein g'], ['c', 'Carbs g'], ['f', 'Fat g'], ['fib', 'Fibre g']];
  $('food-log').innerHTML = F.slice().sort((a, b) => a.date < b.date ? 1 : -1).map((day, n) => {
    const sum = k => day.items.reduce((a, i) => a + i[ix(k)], 0), T = sum('kcal');
    const rng = k => { const r = (N.ranges || []).find(x => x.k === k); if (!r) return null; let lo, hi;
      if (r.perKg) { lo = r.perKg[0] * kg; hi = r.perKg[1] * kg; } else if (r.pctEnergy) { lo = r.pctEnergy[0] / 900 * T; hi = r.pctEnergy[1] / 900 * T; } else { lo = r.min; hi = Infinity; }
      const v = sum(k); return { txt: hi === Infinity ? `${lo} g+` : `${Math.round(lo)}-${Math.round(hi)} g`, st: v < lo ? 'Low' : v > hi ? 'High' : 'OK' }; };
    const micro = Object.keys(N.targets).map(k => { const s = (N.supplements || {})[k] || 0, v = sum(k) + s, t = N.targets[k][0]; return `<span class="chip ${v >= t ? 'ok' : v >= 0.7 * t ? 'watch' : 'low'}">${esc(N.labels[k])} ${Math.round(100 * v / t)}%</span>`; }).join(' ');
    return `<details${n ? '' : ' open'}><summary>${fmtDate(day.date)}: ${Math.round(T)} kcal, ${Math.round(sum('p'))} g protein, ${Math.round(sum('c'))} g carbs${day.note ? ` <span class="muted">${esc(day.note)}</span>` : ''}</summary>` +
      `<table><thead><tr><th>Food</th>${cols.map(c => `<th class="num">${c[1]}</th>`).join('')}</tr></thead><tbody>` +
      day.items.map(i => `<tr><td>${esc(i[1])} <span class="muted">${esc(i[0])}</span></td>${cols.map(([k]) => `<td class="num">${r1(i[ix(k)])}</td>`).join('')}</tr>`).join('') +
      `<tr><td><b>Total</b></td>${cols.map(([k]) => `<td class="num"><b>${r1(sum(k))}</b></td>`).join('')}</tr>` +
      `<tr><td>Healthy day</td>${cols.map(([k]) => { const r = rng(k); return `<td class="num">${r ? r.txt + ` <span class="st st-${r.st}">${r.st}</span>` : '<span class="muted">-</span>'}</td>`; }).join('')}</tr></tbody></table>` +
      `<p class="muted">Vitamins and minerals so far, with the B12 and D tablets: ${micro}</p></details>`;
  }).join('');
}
function renderFuelRecipes() {
  const R = db.fuelRecipes || [];
  const PL = db.playlists || { lists: [] };
  if ($('c-playlists')) {
    $('c-playlists-intro').textContent = PL.intro || '';
    $('c-playlists').innerHTML = PL.lists.map(p => `<h3>${esc(p.name)} <span class="muted">${esc(p.use)}</span></h3><p>${esc(p.style)}</p><p class="muted">${esc(p.fit)}</p><details><summary>${p.tracks.length} tracks</summary><ol>${p.tracks.map(t => `<li>${esc(t)}</li>`).join('')}</ol></details>`).join('') + (PL.shared ? `<p class="muted">${esc(PL.shared)}</p>` : '');
  }
  $('c-fuelrec').innerHTML = R.map(r => `<h3>${esc(r.name)} <span class="muted">${esc(r.per)}</span></h3><p class="muted">Targets: ${esc(r.targets)}</p><h4>Ingredients</h4><ul>${r.ingredients.map(i => `<li>${esc(i)}</li>`).join('')}</ul><h4>Method</h4><ol>${r.method.map(i => `<li>${esc(i)}</li>`).join('')}</ol>${r.notes ? `<p class="muted">${esc(r.notes)}</p>` : ''}`).join('');
}
function renderGarden() {
  const G = db.garden; if (!G) return;
  $('garden-intro').textContent = `${G.plot} plot. ${G.intro}`;
  const famLabel = id => (G.families.find(f => f.id === id) || {}).label || id;
  const S = 90, pad = 16, W = 5 * S + pad * 2, C = G.compass || {}, top = 18;
  const zb = (G.zones || []).length ? 16 : 0;
  $('garden-layout').innerHTML = `<svg viewBox="0 0 ${W} ${5 * S + top + 18 + zb}" role="img" aria-label="Garden layout, 5 by 5 metres, south at the top">` +
    `<text x="${W / 2}" y="12" text-anchor="middle" class="gl">${esc(C.top)}</text><text x="${W / 2}" y="${5 * S + top + 14}" text-anchor="middle" class="gl">${esc(C.bottom)}</text>` +
    `<text x="11" y="${top + 5 * S / 2}" class="gl" transform="rotate(-90 11 ${top + 5 * S / 2})" text-anchor="middle">${esc(C.left)}</text><text x="${W - 5}" y="${top + 5 * S / 2}" class="gl" transform="rotate(90 ${W - 5} ${top + 5 * S / 2})" text-anchor="middle">${esc(C.right)}</text>` +
    (G.zones || []).map(z => `<text x="${pad + (z.x + z.w / 2) * S}" y="${5 * S + top + 30}" text-anchor="middle" class="gl">Zone ${z.z}</text>`).join('') + G.layout.map(r => `<rect x="${pad + r.x * S}" y="${top + r.y * S}" width="${r.w * S - 2}" height="${r.h * S - 2}" rx="4" class="gf gf-${r.f}"><title>${esc(r.t)} (${(r.w * r.h).toFixed(1)} m2)</title></rect>` +
      `<foreignObject x="${pad + r.x * S + 3}" y="${top + r.y * S + 3}" width="${r.w * S - 8}" height="${r.h * S - 8}"><div xmlns="http://www.w3.org/1999/xhtml" class="gt${r.h > r.w * 2 ? ' gtv' : ''}">${esc(r.t)}</div></foreignObject>`).join('') + '</svg>';
  $('garden-legend').innerHTML = G.families.filter(f => G.layout.some(l => l.f === f.id)).map(f => `<span class="gk"><i class="gf gf-${f.id}"></i>${esc(f.label)}</span>`).join(' ');
  $('garden-layout-note').textContent = G.layoutNote;
  const M = 'JFMAMJJASOND'.split('');
  $('garden-cal').innerHTML = `<table class="cal"><thead><tr><th>Crop</th>${M.map(m => `<th>${m}</th>`).join('')}</tr></thead><tbody>` +
    G.crops.map(c => `<tr><td>${c.z ? `<span class="zn">${typeof c.z === 'number' ? 'Z' + c.z : String(c.z)[0]}</span> ` : ''}${esc(c.n)}</td>${M.map((_, i) => { const m = i + 1; return `<td>${c.m.includes(m) ? '<i class="cI"></i>' : ''}${c.p.includes(m) ? '<i class="cO"></i>' : ''}${c.h.includes(m) ? '<i class="cH"></i>' : ''}</td>`; }).join('')}</tr>`).join('') + '</tbody></table>';
  $('garden-crops').innerHTML = '<table><thead><tr><th>Variety</th><th>Zone</th><th>Group</th><th>Space</th><th>Notes</th></tr></thead><tbody>' +
    G.crops.map(c => `<tr><td><b>${esc(c.n)}</b></td><td>${esc(typeof c.z === 'number' ? 'Zone ' + c.z : c.z || '')}</td><td class="notes">${esc(famLabel(c.fam))}</td><td class="notes">${esc(c.sp)}</td><td class="notes">${esc(c.note)}</td></tr>`).join('') + '</tbody></table>';
  const cur = gardenNow(G);
  $('garden-jobs').innerHTML = '<table class="sched"><thead><tr><th>Month</th><th>Early (1-10)</th><th>Mid (11-20)</th><th>Late (21-end)</th></tr></thead><tbody>' + (G.schedule || []).map(r => `<tr><td><b>${esc(r[0])}</b></td>${[1, 2, 3].map(k => `<td data-l="${['Early', 'Mid', 'Late'][k - 1]}" class="notes${cur && cur[2] === r[0] && cur[3] === k ? ' now' : ''}">${typeof r[k] === 'string' ? esc(r[k]) : GJ.filter(([j]) => r[k] && r[k][j]).map(([j, l]) => `<div class="gj"><span class="gjt gj-${j}">${l}</span> ${esc(r[k][j])}</div>`).join('')}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
  $('garden-rotation').textContent = G.rotation;
  $('garden-modules').innerHTML = '<table><thead><tr><th>Crop</th><th>Module and seeds</th><th>Time in modules</th><th>Notes and spares</th></tr></thead><tbody>' +
    (G.modules || []).map(r => `<tr><td><b>${esc(r[0])}</b></td>${r.slice(1).map(x => `<td class="notes">${esc(x)}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
  $('garden-spares').innerHTML = (G.spares || []).map(s => `<li>${esc(s)}</li>`).join('');
  $('garden-site').innerHTML = (G.site || []).map(s => `<li>${esc(s)}</li>`).join('');
  $('garden-principles').innerHTML = (G.principles || []).map(s => `<li>${esc(s)}</li>`).join('');
  if ($('garden-winter')) $('garden-winter').innerHTML = '<table><thead><tr><th>Bed</th><th>Over winter</th><th>In the ground</th><th>Harvest or flowers</th></tr></thead><tbody>' +
    (G.winter || []).map(r => `<tr><td><b>${esc(r[0])}</b></td>${r.slice(1).map(x => `<td class="notes">${esc(x)}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
  if ($('garden-relay')) $('garden-relay').innerHTML = '<table class="sched relay"><thead><tr><th>Bed</th><th>Gap or clearing</th><th>Next crop</th><th>Sow modules</th><th>Plant out</th></tr></thead><tbody>' +
    (G.relay || []).map(r => `<tr><td><b>${esc(r[0])}</b></td><td class="notes" data-l="Gap">${esc(r[1])}</td><td data-l="Next">${esc(r[2])}</td><td data-l="Sow"><b>${esc(r[3])}</b></td><td class="notes" data-l="Plant out">${esc(r[4])}</td></tr>`).join('') + '</tbody></table>';
  $('garden-succession').innerHTML = '<table><thead><tr><th>Area</th><th>Spring</th><th>Summer</th><th>Autumn and winter</th></tr></thead><tbody>' +
    (G.succession || []).map(r => `<tr><td><b>${esc(r[0])}</b></td>${r.slice(1).map(x => `<td class="notes">${esc(x)}</td>`).join('')}</tr>`).join('') + '</tbody></table>';
}
const GJ = [['s', 'Sow'], ['t', 'Transplant'], ['h', 'Harvest'], ['o', 'Other']];
const gjText = c => typeof c === 'string' ? c : GJ.filter(([k]) => c && c[k]).map(([k, l]) => `${l}: ${c[k]}`).join(' ');
const gjFirst = c => typeof c === 'string' ? c.split('. ')[0] : (GJ.map(([k, l]) => c && c[k] && !/from 20\d\d/.test(c[k]) ? `${l}: ${c[k].split('. ')[0]}` : '').find(Boolean) || '');
function gardenNow(G) {
  const S = G.schedule || [], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']; if (!S.length) return null;
  const td = today(), season = +((G.intro || '').match(/20\d\d/) || [td.slice(0, 4)])[0];
  let mi = +td.slice(5, 7) - 1, k = +td.slice(8, 10) <= 10 ? 1 : +td.slice(8, 10) <= 20 ? 2 : 3;
  if (+td.slice(0, 4) < season) { mi = 0; k = 1; }
  const r = S.find(x => MON.indexOf(x[0]) === mi) || S[0];
  return [`${r[0]} (${['early', 'mid', 'late'][k - 1]})`, gjFirst(r[k]), r[0], k];
}
function renderMeals() {
  const M = db.meals; if (!M) return;
  $('meals-intro').textContent = `From the book ${M.source}. ${M.method}`;
  const recipeOf = (w, idx) => (M.recipes || []).find(q => q.dish === w.dishes[idx]) || (M.recipes || []).filter(q => q.week === w.week)[idx];
  const card = (w, x, idx) => {
    const r = recipeOf(w, idx);
    if (!r || (!r.method && !r.buy)) return `<li>${esc(x)}</li>`;
    const buy = r.buy ? `<p><b>To buy:</b></p><ul class="buy">${r.buy.map(b => `<li>${esc(b[0])} <span class="muted">${esc(b[1])}</span></li>`).join('')}</ul>` : '';
    const cup = r.cupboard && r.cupboard.length ? `<p><b>From the cupboard:</b> ${esc(r.cupboard.join(', '))}</p>` : '';
    return `<li class="rcard"><details><summary>${esc(x)} <span class="rtag">Recipe</span></summary>${r.serves ? `<p class="muted">Serves ${esc(r.serves)}${r.prep ? `. Prep ${esc(r.prep)}, cook ${esc(r.cook)}, oven ${esc(r.oven)}` : ''}.</p>` : ''}${buy}${cup}${r.method ? `<p><b>Method:</b> ${esc(r.method)}</p>` : ''}${r.ahead ? `<p><b>Make ahead:</b> ${esc(r.ahead)}</p>` : ''}</details></li>`;
  };
  const weekList = w => {
    const items = {}, cups = new Set();
    w.dishes.forEach((x, idx) => { const r = recipeOf(w, idx); if (!r) return; (r.buy || []).forEach(([n, q]) => { (items[n] = items[n] || []).push(q); }); (r.cupboard || []).forEach(c => cups.add(c)); });
    const names = Object.keys(items); if (!names.length) return '';
    return `<details class="wklist"><summary>Shopping list for week ${w.week}</summary><ul class="buy">${names.map(n => `<li>${esc(n)} <span class="muted">${esc(items[n].every(q => /^\d+$/.test(q)) ? String(items[n].reduce((s, q) => s + +q, 0)) : items[n].join(' + '))}</span></li>`).join('')}</ul>${cups.size ? `<p><b>Check the cupboard for:</b> ${esc([...cups].join(', '))}</p>` : ''}</details>`;
  };
  const byWeek = [];
  M.weeks.forEach(w => { const g = byWeek.find(x => x.week === w.week); if (!g) byWeek.push({ ...w, orders: w.order ? [w.order] : [] }); else { Object.assign(g, w, { orders: g.orders.concat(w.order ? [w.order] : []), note: w.note || g.note }); } });
  $('meals-weeks').innerHTML = byWeek.map(w => `<h4>Week ${w.week}${w.orders.length ? ` <span class="muted">(ordered ${w.orders.map(o => parseD(o).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })).join(', ')})</span>` : ''}</h4>${w.note ? `<p class="muted">${esc(w.note)}</p>` : ''}<ul>${w.dishes.map((x, idx) => card(w, x, idx)).join('')}</ul>${weekList(w)}`).join('') +
    '<p class="muted">Shopping amounts and method summaries in my own words, based on The Quick Roasting Tin by Rukmini Iyer. Amounts are rounded to what you would buy. See the book for the exact quantities and full method.</p>';
  $('meals-standing').innerHTML = '<table><thead><tr><th>Meal</th><th>What</th></tr></thead><tbody>' + M.standing.map(m => `<tr><td><b>${esc(m.meal)}</b></td><td class="notes">${esc(m.what)}</td></tr>`).join('') + '</tbody></table>';
}
const mtKey = t => String(t || 'Other').toLowerCase().replace(/[^a-z]/g, '');
const gbp = v => '£' + v.toFixed(2);
function renderShop() {
  const S = db.shop; if (!S || !S.orders.length) return;
  const ALL = S.orders.slice().sort((a, b) => a.date < b.date ? -1 : 1), O = ALL.filter(o => !o.store), n = O.length;
  const shortD = d => parseD(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const sum = (items, f) => Math.round(items.filter(f || (() => true)).reduce((a, i) => a + i[2], 0) * 100) / 100;
  const paid = O.map(o => o.paid), total = Math.round(paid.reduce((a, b) => a + b, 0) * 100) / 100, avg = total / n;
  barChart($('chart-shop'), O.map(o => ({ label: shortD(o.date) })), [{ name: 'Paid', cls: 'bar bc1', vals: paid }],
    { refs: [{ v: avg, label: `Average ${gbp(avg)}` }], fmt: gbp, axisFmt: v => '£' + v, steps: [20, 50], label: 'Weekly shop, amount paid' });
  const nonFood = O.map(o => sum(o.items, i => i[3] === 'home' || i[3] === 'supp')), food = O.map((o, k) => sum(o.items) - nonFood[k]);
  const foodAvg = food.reduce((a, b) => a + b, 0) / n;
  const wkSpan = Math.round((parseD(O[n - 1].date) - parseD(O[0].date)) / (7 * 864e5)) + 1;
  $('shop-note').textContent = `${n} Sainsbury's orders, ${fmtDate(O[0].date)} to ${fmtDate(O[n - 1].date)}. ${gbp(total)} paid in total, average ${gbp(avg)} an order (range ${gbp(Math.min(...paid))} to ${gbp(Math.max(...paid))}). Across all ${wkSpan} weeks, including ${wkSpan - n} without a shop, that is ${gbp(total / wkSpan)} a week. Food and drink alone averages ${gbp(foodAvg)} an order before coupons.`;
  const catRows = S.cats.map(c => {
    const v = O.map(o => sum(o.items, i => i[3] === c.id)), t = v.reduce((a, b) => a + b, 0);
    return { c, v, t };
  }), grand = catRows.reduce((a, r) => a + r.t, 0);
  const td = x => `<td class="num">${x ? gbp(x) : '<span class="muted">-</span>'}</td>`;
  $('shop-cats').innerHTML = `<table><thead><tr><th>Category</th>${O.map(o => `<th class="num">${shortD(o.date)}</th>`).join('')}<th class="num">Total</th><th class="num">Per order</th><th class="num">Share</th></tr></thead><tbody>` +
    catRows.map(r => `<tr><td><b>${esc(r.c.label)}</b></td>${r.v.map(td).join('')}<td class="num"><b>${gbp(r.t)}</b></td><td class="num">${gbp(r.t / n)}</td><td class="num">${(100 * r.t / grand).toFixed(0)}%</td></tr>`).join('') +
    `<tr><td><b>Items</b></td>${O.map(o => td(sum(o.items))).join('')}<td class="num"><b>${gbp(grand)}</b></td><td class="num">${gbp(grand / n)}</td><td></td></tr>` +
    `<tr><td>Coupons</td>${O.map(o => o.coupons ? `<td class="num">-${gbp(o.coupons)}</td>` : '<td class="num"><span class="muted">-</span></td>').join('')}<td class="num">-${gbp(O.reduce((a, o) => a + o.coupons, 0))}</td><td></td><td></td></tr>` +
    `<tr><td><b>Paid</b></td>${O.map(o => `<td class="num"><b>${gbp(o.paid)}</b></td>`).join('')}<td class="num"><b>${gbp(total)}</b></td><td class="num"><b>${gbp(avg)}</b></td><td></td></tr></tbody></table>`;
  const agg = {};
  O.forEach(o => o.items.forEach(i => { const k = i[1].replace(/ [\d.]+kg$/, ''); const a = agg[k] || (agg[k] = { name: k, spend: 0, wk: new Set(), cat: i[3] }); a.spend += i[2]; a.wk.add(o.date); }));
  const catName = id => (S.cats.find(c => c.id === id) || {}).label || id;
  $('shop-top').innerHTML = '<table><thead><tr><th>Item</th><th>Category</th><th class="num">Weeks</th><th class="num">Spent</th></tr></thead><tbody>' +
    Object.values(agg).sort((a, b) => b.spend - a.spend).slice(0, 15).map(a => `<tr><td>${esc(a.name)}</td><td class="notes">${esc(catName(a.cat))}</td><td class="num">${a.wk.size} of ${n}</td><td class="num">${gbp(a.spend)}</td></tr>`).join('') + '</tbody></table>';
  const M = db.meals;
  if (M && M.recipes) {
    const price = (r, ing, w) => { // [text, buy, f, od, note, alts] -> matched receipt line and cost for that meal week
      const o = O.find(x => x.date === w.order), find = (ord, b) => ord && ord.items.find(i => i[1].toLowerCase().includes(b.toLowerCase()));
      if (ing[1]) { const ord = ing[3] && !(w.cycle > 1) ? O.find(x => x.date === ing[3]) : o, it = find(ord, ing[1]); if (it) return { it, cost: it[2] * ing[2], d: ord.date }; }
      for (const [b, f] of ing[5] || []) { const it = find(o, b); if (it) return { it, cost: it[2] * f, d: o.date }; }
      return null;
    };
    const dishesFor = w => w.dishes.map((x, idx) => M.recipes.find(q => q.dish === x) || M.recipes.filter(q => q.week === w.week)[idx]).filter(Boolean).map(r => {
      const rows = r.ing.map(g => ({ g, m: price(r, g, w) })), cost = rows.reduce((a, x) => a + (x.m ? x.m.cost : 0), 0);
      return { r, rows, cost, miss: rows.filter(x => !x.m).length };
    });
    const dishes = [];
    const weekRows = M.weeks.map(w => {
      const ds = dishesFor(w), o = O.find(x => x.date === w.order), wc = ds.reduce((a, d) => a + d.cost, 0); dishes.push(...ds);
      return `<h4>Week ${w.week}${w.cycle > 1 ? ` <span class="muted">(round ${w.cycle})</span>` : ''} ${o ? `<span class="muted">(order ${shortD(o.date)}, paid ${gbp(o.paid)}, dishes ${gbp(wc)} = ${(100 * wc / o.paid).toFixed(0)}% of the shop)</span>` : ''}</h4>` +
        ds.map(d => `<details><summary>${esc(d.r.dish)}: <b>${gbp(d.cost)}</b>${d.r.n ? ` <span class="muted">(${gbp(d.cost / d.r.n)} a portion, serves ${esc(d.r.serves)})</span>` : ''}${d.miss ? ` <span class="muted">${d.miss} not on receipts</span>` : ''}</summary>` +
          '<table><thead><tr><th>Recipe</th><th>Receipt item</th><th class="num">Share used</th><th class="num">Cost</th></tr></thead><tbody>' +
          d.rows.map(x => `<tr><td>${esc(x.g[0])}</td><td class="notes">${x.m ? esc(x.m.it[1]) + (x.m.d !== w.order ? ` (${shortD(x.m.d)} order)` : '') : '<span class="muted">not on receipts</span>'}${x.g[4] && !(x.g[3] && x.m && x.m.d === w.order) ? `<br><span class="muted">${esc(x.g[4])}</span>` : ''}</td><td class="num">${x.m ? Math.round(x.m.cost / x.m.it[2] * 100) + '%' : ''}</td><td class="num">${x.m ? gbp(x.m.cost) : ''}</td></tr>`).join('') + '</tbody></table></details>').join('');
    });
    $('shop-tin').innerHTML = weekRows.join('');
    const all = dishes.filter(d => d.r.n), per = all.reduce((a, d) => a + d.cost / d.r.n, 0) / all.length, tot = dishes.reduce((a, d) => a + d.cost, 0);
    const wks = M.weeks.filter(w => O.find(o => o.date === w.order)).length || 1;
    $('shop-tin-note').textContent = `Across ${dishes.length} cooked dishes (including repeats) the matched ingredients come to ${gbp(tot)}, about ${gbp(tot / wks)} a week and ${gbp(per)} a portion on average.`;
  }
  $('shop-orders').innerHTML = ALL.slice().reverse().map(o => `<details><summary>${fmtDate(o.date)}: ${gbp(o.paid)} (${o.items.reduce((a, i) => a + i[0], 0)} items)${o.store ? ` <span class="muted">${esc(o.store)}</span>` : ''}</summary>${o.notes ? `<p class="muted">${esc(o.notes)}</p>` : ''}<table><thead><tr><th>Qty</th><th>Item</th><th>Category</th><th class="num">Price</th></tr></thead><tbody>` +
    o.items.map(i => `<tr><td>${i[0]}</td><td>${esc(i[1])}</td><td class="notes">${esc(catName(i[3]))}</td><td class="num">${gbp(i[2])}</td></tr>`).join('') + '</tbody></table></details>').join('');
}
function renderRhr() {
  const G = db.garmin; if (!G || !G.rhrDaily.length) return;
  const pts = G.rhrDaily.map(([d, v]) => ({ t: parseD(d).getTime(), v, tip: `${fmtDate(d)}: resting HR ${v}` })), last = G.rhrDaily[G.rhrDaily.length - 1];
  lineChart($('chart-rhr'), [{ kind: 'ref', name: `Baseline ${G.rhrBaseline}`, pts: [{ t: 0, v: G.rhrBaseline }] }, { kind: 'line', cls: 'c2', noDots: true, endLabel: `${last[1]} bpm`, pts }],
    { t0: pts[0].t - 3 * 864e5, minSpan: 6, steps: [1, 2], fmt: v => v.toFixed(0), faster: 'up', label: 'Daily resting heart rate since mid August' });
  $('rhr-note').textContent = `Latest ${last[1]} bpm on ${fmtDate(last[0])}. Baseline about ${G.rhrBaseline} bpm. Source: Garmin daily summaries.`;
}
function renderTrends() {
  renderWeight(); renderBp(); renderPeakFlow(); renderRhr();
  const now = weekStart(today());
  const runs = db.runs.filter(r => r.date >= db.block.start);
  const start = weekStart(runs.map(r => r.date).sort()[0] || db.block.start), planKm = db.plan.filter(p => p.km);
  const lastPlan = planKm.map(p => weekStart(p.date)).sort().pop() || now;
  const weeks = weekKeys(start, lastPlan > now ? lastPlan : now), cats = weeks.map(k => ({ label: wkLabel(k) }));
  const inWeek = k => runs.filter(r => weekStart(r.date) === k);

  // 1. long run progression
  barChart($('chart-long'), cats, [{ name: 'Longest run', cls: 'bar bc1', vals: weeks.map(k => Math.max(0, ...inWeek(k).map(r => r.km))) }],
    { hollow: weeks.map(k => Math.max(0, ...planKm.filter(p => weekStart(p.date) === k).map(p => p.km))), refs: [{ v: 21.0975, label: 'Half marathon distance 21.1 km' }],
      fmt: v => v.toFixed(1), axisFmt: v => v, steps: [2, 5, 10], label: 'Longest run each week' });

  // 2. easy-run efficiency (speed in m/min per beat per minute)
  const eff = type => runs.filter(r => (type === 'Easy' ? /^Easy/.test(r.type) : r.type === type) && r.hr).sort((a, b) => a.date < b.date ? -1 : 1).map(r => {
    const v = (1000 / (r.secs / r.km / 60)) / r.hr;
    return { t: parseD(r.date).getTime(), v, tip: `${fmtDate(r.date)}: ${fmtPace(r.secs, r.km)} at avg HR ${r.hr}, efficiency ${v.toFixed(2)}` };
  });
  lineChart($('chart-eff'), [{ kind: 'line', cls: 'c3', endLabel: 'Easy', pts: eff('Easy') }, { kind: 'line', cls: 'c2', endLabel: 'Recovery', pts: eff('Recovery') }].filter(s => s.pts.length),
    { steps: [0.02, 0.05, 0.1], fmt: v => v.toFixed(2), faster: 'up', label: 'Easy-run efficiency over time' });

  // 3. rep progression
  const lt = l => l.time.split(':').reduce((a, n) => a * 60 + +n, 0);
  const sessions = runs.map(r => ({ r, reps: (r.laps || []).filter(l => /^Rep \d/.test(l.label) && !/abandoned/.test(l.label)) })).filter(s => s.reps.length >= 3).sort((a, b) => a.r.date < b.r.date ? -1 : 1);
  const repCls = ['c1', 'c3', 'c2', 'c0'], maxReps = Math.max(0, ...sessions.map(s => s.reps.length));
  const repCats = Array.from({ length: maxReps }, (_, i) => 'Rep ' + (i + 1));
  const sName = s => parseD(s.r.date).toLocaleDateString('en-GB', WEEKDAY_FMT);
  const pick = f => sessions.map((s, i) => ({ name: sName(s), cls: repCls[sessions.length - 1 - i], vals: repCats.map((_, j) => s.reps[j] ? f(s.reps[j]) : null) }));
  catLines($('chart-rep-pace'), repCats, pick(l => lt(l) / l.km), { steps: [5, 10, 15, 30], fmt: fmtTime, faster: 'down', label: 'Pace per rep, by session' });
  catLines($('chart-rep-hr'), repCats, pick(l => l.hr), { steps: [2, 5, 10], fmt: v => Math.round(v), faster: 'up', label: 'Average HR per rep, by session' });

  // 4. weekly volume split by HR zone (hours)
  const wz = weeks.map(k => { const z = [0, 0, 0, 0, 0, 0]; inWeek(k).forEach(r => { const zs = r.zones || [0, 0, 0, 0, 0]; z[0] += Math.max(0, r.secs - zs.reduce((a, b) => a + b, 0)); zs.forEach((s, i) => z[i + 1] += s); }); return z; });
  barChart($('chart-zones'), cats, [0, 1, 2, 3, 4, 5].map(n => ({ name: n ? 'Z' + n : '<Z1', cls: 'bar zf' + n, vals: wz.map(z => z[n] / 3600) })),
    { fmt: v => v.toFixed(1) + ' h', axisFmt: v => v + ' h', steps: [0.5, 1, 2], label: 'Weekly time by HR zone' });
  $('zones-legend').innerHTML = '<span class="z z0">&lt;Z1</span> ' + [1, 2, 3, 4, 5].map(n => `<span class="z z${n}">Z${n}</span>`).join(' ');

  // 5. weekly training load, with 4-week average
  const load = weeks.map(k => inWeek(k).reduce((a, r) => a + runLoad(r), 0));
  const first = load.findIndex(v => v > 0);
  const avg = load.map((_, i) => weeks[i] <= now && i >= first ? load.slice(Math.max(first, i - 3), i + 1).reduce((x, y) => x + y, 0) / (i - Math.max(first, i - 3) + 1) : null);
  barChart($('chart-load'), cats, [{ name: 'Training load', cls: 'bar bc2', vals: load.map((v, i) => weeks[i] <= now ? v : 0) }],
    { line: { name: '4-week average', vals: avg }, fmt: v => Math.round(v), axisFmt: v => v, steps: [50, 100, 200, 250], label: 'Weekly training load' });
}


// ---------- history tab (Garmin CSV, 2019 to now) ----------
function renderAnnual() {
  const H = db.history; if (!H || !H.runsAll) return;
  const all = H.runsAll.map(([date, km, secs, hr, asc, cal, tm]) => ({ date, km, secs, hr, asc, cal, tm }))
    .concat(db.runs.filter(r => r.date > H.exportEnd).map(r => ({ date: r.date, km: r.km, secs: r.secs, hr: r.hr, asc: r.asc || 0, cal: r.cal || 0, tm: 0 })));
  const t = today(), md = t.slice(5), years = [...new Set(all.map(r => +r.date.slice(0, 4)))].sort((a, b) => a - b), cur = +t.slice(0, 4);
  const ymax = Math.max(...years);
  const S = years.map(y => {
    const rs = all.filter(r => +r.date.slice(0, 4) === y), km = rs.reduce((a, r) => a + r.km, 0), s = rs.reduce((a, r) => a + r.secs, 0);
    const W = {}, M = {}; rs.forEach(r => { const w = weekStart(r.date); W[w] = (W[w] || 0) + r.km; const m = r.date.slice(0, 7); M[m] = (M[m] || 0) + r.km; });
    const hrs = rs.filter(r => r.hr), hw = hrs.reduce((a, r) => a + r.hr * r.secs, 0) / (hrs.reduce((a, r) => a + r.secs, 0) || 1);
    const bw = Object.entries(W).sort((a, b) => b[1] - a[1])[0], bm = Object.entries(M).sort((a, b) => b[1] - a[1])[0];
    const to = rs.filter(r => r.date.slice(5) <= md);
    return { y, runs: rs.length, km, h: s / 3600, asc: rs.reduce((a, r) => a + r.asc, 0), cal: rs.reduce((a, r) => a + r.cal, 0), pace: km ? s / km : 0, hr: hw,
      longest: Math.max(...rs.map(r => r.km)), n10: rs.filter(r => r.km >= 10).length, n15: rs.filter(r => r.km >= 15).length, n20: rs.filter(r => r.km >= 20).length,
      wks: Object.keys(W).length, perWk: km / Object.keys(W).length, bw, bm, tm: rs.filter(r => r.tm).length, ytdKm: to.reduce((a, r) => a + r.km, 0), ytdRuns: to.length, ytdH: to.reduce((a, r) => a + r.secs, 0) / 3600 };
  });
  const partial = y => y === years[0] || y === ymax;
  const lab = s => ({ label: s.y + (partial(s.y) ? '*' : '') });
  const f0 = v => Math.round(v).toLocaleString('en-GB'), f1 = v => v.toFixed(1);
  const md2 = parseD(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const totKm = S.reduce((a, s) => a + s.km, 0), totH = S.reduce((a, s) => a + s.h, 0), totRuns = S.reduce((a, s) => a + s.runs, 0), totAsc = S.reduce((a, s) => a + s.asc, 0);
  $('annual-note').textContent = `${f0(totRuns)} runs, ${f0(totKm)} km and ${f0(totH)} hours on your feet since ${fmtDate(all[0].date)}, with ${f0(totAsc)} m of climbing. The best year so far is ${S.slice().sort((a, b) => b.km - a.km)[0].y} with ${f0(S.slice().sort((a, b) => b.km - a.km)[0].km)} km.`;
  barChart($('chart-yr-km'), S.map(lab), [{ name: 'Distance', cls: 'bar bc1', vals: S.map(s => s.km) }], { fmt: v => f0(v) + ' km', axisFmt: v => v, steps: [100, 200, 250], label: 'Distance per year' });
  barChart($('chart-yr-h'), S.map(lab), [{ name: 'Time on feet', cls: 'bar bc3', vals: S.map(s => s.h) }], { fmt: v => f0(v) + ' h', axisFmt: v => v, steps: [20, 25, 50], label: 'Time on feet per year' });
  barChart($('chart-yr-runs'), S.map(lab), [{ name: 'Activities', cls: 'bar bc2', vals: S.map(s => s.runs) }], { fmt: v => f0(v), axisFmt: v => v, steps: [20, 25, 50], label: 'Runs per year' });
  const cols = [['Year', s => `<b>${s.y}${partial(s.y) ? '*' : ''}</b>`], ['Runs', s => s.runs], ['Distance km', s => f0(s.km)], ['Time on feet h', s => f1(s.h)], ['Climb m', s => f0(s.asc)], ['Calories', s => f0(s.cal)],
    ['Avg pace /km', s => fmtTime(s.pace)], ['Avg HR', s => s.hr ? Math.round(s.hr) : ''], ['Longest km', s => f1(s.longest)], ['Runs 10 km+', s => s.n10], ['Runs 15 km+', s => s.n15], ['Runs 20 km+', s => s.n20],
    ['Weeks with a run', s => s.wks], ['km per active week', s => f1(s.perWk)], ['Biggest week km', s => `${f1(s.bw[1])} <span class="muted">${parseD(s.bw[0]).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</span>`],
    ['Biggest month km', s => `${f0(s.bm[1])} <span class="muted">${parseD(s.bm[0] + '-01').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' })}</span>`], ['Treadmill runs', s => s.tm || ''], [`km to ${md2}`, s => f0(s.ytdKm)]];
  $('annual-table').innerHTML = `<table><thead><tr>${cols.map((c, i) => `<th${i ? ' class="num"' : ''}>${c[0]}</th>`).join('')}</tr></thead><tbody>` +
    S.map(s => `<tr>${cols.map((c, i) => `<td${i ? ' class="num"' : ''}>${c[1](s)}</td>`).join('')}</tr>`).join('') +
    `<tr><td><b>All</b></td><td class="num"><b>${f0(totRuns)}</b></td><td class="num"><b>${f0(totKm)}</b></td><td class="num"><b>${f1(totH)}</b></td><td class="num"><b>${f0(totAsc)}</b></td><td class="num"><b>${f0(S.reduce((a, s) => a + s.cal, 0))}</b></td>${'<td></td>'.repeat(12)}</tr></tbody></table>`;
  const oth = H.other || {}, ys = Object.keys(oth);
  $('annual-other').textContent = ys.length ? 'Other activities logged in the export: ' + ys.map(y => `${y}: ` + Object.entries(oth[y]).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(', ')).join('. ') + '.' : '';
}
function renderHistory() {
  const H = db.history; if (!H) return;
  $('history-notes').innerHTML = H.notes.map(sec => `<h4>${esc(sec.heading)}</h4><ul>${sec.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`).join('');

  // weekly distance and longest run: this block vs the marathon block, by week of block (week 1 contains 1 Sept)
  const wk0 = parseD(weekStart(db.block.start)).getTime(), idxOf = d => Math.round((parseD(weekStart(d)).getTime() - wk0) / (7 * 864e5));
  const cur = idxOf(today()), mine = {};
  db.runs.filter(r => r.date >= db.block.start).forEach(r => { const w = mine[idxOf(r.date)] ||= { km: 0, long: 0 }; w.km += r.km; w.long = Math.max(w.long, r.km); });
  const n = H.block.length, cats = Array.from({ length: n }, (_, i) => String(i + 1)), mark = [{ i: n - 1, label: 'Marathon 12 Apr' }];
  const both = f => [{ name: '2025/26', cls: 'c2', vals: H.block.map(f) }, { name: 'Now', cls: 'c1', vals: cats.map((_, i) => i <= cur ? f(mine[i] || { km: 0, long: 0 }) : null) }];
  catLines($('chart-hist-km'), cats, both(w => w.km), { steps: [5, 10, 20], fmt: v => v.toFixed(0), faster: 'up', labelEvery: 4, marks: mark, label: 'Weekly distance, this block against the marathon block' });
  const bothLong = both(w => w.long); bothLong[0].vals[n - 1] = null;   // leave the 45 km race out so the weekly long runs stay readable
  catLines($('chart-hist-long'), cats, bothLong, { steps: [2, 5, 10], fmt: v => v.toFixed(0), faster: 'up', labelEvery: 4, marks: mark, label: 'Longest run each week, this block against the marathon block' });

  // monthly distance
  const inMarathon = m => m >= '2025-09' && m <= '2026-04', inNow = m => m >= db.block.start.slice(0, 7);
  const mcats = H.monthly.map(x => ({ label: new Date(x.m + '-01T12:00:00').toLocaleDateString('en-GB', { month: 'short', year: '2-digit' }) }));
  const pick = f => H.monthly.map(x => f(x.m) ? x.km : 0);
  barChart($('chart-hist-month'), mcats, [{ name: 'Other months', cls: 'bar bc2', vals: pick(m => !inMarathon(m) && !inNow(m)) },
    { name: 'Marathon block', cls: 'bar bc3', vals: pick(inMarathon) }, { name: 'This block', cls: 'bar bc1', vals: pick(inNow) }],
    { fmt: v => v.toFixed(0) + ' km', axisFmt: v => v, steps: [25, 50, 100], noTotals: true, labelEvery: 6, label: 'Running distance per month since mid-2022' });

  // easy-run efficiency by month
  const ts = m => parseD(m + '-15').getTime();
  lineChart($('chart-hist-eff'), [{ kind: 'line', cls: 'c3', endLabel: 'Easy runs', pts: H.eff.map(e => ({ t: ts(e.m), v: e.ef, tip: `${e.m}: efficiency ${e.ef} from ${e.n} runs, average ${fmtTime(e.pace)}/km at HR ${e.hr}` })) }],
    { t0: parseD('2025-01-01').getTime(), steps: [0.02, 0.05, 0.1], fmt: v => v.toFixed(2), faster: 'up', label: 'Easy-run efficiency by month' });

  const G = db.garmin;
  if (G) {
    lineChart($('chart-hist-rhr'), [{ kind: 'line', cls: 'c2', noDots: true, endLabel: `${G.rhrWeekly[G.rhrWeekly.length - 1][1]} bpm`, pts: G.rhrWeekly.map(([d, v]) => ({ t: parseD(d).getTime(), v, tip: `Week from ${fmtDate(d)}: resting HR ${v}` })) }],
      { t0: parseD('2024-01-01').getTime(), steps: [1, 2, 5], fmt: v => v.toFixed(0), faster: 'up', label: 'Weekly average resting heart rate since 2024' });
    lineChart($('chart-hist-vo2'), [{ kind: 'line', cls: 'c3', noDots: true, endLabel: `${G.vo2Monthly[G.vo2Monthly.length - 1][1]}`, pts: G.vo2Monthly.map(([m, v]) => ({ t: parseD(m + '-15').getTime(), v, tip: `${m}: Garmin VO2 max ${v}` })) }],
      { t0: parseD('2020-01-01').getTime(), t1: parseD('2026-12-01').getTime(), steps: [1, 2, 5], fmt: v => v.toFixed(0), faster: 'up', label: 'Garmin VO2 max by month since 2020' });
  }
  // race-effort fitness (VDOT)
  const ser = (dist, cls, kind) => ({ kind: 'line', cls, noLine: kind === 'steady', endLabel: kind === 'race' ? dist : '',
    pts: H.efforts.filter(e => e.dist === dist && e.kind === kind).map(e => ({ t: parseD(e.date).getTime(), v: e.vdot,
      tip: `${fmtDate(e.date)}: ${dist} ${fmtTime(e.secs)} (${e.km} km)${e.hr ? `, HR ${e.hr}/${e.mhr}` : ''}, VDOT ${e.vdot}${kind === 'steady' ? '. Steady effort, not a race' : ''}` })) });
  const est = sortedEsts().slice(-1)[0];
  lineChart($('chart-hist-vdot'), [...(est ? [{ kind: 'ref', name: `Estimate now ${est.vdot}`, pts: [{ t: 0, v: est.vdot }] }] : []),
    ser('5K', 'c1', 'race'), ser('10K', 'c2', 'race'), ser('HM', 'c3', 'race'),
    { kind: 'line', cls: 'c4', noLine: true, pts: H.efforts.filter(e => e.kind === 'steady').map(e => ({ t: parseD(e.date).getTime(), v: e.vdot, tip: `${fmtDate(e.date)}: ${e.dist} ${fmtTime(e.secs)} (${e.km} km), HR ${e.hr}/${e.mhr}, VDOT ${e.vdot}. Steady effort, not a race` })) }].filter(s => s.pts.length),
    { t0: parseD('2019-01-01').getTime(), t1: parseD('2026-12-01').getTime(), steps: [1, 2, 5], fmt: v => v.toFixed(0), faster: 'up', label: 'Fitness (VDOT) from race efforts, 2019 to now' });
}

// ---------- long-term training plan (Training tab) ----------
const PHASE_RACE = { found: 'base', reset1: 'base', reset2: 'base', hm1: 'hm', hm2: 'hm', hms: 'hm', hmt: 'hm', k10: 'k10', k10t: 'k10', k5: 'k5', k5t: 'k5' };
const PHASE_SHORT = { found: 'Base', hm1: 'HM build 1', hm2: 'HM build 2', hms: 'HM specific', hmt: 'Taper', reset1: 'Reset', k10: '10K build', k10t: 'Taper', reset2: 'Reset', k5: '5K', k5t: 'Taper' };
const planWeekEnd = w => { const d = parseD(w.start); d.setDate(d.getDate() + 6); return iso(d); };
function weekActual(k) {
  const rs = db.runs.filter(r => weekStart(r.date) === k);
  return { km: rs.reduce((a, r) => a + r.km, 0), long: Math.max(0, ...rs.map(r => r.km)), n: rs.length };
}
function planStatus(w) {
  const t = today(); if (t < w.start) return '';
  if (t <= planWeekEnd(w)) return 'in progress';
  const r = weekActual(w.start).km / w.km; return r < 0.85 ? 'under' : r > 1.15 ? 'over' : 'on plan';
}

// weekly distance (or long run): actual bars against the dotted plan, with phase bands and race markers
function planChart(el, metric) {
  const P = db.longPlan; if (!P || !P.weeks.length) return;
  const first = weekStart(db.runs.map(r => r.date).filter(d => d >= db.block.start).sort()[0] || db.block.start), last = P.weeks[P.weeks.length - 1].start;
  const weeks = weekKeys(first, last), N = weeks.length, now = weekStart(today());
  const W = 760, H = 320, m = { l: 44, r: 14, t: 48, b: 34 }, cw = (W - m.l - m.r) / N, x = i => m.l + (i + 0.5) * cw;
  const val = k => weekActual(k)[metric], planOf = k => { const w = P.weeks.find(p => p.start === k); return w ? w : null; };
  const maxV = Math.max(1, ...weeks.map(k => weeks.indexOf(k) <= weeks.indexOf(now) ? val(k) : 0), ...P.weeks.map(w => w[metric]));
  const [step, top] = niceTop(maxV, metric === 'km' ? [5, 10, 20] : [2, 5, 10]);
  const y = v => m.t + (1 - v / top) * (H - m.t - m.b), idx = k => weeks.indexOf(k);
  let g = '', labels = '';
  P.phases.forEach(p => {
    const i0 = idx(p.start), i1 = idx(weekStart(p.end)); if (i0 < 0) return;
    const taper = /taper|race/i.test(p.name);
    g += `<rect x="${m.l + i0 * cw}" y="${m.t}" width="${(i1 - i0 + 1) * cw}" height="${H - m.t - m.b}" class="pband pb-${PHASE_RACE[p.id]}${taper ? ' pb-strong' : ''}"><title>${esc(p.name)}: ${esc(p.focus)}</title></rect>`;
    if ((i1 - i0 + 1) * cw >= 46) labels += `<text class="plab" x="${m.l + (i0 + (i1 - i0 + 1) / 2) * cw}" y="${m.t + 12}" text-anchor="middle">${esc(PHASE_SHORT[p.id])}</text>`;
  });
  for (let v = 0; v <= top + 1e-9; v += step) g += `<line x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`;
  let lastMonth = '';
  weeks.forEach((k, i) => { const d = parseD(k), lab = d.toLocaleDateString('en-GB', { month: 'short' }) + " '" + String(d.getFullYear()).slice(2);
    if (lab !== lastMonth && d.getDate() <= 7) { lastMonth = lab; g += `<text x="${x(i)}" y="${H - 10}" text-anchor="middle">${lab}</text>`; } });
  weeks.forEach((k, i) => { if (i <= idx(now)) { const v = val(k); if (v > 0) g += `<rect x="${x(i) - cw * 0.34}" y="${y(v)}" width="${cw * 0.68}" height="${y(0) - y(v)}" class="bar bc1"><title>Week from ${fmtDate(k)}: ${v.toFixed(1)} km actual</title></rect>`; } });
  const pw = P.weeks.map(w => ({ w, i: idx(w.start) })).filter(p => p.i >= 0);
  g += `<polyline points="${pw.map(p => `${x(p.i).toFixed(1)},${y(p.w[metric]).toFixed(1)}`).join(' ')}" class="proj c2"/>`;
  pw.forEach(({ w, i }) => {
    const done = w.start <= now, act = done ? val(w.start) : null, tip = `Week from ${fmtDate(w.start)}: plan ${w[metric]} km (${w.type})${act != null && w.start < now ? `, actual ${act.toFixed(1)} km` : ''}`;
    if (w.type === 'race') g += `<path d="M${x(i)},${y(w[metric]) - 7} l6,7 l-6,7 l-6,-7 z" class="pdia"><title>${esc(tip)}</title></path>`;
    else g += `<circle cx="${x(i)}" cy="${y(w[metric])}" r="${w.type === 'recovery' || w.type === 'taper' || w.type === 'reset' ? 3.6 : 2.6}" class="pdot ${w.type === 'recovery' || w.type === 'taper' || w.type === 'reset' ? 'hollow-dot' : ''}"><title>${esc(tip)}</title></circle>`;
  });
  [...db.goals].sort((a, b) => a.date < b.date ? -1 : 1).forEach((gl, gi) => { const i = idx(weekStart(gl.date)); if (i < 0) return;
    g += `<line x1="${x(i)}" x2="${x(i)}" y1="${m.t - 6}" y2="${H - m.b}" class="ref"/>`; labels += `<text class="rlab" x="${Math.min(x(i), W - 6)}" y="${m.t - 12 - (gi % 2) * 13}" text-anchor="${x(i) > W - 70 ? 'end' : 'middle'}">${esc(shortName(gl))} ${parseD(gl.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</text>`; });
  if (idx(now) >= 0) g += `<line x1="${x(idx(now))}" x2="${x(idx(now))}" y1="${m.t}" y2="${H - m.b}" class="todayline"/>`;
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${metric === 'km' ? 'Weekly distance' : 'Longest run'}: actual against the training plan">${g}${labels}</svg>`;
}

function renderPlan() {
  const P = db.longPlan; if (!P) return;
  planChart($('chart-plan-km'), 'km'); planChart($('chart-plan-long'), 'long');
  $('plan-legend').innerHTML = '<span><span class="sw sw-base"></span>Base / reset</span> <span><span class="sw sw-hm"></span>Half marathon</span> <span><span class="sw sw-k10"></span>10K</span> <span><span class="sw sw-k5"></span>5K</span>';
  const now = weekStart(today());
  const fmtD = s => parseD(s).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit' });
  $('plan-phases').innerHTML = '<table><thead><tr><th>Phase</th><th>Dates</th><th>Weeks</th><th>Weekly km</th><th>Long run</th><th>Focus</th></tr></thead><tbody>' +
    P.phases.map(p => `<tr><td><b>${esc(p.name)}</b></td><td>${fmtD(p.start)} to ${fmtD(p.end)}</td><td class="num">${p.weeks}</td><td>${p.kmMin === p.kmMax ? p.kmMax : p.kmMin + ' to ' + p.kmMax}</td><td>${p.longMax == null ? '' : p.longMin === p.longMax ? p.longMax : p.longMin + ' to ' + p.longMax} km</td><td class="notes">${esc(p.focus)}</td></tr>`).join('') + '</tbody></table>';
  $('plan-assumptions').innerHTML = '<h4>Assumptions to check</h4><ul>' + P.assumptions.map(a => `<li>${esc(a)}</li>`).join('') + '</ul>';
  $('plan-weeks').innerHTML = P.phases.map(p => {
    const ws = P.weeks.filter(w => w.phase === p.id), cur = p.start <= iso(new Date()) && iso(new Date()) <= p.end || (ws.some(w => w.start === now));
    return `<details${cur ? ' open' : ''}><summary>${esc(p.name)} <span class="muted">${fmtD(p.start)} to ${fmtD(p.end)}</span></summary><div class="table-wrap"><table><thead><tr><th>Week from</th><th>Type</th><th>Plan km</th><th>Actual km</th><th>Long run plan / actual</th><th>Status</th><th>Sessions</th></tr></thead><tbody>` +
      ws.map(w => { const a = weekActual(w.start), st = planStatus(w), past = w.start <= now;
        return `<tr><td>${fmtDate(w.start)}</td><td>${esc(w.type)}</td><td class="num">${w.km}</td><td class="num">${past ? a.km.toFixed(1) : ''}</td><td>${w.long} km${past && w.start < now ? ' / ' + a.long.toFixed(1) : ''}</td>` +
          `<td>${st ? `<span class="st st-${st.replace(' ', '-')}">${st}</span>` : ''}</td>` +
          `<td class="notes"><b>Sat</b> ${esc(w.sat)}<br><b>Sun</b> ${esc(w.sun)}<br><b>Mon</b> ${esc(w.mon)}<br><b>Wed</b> ${esc(w.wed)}${w.opt ? `<br>${esc(w.opt)}` : ''}${w.fuel ? `<br><b>Fuel</b> ${esc(w.fuel)}` : ''}${w.note ? `<br><span class="muted">${esc(w.note)}</span>` : ''}</td></tr>`; }).join('') + '</tbody></table></div></details>'; }).join('');
  $('plan-checkpoints').innerHTML = '<table><thead><tr><th>Date</th><th>Checkpoint</th><th>Target</th></tr></thead><tbody>' +
    P.checkpoints.map(c => `<tr class="${c.date < today() ? 'past' : ''}"><td>${fmtDate(c.date)}</td><td><b>${esc(c.what)}</b></td><td class="notes">${esc(c.target)}</td></tr>`).join('') + '</tbody></table>';
  $('plan-principles').innerHTML = P.principles.map(s => `<h4>${esc(s.heading)}</h4><ul>${s.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`).join('');
  $('plan-races').innerHTML = P.races.map(r => `<h4>${esc(r.name)}</h4><ul>${r.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`).join('');
}

// ---------- tabs ----------
const LEGACY = { train: 'running', review: 'running', trends: 'running', history: 'running', plan: 'running', profile: 'running' };
function showTab(name) {
  name = LEGACY[name] || name;
  if (!document.querySelector(`[data-panel="${name}"]`)) name = 'home';
  document.querySelectorAll('[data-panel]').forEach(p => p.hidden = p.dataset.panel !== name);
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  history.replaceState(null, '', '#' + name);
  window.scrollTo(0, 0);
}
$('tabs').addEventListener('click', e => e.target.dataset.tab && showTab(e.target.dataset.tab));
window.addEventListener('hashchange', () => showTab(location.hash.slice(1)));
document.addEventListener('click', e => {
  const j = e.target.closest && e.target.closest('[data-jump]');
  if (j) { e.preventDefault(); const t = document.getElementById(j.dataset.jump); if (t) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
});

function render() {
  document.querySelectorAll('.u').forEach(e => e.textContent = units);
  renderStats(); renderNext(); renderChart(); renderTable(); renderProfile(); renderReview(); renderTrends(); renderHistory(); renderAnnual(); renderPlan(); renderMeals(); renderNutrition(); renderFoodLog(); renderShop(); renderFuelRecipes(); renderSupplements(); renderGarden(); renderPacking(); renderNT(); renderMedia(); renderReadStats(); renderOutfits(); renderCurriculum(); renderRoutines(); renderJournal(); renderYearGoals();
  renderHome();
  Object.keys(COLS).forEach(renderCol);
}

render(); showTab(location.hash.slice(1) || 'home');
