// Briefing: route + time weather package, plain-language rundown, and Claude Q&A.
import * as D from './decode.js';
import * as G from './geo.js';
import { store, esc, awc, getJSON, fmtTime, zAndLocal, cat, normalizeId } from './util.js';

const CRUISE_DEFAULT = 6000;
const GAIRMET_NAMES = {
  ICE: 'Icing', 'TURB-HI': 'Turbulence (high)', 'TURB-LO': 'Turbulence (low)', LLWS: 'Low-level wind shear',
  SFC_WND: 'Strong surface winds', IFR: 'IFR conditions', MT_OBSC: 'Mountain obscuration',
};
const NOTAM_SEARCH = 'https://notams.aim.faa.gov/notamSearch/';

let chat = []; // [{role, content}]
let pkg = null; // the current briefing package

export function briefView($view) {
  const f = store.briefForm || {};
  const defTime = new Date(Date.now() + 30 * 60e3);
  defTime.setMinutes(Math.ceil(defTime.getMinutes() / 15) * 15, 0, 0);
  const localISO = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
  $view.innerHTML = `
    <form id="bf" class="block bform">
      <h2>Briefing</h2>
      <div class="frow">
        <label>From<input name="from" required maxlength="4" autocapitalize="characters" value="${esc(f.from || '')}" placeholder="KSEA"></label>
        <label>To<input name="to" maxlength="4" autocapitalize="characters" value="${esc(f.to || '')}" placeholder="optional"></label>
        <label>Alternate<input name="alt" maxlength="4" autocapitalize="characters" value="${esc(f.alt || '')}" placeholder="optional"></label>
      </div>
      <div class="frow">
        <label class="grow">Departure (local)<input name="etd" type="datetime-local" value="${localISO(defTime)}"></label>
      </div>
      <div class="frow">
        <label>Time enroute<input name="ete" inputmode="decimal" value="${esc(f.ete || '1:00')}" placeholder="h:mm"></label>
        <label>Cruise alt (ft)<input name="cruise" inputmode="numeric" value="${esc(f.cruise || CRUISE_DEFAULT)}"></label>
      </div>
      <button class="primary">Get briefing</button>
      <details class="settings"><summary class="muted small">AI settings</summary>
        <label class="small">Passcode (if you set APP_PASSCODE in Vercel)
          <input id="pass" type="password" value="${esc(store.passcode)}" autocomplete="off"></label>
      </details>
    </form>
    <div id="bout"></div>`;
  document.getElementById('pass').onchange = (e) => { store.passcode = e.target.value; };
  document.getElementById('bf').onsubmit = (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    store.briefForm = { from: fd.from, to: fd.to, alt: fd.alt, ete: fd.ete, cruise: fd.cruise };
    runBriefing(fd);
  };
  const last = store.lastBrief;
  if (last && f.from) {
    pkg = last; chat = last.chat || [];
    render();
    note(`Showing your last briefing from ${new Date(last.fetchedAt).toLocaleString()}. Tap Get briefing to refresh.`);
  }
}

function note(msg) {
  const out = document.getElementById('bout');
  out.insertAdjacentHTML('afterbegin', `<p class="muted small center">${esc(msg)}</p>`);
}

function parseETE(s) {
  if (!s) return 60;
  if (s.includes(':')) { const [h, m] = s.split(':').map(Number); return (h || 0) * 60 + (m || 0); }
  const n = Number(s); return Number.isFinite(n) ? (n <= 12 ? n * 60 : n) : 60; // "1.5" hours or "90" minutes
}

