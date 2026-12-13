import * as D from './decode.js';

const $view = document.getElementById('view');
const store = {
  get favs() { return JSON.parse(localStorage.getItem('lh.favs') || '[]'); },
  set favs(v) { localStorage.setItem('lh.favs', JSON.stringify(v)); },
  get recent() { return JSON.parse(localStorage.getItem('lh.recent') || '[]'); },
  set recent(v) { localStorage.setItem('lh.recent', JSON.stringify(v.slice(0, 8))); },
  get zulu() { return localStorage.getItem('lh.zulu') === '1'; },
  set zulu(v) { localStorage.setItem('lh.zulu', v ? '1' : '0'); },
};

// ---------- utils ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const round = (n, p = 0) => (n == null ? '—' : Number(n).toFixed(p));

async function awc(ep, params) {
  const q = new URLSearchParams({ ep, format: 'json', ...params });
  const r = await fetch(`/api/awc?${q}`);
  if (!r.ok) throw new Error(`${ep} ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : [];
}

function fmtTime(epochSecOrIso, opts = {}) {
  const d = typeof epochSecOrIso === 'number' ? new Date(epochSecOrIso * 1000) : new Date(epochSecOrIso);
  if (store.zulu) {
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    return opts.day === false ? `${hh}${mm}Z` : `${dd}/${hh}${mm}Z`;
  }
  return d.toLocaleString([], {
    weekday: opts.day === false ? undefined : 'short', hour: 'numeric', minute: '2-digit',
  });
}

function ago(epochSec) {
  const m = Math.round((Date.now() / 1000 - epochSec) / 60);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min ago`;
}

function normalizeId(s) {
  const id = s.trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(id)) return `K${id}`; // US 3-letter → ICAO
  return id;
}

const cat = (c) => `<span class="cat cat-${esc(c || 'UNK')}">${esc(c || '—')}</span>`;

// ---------- router ----------
function route() {
  const h = location.hash || '#/';
  document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on',
    (a.dataset.tab === 'brief') === h.startsWith('#/brief')));
  const m = /^#\/a\/([A-Za-z0-9]{3,4})/.exec(h);
  if (m) return airportView(normalizeId(m[1]));
  if (h.startsWith('#/brief')) return briefView();
  return homeView();
}
window.addEventListener('hashchange', route);

const zbtn = document.getElementById('zulu');
const paintZ = () => { zbtn.textContent = store.zulu ? 'Zulu' : 'Local'; };
zbtn.onclick = () => { store.zulu = !store.zulu; paintZ(); route(); };
paintZ();

// ---------- home ----------
async function homeView() {
  const favs = store.favs;
  const recent = store.recent.filter((r) => !favs.includes(r));
  $view.innerHTML = `
    <form id="search" class="search">
      <input id="q" placeholder="Airport ID (KJFK, BOS, EGLL…)" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="4">
      <button>Go</button>
    </form>
    <h2>Favorites</h2>
    <div id="favs" class="cards">${favs.length ? '<p class="muted">Loading…</p>' : '<p class="muted">Tap ☆ on an airport page to pin it here.</p>'}</div>
    ${recent.length ? `<h2>Recent</h2><div class="pills">${recent.map((r) => `<a class="pill" href="#/a/${esc(r)}">${esc(r)}</a>`).join('')}</div>` : ''}
  `;
  document.getElementById('search').onsubmit = (e) => {
    e.preventDefault();
    const v = document.getElementById('q').value;
    if (v.trim()) location.hash = `#/a/${normalizeId(v)}`;
  };
  if (!favs.length) return;
  try {
    const metars = await awc('metar', { ids: favs.join(',') });
    const by = Object.fromEntries(metars.map((m) => [m.icaoId, m]));
    document.getElementById('favs').innerHTML = favs.map((id) => {
      const m = by[id];
      if (!m) return `<a class="card" href="#/a/${id}"><div class="row"><b>${id}</b>${cat()}</div><p class="muted">No current METAR</p></a>`;
      return `<a class="card" href="#/a/${id}">
        <div class="row"><b>${id}</b>${cat(m.fltCat)}</div>
        <div class="muted small">${esc(m.name)}</div>
        <div class="summary">${esc(D.windText(m.wdir, m.wspd, m.wgst))} · ${esc(round(m.temp))}°C · ${esc(round(D.hpaToInHg(m.altim), 2))}"</div>
        <div class="muted small">${ago(m.obsTime)}</div>
      </a>`;
    }).join('');
  } catch (e) {
    document.getElementById('favs').innerHTML = `<p class="err">Couldn't load weather: ${esc(e.message)}</p>`;
  }
}

