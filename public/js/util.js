// Shared helpers for the Lighthouse UI.
export const store = {
  get favs() { return JSON.parse(localStorage.getItem('lh.favs') || '[]'); },
  set favs(v) { localStorage.setItem('lh.favs', JSON.stringify(v)); },
  get recent() { return JSON.parse(localStorage.getItem('lh.recent') || '[]'); },
  set recent(v) { localStorage.setItem('lh.recent', JSON.stringify(v.slice(0, 8))); },
  get zulu() { return localStorage.getItem('lh.zulu') === '1'; },
  set zulu(v) { localStorage.setItem('lh.zulu', v ? '1' : '0'); },
  get passcode() { return localStorage.getItem('lh.passcode') || ''; },
  set passcode(v) { localStorage.setItem('lh.passcode', v); },
  get briefForm() { return JSON.parse(localStorage.getItem('lh.briefForm') || 'null'); },
  set briefForm(v) { localStorage.setItem('lh.briefForm', JSON.stringify(v)); },
  get lastBrief() { return JSON.parse(localStorage.getItem('lh.lastBrief') || 'null'); },
  set lastBrief(v) { try { localStorage.setItem('lh.lastBrief', JSON.stringify(v)); } catch { /* quota */ } },
};

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const round = (n, p = 0) => (n == null ? '—' : Number(n).toFixed(p));

export async function awc(ep, params) {
  const q = new URLSearchParams({ ep, format: 'json', ...params });
  const r = await fetch(`/api/awc?${q}`);
  if (!r.ok) throw new Error(`${ep} ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : [];
}

export function fmtTime(epochSecOrIso, opts = {}) {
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

export function ago(epochSec) {
  const m = Math.round((Date.now() / 1000 - epochSec) / 60);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min ago`;
}

export function normalizeId(s) {
  const id = s.trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(id)) return `K${id}`; // US 3-letter → ICAO
  return id;
}

export const cat = (c) => `<span class="cat cat-${esc(c || 'UNK')}">${esc(c || '—')}</span>`;

export async function getJSON(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path.split('?')[0]} ${r.status}`);
  return r.json();
}

/** "1800Z / 10:00 AM" style. */
export function zAndLocal(epochSec) {
  const d = new Date(epochSec * 1000);
  const z = `${String(d.getUTCHours()).padStart(2, '0')}${String(d.getUTCMinutes()).padStart(2, '0')}Z`;
  const local = d.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  return `${z} (${local})`;
}