async function runBriefing(fd) {
  const out = document.getElementById('bout');
  out.innerHTML = '<p class="muted center">Gathering weather…</p>';
  const from = normalizeId(fd.from);
  const to = fd.to ? normalizeId(fd.to) : null;
  const alt = fd.alt ? normalizeId(fd.alt) : null;
  const etd = Math.round(new Date(fd.etd).getTime() / 1000) || Math.round(Date.now() / 1000);
  const eteMin = to ? parseETE(fd.ete) : 0;
  const eta = etd + eteMin * 60;
  const cruise = Number(fd.cruise) || CRUISE_DEFAULT;
  const ids = [...new Set([from, to, alt].filter(Boolean))];

  try {
    // 1) Where are these airports?
    let apts = await awc('airport', { ids: ids.join(',') }).catch(() => []);
    const missing = ids.filter((id) => !apts.find((a) => a.icaoId === id));
    if (missing.length) {
      const st = await awc('stationinfo', { ids: missing.join(',') }).catch(() => []);
      apts = apts.concat(st.map((s) => ({ icaoId: s.icaoId, name: s.site, lat: s.lat, lon: s.lon, elev: s.elev, runways: [] })));
    }
    const pos = Object.fromEntries(apts.map((a) => [a.icaoId, { lat: Number(a.lat), lon: Number(a.lon) }]));
    if (!pos[from]) throw new Error(`Couldn't find ${from}.`);
    if (to && !pos[to]) throw new Error(`Couldn't find ${to}.`);

    // 2) Route geometry
    const A = pos[from];
    const B = to ? pos[to] : pos[from];
    const distance = G.distNm(A, B);
    const course = to ? G.courseDeg(A, B) : null;
    const dense = to ? G.densify(A, B, 10) : [{ ...A, f: 0 }];
    const nWind = !to ? 1 : Math.min(5, Math.max(2, Math.ceil(distance / 150) + 1));
    const windPts = Array.from({ length: nWind }, (_, i) => {
      const f = nWind === 1 ? 0 : i / (nWind - 1);
      const p = to ? G.interpolate(A, B, f) : A;
      return { ...p, f, label: i === 0 ? from : (i === nWind - 1 && to ? to : `${Math.round(f * distance)} nm`), time: etd + f * (eta - etd) };
    });
    const buffer = to ? 25 : 50;

    // 3) Everything in parallel; a failure in one product shouldn't sink the briefing.
    const S = (p) => p.then((v) => ({ ok: true, v }), (e) => ({ ok: false, e: String(e.message || e) }));
    const offices = [...new Map([from, to, alt].filter(Boolean).map((id) => [id, pos[id]]).filter(([, p]) => p)).entries()];
    const [metars, tafs, winds, afds, sigs, gairs, cwas, pireps, notams] = await Promise.all([
      S(awc('metar', { ids: ids.join(','), hours: 2 })),
      S(awc('taf', { ids: ids.join(',') })),
      S(Promise.all(windPts.map((p) => getJSON(`/api/winds?lat=${p.lat}&lon=${p.lon}&time=${new Date(p.time * 1000).toISOString()}`).then((w) => ({ ...w, label: p.label, f: p.f }))))),
      S(Promise.all(offices.map(([id, p]) => getJSON(`/api/afd?lat=${p.lat}&lon=${p.lon}`).then((r) => ({ ...r, for: id })).catch(() => null)))),
      S(awc('airsigmet', {})),
      S(awc('gairmet', {})),
      S(awc('cwa', {})),
      S(Promise.all([from, to].filter(Boolean).map((id) => awc('pirep', { id, distance: 100, age: 3 }).catch(() => [])))),
      S(getJSON(`/api/notams?ids=${ids.join(',')}`)),
    ]);

    // 4) Filter hazards to the route and time window.
    const t0 = etd - 1800, t1 = eta + 1800;
    const overlaps = (a, b) => a <= t1 && b >= t0;
    const hazards = [];
    for (const s of sigs.ok ? sigs.v : []) {
      if (!overlaps(s.validTimeFrom, s.validTimeTo) || !G.polygonTouchesRoute(s.coords, dense, buffer)) continue;
      hazards.push({
        kind: s.airSigmetType === 'SIGMET' && s.hazard === 'CONVECTIVE' ? 'Convective SIGMET' : s.airSigmetType,
        hazard: s.hazard, severity: s.airSigmetType === 'AIRMET' ? 'caution' : 'warn',
        low: s.altitudeLow1, high: s.altitudeHi1 ?? s.altitudeHi2,
        from: s.validTimeFrom, to: s.validTimeTo, raw: s.rawAirSigmet,
      });
    }
    const gGroups = new Map();
    for (const g of gairs.ok ? gairs.v : []) {
      if (g.geometryType !== 'AREA' || !GAIRMET_NAMES[g.hazard]) continue;
      const vt = Date.parse(g.validTime) / 1000;
      if (vt < t0 - 5400 || vt > t1 + 5400) continue;
      if (!G.polygonTouchesRoute(g.coords, dense, buffer)) continue;
      const key = `${g.hazard}|${g.severity || ''}`;
      const grp = gGroups.get(key) || { surface: ['IFR', 'MT_OBSC', 'LLWS', 'SFC_WND'].includes(g.hazard), kind: 'G-AIRMET', hazard: GAIRMET_NAMES[g.hazard], severity: 'caution', sev: g.severity, times: [], low: null, high: null, dueTo: g.due_to };
      grp.times.push(vt);
      const num = (v) => (v == null || v === '' ? NaN : Number(v) * 100);
      const lo = g.base === 'SFC' ? 0 : g.base === 'FZL' ? num(g.fzlbase) : num(g.base);
      const hi = num(g.top);
      if (Number.isFinite(lo)) grp.low = grp.low == null ? lo : Math.min(grp.low, lo);
      if (Number.isFinite(hi)) grp.high = grp.high == null ? hi : Math.max(grp.high, hi);
      gGroups.set(key, grp);
    }
    for (const g of gGroups.values()) {
      g.from = Math.min(...g.times); g.to = Math.max(...g.times);
      hazards.push(g);
    }
    for (const c of cwas.ok ? cwas.v : []) {
      const from_ = c.validTimeFrom, to_ = c.validTimeTo;
      if (from_ && to_ && !overlaps(from_, to_)) continue;
      if (c.coords && !G.polygonTouchesRoute(c.coords, dense, buffer)) continue;
      hazards.push({ kind: 'CWA', hazard: c.hazard || 'Center Weather Advisory', severity: 'warn', low: c.base, high: c.top, from: from_, to: to_, raw: c.cwaText || c.rawText || '' });
    }
    for (const h of hazards) h.atCruise = h.surface || h.low == null || h.high == null || (cruise >= h.low - 1000 && cruise <= h.high + 1000);

    const pireps_ = [];
    const seen = new Set();
    for (const p of (pireps.ok ? pireps.v.flat() : [])) { if (!seen.has(p.rawOb)) { seen.add(p.rawOb); pireps_.push(p); } }

    pkg = {
      fetchedAt: Date.now(), from, to, alt, etd, eta, eteMin, cruise, distance, course, ids,
      apts: Object.fromEntries(apts.map((a) => [a.icaoId, a])),
      metars: metars.ok ? metars.v : [], tafs: tafs.ok ? tafs.v : [],
      winds: winds.ok ? winds.v : [], afds: afds.ok ? afds.v.filter((a) => a?.text) : [],
      hazards, pireps: pireps_.slice(0, 25), notams: notams.ok ? notams.v : { configured: false, items: [], error: notams.e },
      errors: [metars, tafs, winds, sigs, gairs].filter((x) => !x.ok).map((x) => x.e),
    };
    chat = [];
    save();
    render();
  } catch (e) {
    out.innerHTML = `<p class="err">${esc(e.message || e)}</p>`;
  }
}

