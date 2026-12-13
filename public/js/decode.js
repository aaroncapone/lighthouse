// Pure helpers that turn AWC JSON into plain-language pieces.
// No DOM here so it can be unit-tested in Node.

export const COVER = {
  SKC: 'Sky clear', CLR: 'Clear below 12,000 ft', CAVOK: 'Ceiling and visibility OK',
  NSC: 'No significant cloud', NCD: 'No cloud detected',
  FEW: 'Few', SCT: 'Scattered', BKN: 'Broken', OVC: 'Overcast', OVX: 'Sky obscured',
};

const INTENSITY = { '-': 'light', '+': 'heavy', VC: 'in the vicinity' };
const DESCRIPTOR = {
  MI: 'shallow', PR: 'partial', BC: 'patches of', DR: 'low drifting', BL: 'blowing',
  SH: 'showers', TS: 'thunderstorm', FZ: 'freezing',
};
const PHENOM = {
  DZ: 'drizzle', RA: 'rain', SN: 'snow', SG: 'snow grains', IC: 'ice crystals', PL: 'ice pellets',
  GR: 'hail', GS: 'small hail', UP: 'unknown precipitation', BR: 'mist', FG: 'fog', FU: 'smoke',
  VA: 'volcanic ash', DU: 'widespread dust', SA: 'sand', HZ: 'haze', PY: 'spray', PO: 'dust whirls',
  SQ: 'squalls', FC: 'funnel cloud', SS: 'sandstorm', DS: 'duststorm', NSW: 'no significant weather',
};

/** Decode one weather group like "-SHRA", "+TSRAGR", "VCFG", "FZFG". */
export function decodeWxGroup(g) {
  let s = g.trim();
  if (!s) return '';
  if (s === 'NSW') return PHENOM.NSW;
  if (s === '+FC') return 'tornado or waterspout';
  let intensity = '';
  if (s.startsWith('VC')) { intensity = INTENSITY.VC; s = s.slice(2); }
  else if (s[0] === '-' || s[0] === '+') { intensity = INTENSITY[s[0]]; s = s.slice(1); }
  const descs = [];
  const phen = [];
  while (s.length >= 2) {
    const c = s.slice(0, 2);
    if (DESCRIPTOR[c] && phen.length === 0) descs.push(c);
    else if (PHENOM[c]) phen.push(PHENOM[c]);
    else return g; // unknown, show raw
    s = s.slice(2);
  }
  let words = phen.join(' and ');
  for (const d of descs) {
    if (d === 'SH') words = words ? `${words} showers` : 'showers';
    else if (d === 'TS') words = words ? `thunderstorm with ${words}` : 'thunderstorm';
    else words = `${DESCRIPTOR[d]} ${words}`.trim();
  }
  if (intensity === INTENSITY.VC) return `${words} ${intensity}`.trim();
  return `${intensity} ${words}`.trim();
}

export function decodeWx(wxString) {
  if (!wxString) return [];
  return wxString.split(/\s+/).filter(Boolean).map(decodeWxGroup);
}

/** AWC visibility arrives as number or strings like "10+", "6+", "1/2", "1 1/2". Returns statute miles. */
export function parseVis(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  let s = String(v).replace('+', '').replace('SM', '').trim();
  if (s.startsWith('P')) s = s.slice(1);
  if (s.startsWith('M')) s = s.slice(1);
  const parts = s.split(' ');
  let total = 0;
  for (const p of parts) {
    if (p.includes('/')) { const [a, b] = p.split('/').map(Number); total += a / b; }
    else total += Number(p);
  }
  return Number.isFinite(total) ? total : null;
}

export function visText(v) {
  if (v === null || v === undefined) return '—';
  const plus = String(v).includes('+');
  const n = parseVis(v);
  if (n === null) return String(v);
  const nice = Number.isInteger(n) ? String(n) : formatFraction(n);
  return `${plus ? 'more than ' : ''}${nice} statute mile${n === 1 && !plus ? '' : 's'}`;
}

function formatFraction(n) {
  const whole = Math.floor(n);
  const frac = n - whole;
  const map = [[1 / 16, '1/16'], [1 / 8, '1/8'], [3 / 16, '3/16'], [1 / 4, '1/4'], [5 / 16, '5/16'], [3 / 8, '3/8'], [1 / 2, '1/2'], [5 / 8, '5/8'], [3 / 4, '3/4'], [7 / 8, '7/8']];
  let best = map[0];
  for (const m of map) if (Math.abs(m[0] - frac) < Math.abs(best[0] - frac)) best = m;
  if (frac < 0.03) return String(whole);
  return whole ? `${whole} ${best[1]}` : best[1];
}