// ---------- airport ----------
async function airportView(id) {
  store.recent = [id, ...store.recent.filter((r) => r !== id)];
  $view.innerHTML = `<p class="muted">Loading ${esc(id)}…</p>`;
  let metars, tafs, apt;
  try {
    [metars, tafs, apt] = await Promise.all([
      awc('metar', { ids: id, hours: 6 }),
      awc('taf', { ids: id }),
      awc('airport', { ids: id }).catch(() => []),
    ]);
  } catch (e) {
    $view.innerHTML = `<p class="err">Couldn't reach the Aviation Weather Center (${esc(e.message)}).</p>`;
    return;
  }
  const m = metars[0];
  const t = tafs[0];
  const a = apt[0];
  if (!m && !t && !a) {
    $view.innerHTML = `<p class="err">No weather found for ${esc(id)}. Check the identifier.</p><p><a href="#/">Back</a></p>`;
    return;
  }
  const isFav = store.favs.includes(id);
  const name = m?.name || a?.name || t?.name || id;

  $view.innerHTML = `
    <section class="hero">
      <div class="row">
        <h1>${esc(id)}</h1>
        <button id="star" class="star ${isFav ? 'on' : ''}" aria-label="Favorite">${isFav ? '★' : '☆'}</button>
      </div>
      <div class="muted">${esc(name)}</div>
      ${m ? `<div class="row gap">${cat(m.fltCat)}<span class="muted small">Observed ${fmtTime(m.obsTime)} · ${ago(m.obsTime)}</span></div>` : ''}
    </section>
    ${m ? metarBlock(m, a) : '<section class="block"><p class="muted">This station has no current METAR.</p></section>'}
    ${m && a?.runways?.length ? runwayBlock(m, a) : ''}
    ${t ? tafBlock(t) : '<section class="block"><h2>TAF</h2><p class="muted">No TAF is issued for this airport.</p></section>'}
    ${metars.length > 1 ? historyBlock(metars.slice(1)) : ''}
    ${a ? airportBlock(a) : ''}
    <p class="muted small center">Source: aviationweather.gov · Not for use as an official briefing.</p>
  `;
  document.getElementById('star').onclick = () => {
    const f = store.favs;
    store.favs = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
    route();
  };
}