function save() { store.lastBrief = { ...pkg, chat }; }

// ---------- analysis ----------
function groundFt(fn = Math.min) {
  return fn(...[pkg.from, pkg.to].filter(Boolean).map((id) => (pkg.apts[id]?.elev ?? 0) * 3.28084));
}
const aboveGround = (levels) => levels.filter((l) => l.altFt >= groundFt() - 500);
const fzlText = (f) => (f === 0 ? 'surface' : `${f.toLocaleString()} ft`);
function airportOutlook(id, t) {
  const taf = pkg.tafs.find((x) => x.icaoId === id);
  const metar = pkg.metars.find((x) => x.icaoId === id);
  const at = taf ? D.tafAt(taf, t) : null;
  const nowish = Math.abs(t - Date.now() / 1000) < 5400;
  let src = null, base = null;
  if (at) { src = 'TAF'; base = at.base; } else if (metar && nowish) { src = 'METAR'; base = metar; }
  const c = base ? D.flightCategory(D.ceiling(base.clouds, base.vertVis), D.parseVis(base.visib)) : null;
  const temps = (at?.temps || []).map((f) => ({ f, cat: D.tafCategory(f) }));
  return { id, taf, metar, src, base, cat: c, temps };
}

const rank = { VFR: 0, MVFR: 1, IFR: 2, LIFR: 3 };
const levelFor = (c) => (c == null ? 'caution' : rank[c] >= 2 ? 'warn' : rank[c] === 1 ? 'caution' : 'ok');

