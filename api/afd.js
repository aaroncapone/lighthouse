// Area Forecast Discussion (aviation section) for the NWS office covering a point.
// Looks up the office via api.weather.gov, then pulls the AFD from AWC.
// Usage: /api/afd?lat=47.4&lon=-122.3
const UA = { 'user-agent': 'Lighthouse-PWA (aviation weather briefing)', accept: 'application/geo+json' };

export default async function handler(req, res) {
  const u = new URL(req.url, 'http://x');
  const lat = Number(u.searchParams.get('lat'));
  const lon = Number(u.searchParams.get('lon'));
  res.setHeader('content-type', 'application/json');
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) { res.statusCode = 400; return res.end('{"error":"lat, lon required"}'); }
  try {
    const p = await fetch(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`, { headers: UA });
    if (!p.ok) throw new Error(`No NWS office for this location (${p.status})`);
    const office = (await p.json()).properties.cwa; // e.g. SEW
    let text = '';
    let id = '';
    for (const prefix of ['K', 'P']) { // P covers Alaska/Hawaii/Pacific offices
      const r = await fetch(`https://aviationweather.gov/api/data/fcstdisc?cwa=${prefix}${office}&type=afd`, { headers: { 'user-agent': UA['user-agent'] } });
      const t = r.ok ? await r.text() : '';
      if (t.trim()) { text = t.trim(); id = `${prefix}${office}`; break; }
    }
    res.setHeader('cache-control', 'public, s-maxage=600');
    res.end(JSON.stringify({ office: id || office, text }));
  } catch (e) {
    res.statusCode = 502; res.end(JSON.stringify({ error: String(e.message || e) }));
  }
}