/** Ceiling in ft AGL: lowest BKN/OVC/OVX layer, or vertical visibility. null if none. */
export function ceiling(clouds = [], vertVis = null) {
  let c = null;
  for (const l of clouds || []) {
    if (['BKN', 'OVC', 'OVX'].includes(l.cover) && l.base != null) c = c === null ? l.base : Math.min(c, l.base);
  }
  if (vertVis != null) {
    const vv = vertVis < 100 ? vertVis * 100 : vertVis; // AWC sometimes gives hundreds of ft
    c = c === null ? vv : Math.min(c, vv);
  }
  return c;
}

/** FAA flight category from ceiling (ft) and visibility (sm). */
export function flightCategory(ceil, vis) {
  const v = vis === null || vis === undefined ? Infinity : vis;
  const c = ceil === null || ceil === undefined ? Infinity : ceil;
  if (c < 500 || v < 1) return 'LIFR';
  if (c < 1000 || v < 3) return 'IFR';
  if (c <= 3000 || v <= 5) return 'MVFR';
  return 'VFR';
}

export function cloudText(layer) {
  const cover = COVER[layer.cover] || layer.cover;
  if (layer.base == null) return cover;
  const type = layer.type === 'CB' ? ' cumulonimbus' : layer.type === 'TCU' ? ' towering cumulus' : '';
  return `${cover}${type} at ${layer.base.toLocaleString('en-US')} ft`;
}

export function windText(wdir, wspd, wgst) {
  if (wspd === 0 && (wdir === 0 || wdir == null)) return 'Calm';
  const dir = wdir === 'VRB' ? 'Variable' : `${String(wdir).padStart(3, '0')}°`;
  return `${dir} at ${wspd} kt${wgst ? `, gusting ${wgst} kt` : ''}`;
}

export const hpaToInHg = (hpa) => hpa * 0.0295299830714;
export const cToF = (c) => c * 9 / 5 + 32;

/** Relative humidity % from temp/dewpoint (°C), Magnus formula. */
export function relHumidity(t, td) {
  if (t == null || td == null) return null;
  const a = 17.625, b = 243.04;
  return 100 * Math.exp((a * td) / (b + td)) / Math.exp((a * t) / (b + t));
}

/** Pressure and density altitude (ft) from field elevation (m), temp (°C), altimeter (inHg). */
export function altitudes(elevM, tempC, altInHg) {
  if (elevM == null || altInHg == null) return { pa: null, da: null };
  const elevFt = elevM * 3.28084;
  const pa = elevFt + (29.92 - altInHg) * 1000;
  if (tempC == null) return { pa, da: null };
  const isa = 15 - 1.98 * (pa / 1000);
  const da = pa + 118.8 * (tempC - isa);
  return { pa, da };
}

function parseMagVar(magdec) {
  if (!magdec) return 0;
  const m = /^(\d+)([EW])$/.exec(String(magdec).trim());
  if (!m) return 0;
  return m[2] === 'E' ? Number(m[1]) : -Number(m[1]);
}

/**
 * Wind components for every runway end.
 * AWC runway "alignment" is the true heading of the first-named end.
 * METAR wind direction is true, so both are compared in true degrees.
 */
export function runwayWinds(runways = [], wdir, wspd, wgst, magdec) {
  if (!runways?.length || wspd == null || wdir === 'VRB' || wdir == null) return [];
  const mv = parseMagVar(magdec);
  const out = [];
  for (const r of runways) {
    const ends = String(r.id).split('/');
    let hdg1 = Number(r.alignment);
    const num1 = parseInt(ends[0], 10);
    if (!Number.isFinite(hdg1) || r.alignment === null || r.alignment === '-') {
      if (!Number.isFinite(num1)) continue;
      hdg1 = (num1 * 10 + mv + 360) % 360;
    }
    ends.forEach((end, i) => {
      if (!/^\d/.test(end)) return; // helipads etc.
      const hdg = (hdg1 + i * 180) % 360;
      const comp = (spd) => {
        const rad = ((wdir - hdg) * Math.PI) / 180;
        return { head: spd * Math.cos(rad), cross: spd * Math.sin(rad) };
      };
      const c = comp(wspd);
      const g = wgst ? comp(wgst) : null;
      out.push({
        end, hdg, length: r.dimension, surface: r.surface,
        head: c.head, cross: c.cross,
        gustHead: g?.head ?? null, gustCross: g?.cross ?? null,
      });
    });
  }
  // Best runway first: most headwind.
  return out.sort((a, b) => b.head - a.head);
}

export const TAF_CHANGE = {
  FM: 'From', TEMPO: 'Temporarily', BECMG: 'Becoming', PROB: 'Chance',
};