function rundown() {
  const items = [];
  const add = (level, html) => items.push({ level, html });
  const stops = [[pkg.from, pkg.etd, pkg.to ? 'departure' : 'your time']];
  if (pkg.to) stops.push([pkg.to, pkg.eta, 'arrival']);
  if (pkg.alt) stops.push([pkg.alt, pkg.eta, 'arrival (alternate)']);

  for (const [id, t, when] of stops) {
    const o = airportOutlook(id, t);
    if (!o.base) {
      add('caution', `<b>${id}</b>: no TAF covers ${when} (${zAndLocal(t)})${o.metar ? `; latest METAR is ${esc(o.metar.fltCat)}` : ''}. Check nearby TAFs and the forecast discussion.`);
      continue;
    }
    const worstTemp = o.temps.reduce((w, x) => (rank[x.cat] > rank[w] ? x.cat : w), o.cat);
    let level = levelFor(worstTemp);
    let html = `<b>${id}</b> at ${when} ${zAndLocal(t)}: ${cat(o.cat)} ${esc(D.conditionsText(o.base))} <span class="muted small">(${o.src})</span>`;
    for (const x of o.temps) html += `<div class="small">${esc(D.tafPeriodTitle(x.f))}: ${cat(x.cat)} ${esc(D.conditionsText({ ...o.base, ...stripNull(x.f) }))}</div>`;
    const apt = pkg.apts[id];
    if (apt?.runways?.length && o.base.wspd != null && o.base.wdir !== 'VRB') {
      const best = D.runwayWinds(apt.runways, o.base.wdir, o.base.wspd, o.base.wgst, apt.magdec)[0];
      if (best) {
        const xw = Math.abs(best.gustCross ?? best.cross);
        html += `<div class="small">Best runway ${esc(best.end)}: ${Math.round(Math.abs(best.cross))} kt crosswind${best.gustCross != null ? `, ${Math.round(Math.abs(best.gustCross))} in gusts` : ''}.</div>`;
        if (xw >= 15 && level === 'ok') level = 'caution';
      }
    }
    add(level, html);
  }

  // Winds aloft at cruise
  if (pkg.winds.length) {
    const atCruise = pkg.winds.map((w) => D.windAtAlt(w.levels, pkg.cruise)).filter(Boolean);
    const fzl = pkg.winds.map((w) => D.freezingLevel(aboveGround(w.levels)));
    const minF = fzl.filter((x) => x != null).reduce((a, b) => Math.min(a, b), Infinity);
    if (pkg.course != null && atCruise.length) {
      const hw = atCruise.reduce((s, w) => s + D.headwind(w.dir, w.kt, pkg.course), 0) / atCruise.length;
      const temp = Math.round(atCruise.reduce((s, w) => s + w.tempC, 0) / atCruise.length);
      add(Math.abs(hw) > 25 && hw > 0 ? 'caution' : 'ok',
        `Winds at ${pkg.cruise.toLocaleString()} ft average a <b>${Math.round(Math.abs(hw))} kt ${hw >= 0 ? 'headwind' : 'tailwind'}</b> on a ${Math.round(pkg.course)}° true course (${atCruise.map((w) => `${String(w.dir).padStart(3, '0')}/${w.kt}`).join(', ')}), about ${temp}°C.`);
    } else if (atCruise[0]) {
      add('ok', `Winds at ${pkg.cruise.toLocaleString()} ft: ${String(atCruise[0].dir).padStart(3, '0')}° at ${atCruise[0].kt} kt, ${atCruise[0].tempC}°C.`);
    }
    if (Number.isFinite(minF)) {
      const lvl = minF <= pkg.cruise + 1000 ? 'caution' : 'ok';
      add(lvl, `${minF === 0 ? 'Freezing level is <b>at the surface</b> on part of the route' : `Freezing level as low as <b>${fzlText(minF)}</b> along the route`}${lvl === 'caution' ? `, so your cruise altitude is at or above it: any cloud there means icing risk` : ''}.`);
    } else if (fzl.some((x) => x === null)) {
      add('ok', 'Freezing level is above about 34,000 ft or the model shows no 0°C crossing.');
    }
  }

  // Hazards
  const relevant = pkg.hazards.filter((h) => h.atCruise);
  const other = pkg.hazards.length - relevant.length;
  if (!pkg.hazards.length) add('ok', 'No SIGMETs, AIRMETs/G-AIRMETs or CWAs touch the route in your time window.');
  for (const h of relevant) {
    add(h.severity, `<b>${esc(h.kind)}: ${esc(titleCase(h.hazard))}</b>${h.sev ? ` (${esc(h.sev)})` : ''} ${altRange(h)}, ${timeRange(h)}.`);
  }
  if (other) add('ok', `${other} more advisor${other === 1 ? 'y' : 'ies'} on the route sit well away from ${pkg.cruise.toLocaleString()} ft (see Hazards).`);

  // PIREPs
  const real = (v) => v && !/^(NEG|NONE|SMTH)/.test(v);
  const bumps = pkg.pireps.filter((p) => real(p.tbInt1) || real(p.icgInt1));
  if (bumps.length) add('caution', `${bumps.length} recent PIREP${bumps.length === 1 ? '' : 's'} near ${pkg.to ? 'departure or arrival' : 'the airport'} report turbulence or icing.`);

  // NOTAMs
  if (!pkg.notams.configured) add('caution', `NOTAMs aren't connected yet. Check <a href="${NOTAM_SEARCH}" target="_blank" rel="noopener">FAA NOTAM Search</a> for ${pkg.ids.join(', ')}.`);
  else if (pkg.notams.error) add('caution', `NOTAMs failed to load (${esc(pkg.notams.error)}). Check <a href="${NOTAM_SEARCH}" target="_blank" rel="noopener">FAA NOTAM Search</a>.`);
  else add('ok', `${pkg.notams.items.length} NOTAMs for ${pkg.ids.join(', ')} (see NOTAMs below).`);

  if (pkg.errors.length) add('caution', `Some products didn't load: ${esc(pkg.errors.join('; '))}.`);
  return items;
}