function rowsHTML(rows) {
  return `<dl class="grid">${rows.filter(Boolean).map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
}

function metarBlock(m, a) {
  const alt = m.altim != null ? D.hpaToInHg(m.altim) : null;
  const ceil = D.ceiling(m.clouds, m.vertVis);
  const { da, pa } = D.altitudes(m.elev ?? a?.elev ?? null, m.temp, alt);
  const rh = D.relHumidity(m.temp, m.dewp);
  const wx = D.decodeWx(m.wxString);
  const spread = m.temp != null && m.dewp != null ? m.temp - m.dewp : null;
  return `<section class="block">
    <h2>METAR</h2>
    <pre class="raw">${esc(m.rawOb)}</pre>
    ${rowsHTML([
      ['Wind', esc(D.windText(m.wdir, m.wspd, m.wgst))],
      ['Visibility', esc(D.visText(m.visib))],
      wx.length && ['Weather', esc(wx.join(', '))],
      ['Clouds', m.clouds?.length ? m.clouds.map((c) => esc(D.cloudText(c))).join('<br>') : 'Clear'],
      ['Ceiling', ceil == null ? 'None' : `${ceil.toLocaleString()} ft`],
      ['Temperature', m.temp != null ? `${round(m.temp)}°C (${round(D.cToF(m.temp))}°F)` : '—'],
      ['Dewpoint', m.dewp != null ? `${round(m.dewp)}°C (${round(D.cToF(m.dewp))}°F)${spread != null && spread <= 3 ? ' <span class="warn">spread ' + round(spread) + '°, watch for fog</span>' : ''}` : '—'],
      rh != null && ['Humidity', `${round(rh)}%`],
      ['Altimeter', alt != null ? `${round(alt, 2)} inHg (${round(m.altim)} hPa)` : '—'],
      pa != null && ['Pressure alt', `${Math.round(pa).toLocaleString()} ft`],
      da != null && ['Density alt', `${Math.round(da).toLocaleString()} ft`],
    ])}
  </section>`;
}

function runwayBlock(m, a) {
  const comps = D.runwayWinds(a.runways, m.wdir, m.wspd, m.wgst, a.magdec);
  if (!comps.length) {
    return `<section class="block"><h2>Runways</h2><p class="muted">${m.wdir === 'VRB' ? 'Wind is variable, so components are not computed.' : 'No wind component data.'}</p></section>`;
  }
  const fmt = (h, c) => {
    const head = h >= 0 ? `${round(h)} head` : `<span class="warn">${round(-h)} tail</span>`;
    const side = Math.abs(c) < 0.5 ? '0 cross' : `${round(Math.abs(c))} cross ${c > 0 ? 'from right' : 'from left'}`;
    return `${head} · ${side}`;
  };
  const rows = (list, markBest) => `<table class="rwy"><tbody>${list.map((r, i) => `
      <tr class="${markBest && i === 0 ? 'best' : ''}">
        <td><b>${esc(r.end)}</b><div class="muted small">${esc(r.length || '')}</div></td>
        <td>${fmt(r.head, r.cross)}${r.gustHead != null ? `<div class="muted small">gusts: ${fmt(r.gustHead, r.gustCross)}</div>` : ''}</td>
      </tr>`).join('')}</tbody></table>`;
  return `<section class="block">
    <h2>Runway winds</h2>
    ${rows(comps.filter((r) => r.head >= -0.5), true)}
    ${comps.some((r) => r.head < -0.5) ? `<details><summary class="muted small">Tailwind runways (${comps.filter((r) => r.head < -0.5).length})</summary>${rows(comps.filter((r) => r.head < -0.5), false)}</details>` : ''}
    <p class="muted small">Knots. Best-aligned runway first.</p>
  </section>`;
}

function tafBlock(t) {
  const periods = t.fcsts.map((f) => {
    const c = D.tafCategory(f);
    const wx = D.decodeWx(f.wxString);
    const ceil = D.ceiling(f.clouds, f.vertVis);
    const when = f.fcstChange === 'BECMG' && f.timeBec
      ? `${fmtTime(f.timeFrom)} – ${fmtTime(f.timeBec)}, then until ${fmtTime(f.timeTo)}`
      : `${fmtTime(f.timeFrom)} – ${fmtTime(f.timeTo)}`;
    const temporary = ['TEMPO', 'PROB'].includes(f.fcstChange) || f.probability;
    return `<div class="period ${temporary ? 'temp' : ''}">
      <div class="row"><b>${esc(D.tafPeriodTitle(f))}</b>${cat(c)}</div>
      <div class="muted small">${when}</div>
      ${rowsHTML([
        f.wspd != null && ['Wind', esc(D.windText(f.wdir, f.wspd, f.wgst))],
        f.wshearHgt != null && ['Wind shear', `<span class="warn">${f.wshearHgt * 100} ft, ${f.wshearDir}° at ${f.wshearSpd} kt</span>`],
        f.visib != null && ['Visibility', esc(D.visText(f.visib))],
        wx.length && ['Weather', esc(wx.join(', '))],
        f.clouds?.length && ['Clouds', f.clouds.map((x) => esc(D.cloudText(x))).join('<br>')],
        f.clouds?.length && ['Ceiling', ceil == null ? 'None' : `${ceil.toLocaleString()} ft`],
        f.notDecoded && ['Other', esc(f.notDecoded)],
      ])}
    </div>`;
  }).join('');
  return `<section class="block">
    <h2>TAF</h2>
    <div class="muted small">Issued ${fmtTime(t.issueTime)} · valid ${fmtTime(t.validTimeFrom)} – ${fmtTime(t.validTimeTo)}${t.remarks?.includes('AMD') ? ' · <b>Amended</b>' : ''}</div>
    <pre class="raw">${esc(t.rawTAF.replace(/ (FM\d{6}|TEMPO|BECMG|PROB\d\d)/g, '\n  $1'))}</pre>
    ${periods}
  </section>`;
}

function historyBlock(list) {
  return `<section class="block">
    <details><summary><h2 class="inline">Previous METARs (${list.length})</h2></summary>
    ${list.map((m) => `<div class="hist">${cat(m.fltCat)} <span class="muted small">${fmtTime(m.obsTime)}</span><pre class="raw">${esc(m.rawOb)}</pre></div>`).join('')}
    </details>
  </section>`;
}

function airportBlock(a) {
  const freqs = (a.freqs || '').split(';').filter(Boolean).map((f) => f.split(',')).map(([n, v]) => `${esc(n)} ${esc(v)}`);
  return `<section class="block">
    <details><summary><h2 class="inline">Airport info</h2></summary>
    ${rowsHTML([
      ['Elevation', a.elev != null ? `${Math.round(a.elev * 3.28084).toLocaleString()} ft` : '—'], // AWC gives meters
      a.magdec && ['Magnetic var', esc(a.magdec)],
      a.runways?.length && ['Runways', a.runways.map((r) => `${esc(r.id)} · ${esc(r.dimension)} ft`).join('<br>')],
      freqs.length && ['Frequencies', freqs.join('<br>')],
    ])}
    </details>
  </section>`;
}

// ---------- briefing (part 2, coming next) ----------
function briefView() {
  $view.innerHTML = `<section class="block"><h2>Briefing</h2>
    <p class="muted">Route and time briefings with winds aloft, forecast discussions, SIGMETs/AIRMETs, NOTAMs and an AI copilot are coming next.</p></section>`;
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');
route();