export function tafPeriodTitle(f) {
  if (!f.fcstChange) return 'Initial forecast';
  if (f.fcstChange === 'PROB' || f.probability) {
    return `${f.probability ?? ''}% chance${f.fcstChange === 'TEMPO' ? ', temporarily' : ''}`;
  }
  return TAF_CHANGE[f.fcstChange] || f.fcstChange;
}

/** Category for a TAF period. */
export function tafCategory(f) {
  return flightCategory(ceiling(f.clouds, f.vertVis), parseVis(f.visib));
}

/**
 * What a TAF says for a given moment (epoch seconds).
 * Returns { base, temps } where base is the prevailing conditions (initial/FM, with
 * any BECMG changes that have started merged in) and temps are TEMPO/PROB groups in force.
 */
export function tafAt(taf, t) {
  if (!taf?.fcsts?.length || t < taf.validTimeFrom || t > taf.validTimeTo) return null;
  let base = null;
  const temps = [];
  for (const f of taf.fcsts) {
    const ch = f.fcstChange;
    const temporary = ch === 'TEMPO' || ch === 'PROB' || f.probability;
    if (temporary) {
      if (f.timeFrom <= t && t < f.timeTo) temps.push(f);
    } else if (!ch || ch === 'FM') {
      if (f.timeFrom <= t) base = { ...f };
    } else if (ch === 'BECMG' && base && f.timeFrom <= t) {
      for (const [k, v] of Object.entries(f)) {
        if (v !== null && v !== undefined && !(Array.isArray(v) && !v.length) && !['timeFrom', 'timeTo', 'timeBec', 'fcstChange'].includes(k)) base[k] = v;
      }
    }
  }
  return base ? { base, temps } : null;
}

/** One-line plain summary of a forecast/observation group. */
export function conditionsText(f) {
  const parts = [];
  if (f.wspd != null) parts.push(windText(f.wdir, f.wspd, f.wgst).replace(/^(\d{3}°)/, 'wind $1'));
  if (f.visib != null) parts.push(`visibility ${visText(f.visib).replace('statute miles', 'SM').replace('statute mile', 'SM')}`);
  const wx = decodeWx(f.wxString);
  if (wx.length) parts.push(wx.join(', '));
  const c = ceiling(f.clouds, f.vertVis);
  parts.push(c == null ? 'no ceiling' : `ceiling ${c.toLocaleString('en-US')} ft`);
  return parts.join(', ');
}

/** Linear interpolation of a winds-aloft profile ({altFt,dir,kt,tempC}[]) at an altitude. */
export function windAtAlt(levels, altFt) {
  if (!levels?.length) return null;
  const L = [...levels].sort((a, b) => a.altFt - b.altFt);
  if (altFt <= L[0].altFt) return { ...L[0], altFt };
  if (altFt >= L[L.length - 1].altFt) return { ...L[L.length - 1], altFt };
  for (let i = 0; i < L.length - 1; i++) {
    const a = L[i], b = L[i + 1];
    if (altFt >= a.altFt && altFt <= b.altFt) {
      const f = (altFt - a.altFt) / (b.altFt - a.altFt);
      // interpolate as vectors so 350°→010° works
      const toV = (l) => [l.kt * Math.sin((l.dir * Math.PI) / 180), l.kt * Math.cos((l.dir * Math.PI) / 180)];
      const [ax, ay] = toV(a), [bx, by] = toV(b);
      const x = ax + f * (bx - ax), y = ay + f * (by - ay);
      return {
        altFt, kt: Math.round(Math.hypot(x, y)),
        dir: Math.round(((Math.atan2(x, y) * 180) / Math.PI + 360) % 360),
        tempC: Math.round(a.tempC + f * (b.tempC - a.tempC)),
      };
    }
  }
  return null;
}

/** Lowest altitude (ft MSL) where the profile crosses 0°C, or null if all below/above. */
export function freezingLevel(levels, sfc = null) {
  const L = [...(levels || [])].sort((a, b) => a.altFt - b.altFt);
  if (sfc) L.unshift(sfc);
  if (!L.length) return null;
  if (L[0].tempC <= 0) return 0; // at or below the lowest level: treat as surface
  for (let i = 0; i < L.length - 1; i++) {
    if (L[i].tempC > 0 && L[i + 1].tempC <= 0) {
      const f = L[i].tempC / (L[i].tempC - L[i + 1].tempC);
      return Math.round((L[i].altFt + f * (L[i + 1].altFt - L[i].altFt)) / 100) * 100;
    }
  }
  return null;
}

/** Headwind (+) / tailwind (−) component for a true course. */
export function headwind(windDir, windKt, courseTrue) {
  return windKt * Math.cos(((windDir - courseTrue) * Math.PI) / 180);
}