const stripNull = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length)));
const titleCase = (s) => String(s || '').toLowerCase().replace(/(^|[\s_-])\w/g, (m) => m.toUpperCase()).replace(/_/g, ' ');
function altRange(h) {
  if (h.low == null && h.high == null) return '';
  const f = (x) => (x === 0 ? 'SFC' : x >= 18000 ? `FL${Math.round(x / 100)}` : `${x.toLocaleString()} ft`);
  return `from ${f(h.low ?? 0)} to ${h.high != null ? f(h.high) : '?'}`;
}

const timeRange = (h) => (h.from === h.to ? `forecast for ${fmtTime(h.from)}` : `${fmtTime(h.from)} – ${fmtTime(h.to)}`);

// ---------- rendering ----------
function render() {
  const out = document.getElementById('bout');
  const r = rundown();
  const title = pkg.to ? `${pkg.from} → ${pkg.to}${pkg.alt ? ` (alt ${pkg.alt})` : ''}` : pkg.from;
  out.innerHTML = `
    <section class="block">
      <div class="row"><h2>Rundown</h2><span class="muted small">${esc(title)}</span></div>
      <div class="muted small">Depart ${zAndLocal(pkg.etd)}${pkg.to ? ` · arrive ${zAndLocal(pkg.eta)} · ${Math.round(pkg.distance)} nm` : ''} · cruise ${pkg.cruise.toLocaleString()} ft</div>
      <ul class="rundown">${r.map((i) => `<li class="lv-${i.level}">${i.html}</li>`).join('')}</ul>
    </section>
    <section class="block" id="ai">
      <h2>Ask Lighthouse</h2>
      <div id="chatlog">${chat.map(bubble).join('')}</div>
      <div class="chips">
        ${['Give me a plain-language summary', 'Is this a VFR flight?', 'Where is the icing risk?', 'What could change?'].map((q) => `<button class="chip q">${q}</button>`).join('')}
      </div>
      <form id="askf" class="search"><input id="askq" placeholder="Ask about this briefing…" autocomplete="off"><button>Ask</button></form>
      <p class="muted small">Answers come from Claude using only this briefing. Not an official briefing.</p>
    </section>
    ${airportsBlock()}
    ${windsBlock()}
    ${hazardsBlock()}
    ${pirepBlock()}
    ${afdBlock()}
    ${notamBlock()}
    <p class="muted small center">Fetched ${new Date(pkg.fetchedAt).toLocaleString()}. Sources: aviationweather.gov, NWS, GFS via Open-Meteo${pkg.notams.configured ? ', FAA' : ''}. Not an official briefing.</p>`;
  out.querySelectorAll('.q').forEach((b) => { b.onclick = () => ask(b.textContent); });
  document.getElementById('askf').onsubmit = (e) => {
    e.preventDefault();
    const q = document.getElementById('askq').value.trim();
    if (q) { document.getElementById('askq').value = ''; ask(q); }
  };
}

const bubble = (m) => `<div class="msg ${m.role}">${m.role === 'assistant' ? md(m.content) : esc(m.content)}</div>`;
function md(s) { // tiny, safe markdown: bold, bullets, paragraphs
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/^[-•] (.*)$/gm, '<li>$1</li>').replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>${m}</ul>`)
    .replace(/\n{2,}/g, '<br><br>').replace(/\n/g, '<br>');
}

function airportsBlock() {
  const rows = [[pkg.from, pkg.etd, 'Departure'], ...(pkg.to ? [[pkg.to, pkg.eta, 'Arrival']] : []), ...(pkg.alt ? [[pkg.alt, pkg.eta, 'Alternate']] : [])];
  return `<section class="block"><h2>Airports</h2>${rows.map(([id, t, label]) => {
    const o = airportOutlook(id, t);
    return `<div class="period">
      <div class="row"><a href="#/a/${id}"><b>${id}</b> <span class="muted small">${label} · ${esc(pkg.apts[id]?.name || '')}</span></a>${o.metar ? cat(o.metar.fltCat) : ''}</div>
      ${o.metar ? `<pre class="raw">${esc(o.metar.rawOb)}</pre>` : '<p class="muted small">No current METAR.</p>'}
      ${o.taf ? `<details><summary class="muted small">TAF</summary><pre class="raw">${esc(o.taf.rawTAF.replace(/ (FM\d{6}|TEMPO|BECMG|PROB\d\d)/g, '\n  $1'))}</pre></details>` : '<p class="muted small">No TAF.</p>'}
    </div>`;
  }).join('')}</section>`;
}

function windsBlock() {
  if (!pkg.winds.length) return '<section class="block"><h2>Winds &amp; temps aloft</h2><p class="muted">Unavailable.</p></section>';
  const alts = [3000, 6000, 9000, 12000, 18000, 24000, 30000, 34000];
  if (!alts.includes(pkg.cruise)) alts.push(pkg.cruise);
  const gMax = groundFt(Math.max);
  for (let i = alts.length - 1; i >= 0; i--) if (alts[i] < gMax + 1000 && alts[i] !== pkg.cruise) alts.splice(i, 1);
  alts.sort((a, b) => a - b);
  const head = pkg.winds.map((w) => `<th>${esc(w.label)}<div class="muted small">${fmtTime(Date.parse(w.validTime) / 1000, { day: false })}</div></th>`).join('');
  const body = alts.map((a) => `<tr class="${a === pkg.cruise ? 'cruise' : ''}"><td>${a >= 18000 ? `FL${a / 100}` : a.toLocaleString()}</td>${pkg.winds.map((w) => {
    const x = D.windAtAlt(w.levels, a);
    return `<td>${x ? `${String(x.dir).padStart(3, '0')}/${x.kt}<span class="muted"> ${x.tempC > 0 ? '+' : ''}${x.tempC}°</span>` : '—'}</td>`;
  }).join('')}</tr>`).join('');
  const fz = pkg.winds.map((w) => { const f = D.freezingLevel(aboveGround(w.levels)); return `<td>${f == null ? '—' : fzlText(f)}</td>`; }).join('');
  return `<section class="block"><h2>Winds &amp; temps aloft</h2>
    <div class="scroll"><table class="wt"><thead><tr><th>ft MSL</th>${head}</tr></thead><tbody>${body}<tr class="fz"><td>0°C level</td>${fz}</tr></tbody></table></div>
    <p class="muted small">Direction true / knots, temperature °C. GFS/HRRR model forecast; the NWS FB text winds aloft were discontinued in Nov 2026.</p></section>`;
}

function hazardsBlock() {
  if (!pkg.hazards.length) return '<section class="block"><h2>Hazards</h2><p class="muted">No SIGMETs, AIRMETs, G-AIRMETs or CWAs on the route for your time.</p></section>';
  return `<section class="block"><h2>Hazards (${pkg.hazards.length})</h2>${pkg.hazards.map((h) => `
    <div class="period hz lv-${h.severity}${h.atCruise ? '' : ' dim'}">
      <div class="row"><b>${esc(h.kind)}: ${esc(titleCase(h.hazard))}${h.sev ? ` · ${esc(h.sev)}` : ''}</b></div>
      <div class="muted small">${altRange(h)} · ${timeRange(h)}${h.atCruise ? '' : ' · not near your altitude'}</div>
      ${h.raw ? `<details><summary class="muted small">Text</summary><pre class="raw">${esc(h.raw)}</pre></details>` : ''}
    </div>`).join('')}</section>`;
}

function pirepBlock() {
  if (!pkg.pireps.length) return '';
  return `<section class="block"><details><summary><h2 class="inline">PIREPs (${pkg.pireps.length})</h2></summary>
    ${pkg.pireps.map((p) => `<pre class="raw">${esc(p.rawOb)}</pre>`).join('')}</details></section>`;
}

function afdBlock() {
  if (!pkg.afds.length) return '';
  return `<section class="block"><h2>Forecast discussions</h2>${pkg.afds.map((a) => `
    <details><summary class="small"><b>${esc(a.office)}</b> <span class="muted">aviation section, for ${esc(a.for)}</span></summary><pre class="raw prose">${esc(a.text)}</pre></details>`).join('')}</section>`;
}

function notamBlock() {
  const n = pkg.notams;
  if (!n.configured) {
    return `<section class="block"><h2>NOTAMs</h2><p class="muted">Not connected yet. Add FAA_CLIENT_ID and FAA_CLIENT_SECRET in Vercel to load them here. Meanwhile use <a href="${NOTAM_SEARCH}" target="_blank" rel="noopener">FAA NOTAM Search</a>.</p></section>`;
  }
  return `<section class="block"><details><summary><h2 class="inline">NOTAMs (${n.items.length})</h2></summary>
    ${n.items.map((x) => `<div class="period"><div class="small"><b>${esc(x.location)}</b> ${esc(x.number || '')}</div><pre class="raw">${esc(x.text)}</pre></div>`).join('')}</details></section>`;
}

// ---------- AI ----------
function packageText() {
  const L = [];
  L.push(`Route: ${pkg.from}${pkg.to ? ` to ${pkg.to}` : ' (local)'}${pkg.alt ? `, alternate ${pkg.alt}` : ''}.`);
  L.push(`Departure ${new Date(pkg.etd * 1000).toISOString()}${pkg.to ? `, arrival ${new Date(pkg.eta * 1000).toISOString()}, ${Math.round(pkg.distance)} nm, true course ${Math.round(pkg.course)}°` : ''}. Cruise ${pkg.cruise} ft MSL.`);
  L.push(`Pilot's local time zone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}. Briefing fetched ${new Date(pkg.fetchedAt).toISOString()}.`);
  L.push('\n## METARs'); for (const m of pkg.metars) L.push(m.rawOb);
  L.push('\n## TAFs'); for (const t of pkg.tafs) L.push(t.rawTAF);
  L.push('\n## Winds/temps aloft (GFS model, dir true/kt/°C)');
  for (const w of pkg.winds) L.push(`${w.label} valid ${w.validTime}: ${w.levels.map((l) => `${l.altFt}ft ${l.dir}/${l.kt} ${l.tempC}C`).join('; ')}`);
  L.push('\n## SIGMETs / AIRMETs / G-AIRMETs / CWAs on route');
  if (!pkg.hazards.length) L.push('None.');
  for (const h of pkg.hazards) L.push(`${h.kind} ${h.hazard}${h.sev ? ` ${h.sev}` : ''} ${h.low ?? '?'}-${h.high ?? '?'} ft, ${new Date(h.from * 1000).toISOString()} to ${new Date(h.to * 1000).toISOString()}${h.raw ? `\n${h.raw}` : ''}`);
  L.push('\n## PIREPs'); for (const p of pkg.pireps) L.push(p.rawOb);
  L.push('\n## Area forecast discussions (aviation sections)'); for (const a of pkg.afds) L.push(`### ${a.office}\n${a.text}`);
  L.push('\n## NOTAMs');
  if (!pkg.notams.configured) L.push('Not available in this briefing.');
  for (const n of pkg.notams.items || []) L.push(`${n.location} ${n.number || ''}: ${n.text}`);
  return L.join('\n');
}

async function ask(q) {
  chat.push({ role: 'user', content: q });
  const log = document.getElementById('chatlog');
  log.insertAdjacentHTML('beforeend', bubble(chat[chat.length - 1]) + '<div class="msg assistant pending">Thinking…</div>');
  const el = log.lastElementChild;
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  let text = '';
  try {
    const r = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-lighthouse-passcode': store.passcode },
      body: JSON.stringify({ briefing: packageText(), messages: chat }),
    });
    if (!r.ok) throw new Error(await r.text());
    const reader = r.body.getReader();
    const dec = new TextDecoder();
    el.classList.remove('pending');
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      text += dec.decode(value, { stream: true });
      el.innerHTML = md(text);
    }
    chat.push({ role: 'assistant', content: text });
  } catch (e) {
    el.classList.remove('pending');
    el.innerHTML = `<span class="err">${esc(e.message || e)}</span>`;
    chat.pop();
  }
  save();
}
