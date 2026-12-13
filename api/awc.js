// Proxy for the Aviation Weather Center Data API.
// AWC does not send CORS headers, so the PWA calls this instead.
// Usage: /api/awc?ep=metar&ids=KJFK&hours=2
const BASE = 'https://aviationweather.gov/api/data/';
const ALLOWED = new Set([
  'metar', 'taf', 'airport', 'stationinfo', 'pirep',
  'airsigmet', 'isigmet', 'gairmet', 'cwa', 'windtemp', 'fcstdisc', 'areafcst',
]);
// Short edge cache per product so we are gentle with AWC.
const TTL = { metar: 60, taf: 300, airport: 86400, stationinfo: 86400, windtemp: 900, fcstdisc: 600 };

export default async function handler(req, res) {
  const url = new URL(req.url, 'http://x');
  const ep = url.searchParams.get('ep');
  if (!ALLOWED.has(ep)) {
    res.statusCode = 400;
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ error: 'unknown endpoint' }));
  }
  url.searchParams.delete('ep');
  const upstream = `${BASE}${ep}?${url.searchParams.toString()}`;
  try {
    const r = await fetch(upstream, { headers: { 'user-agent': 'Lighthouse-PWA/1.0' } });
    const body = await r.text();
    res.statusCode = r.status === 204 ? 200 : r.status;
    res.setHeader('content-type', r.headers.get('content-type') || 'text/plain');
    const ttl = TTL[ep] ?? 120;
    res.setHeader('cache-control', `public, s-maxage=${ttl}, stale-while-revalidate=${ttl}`);
    res.end(r.status === 204 ? (url.searchParams.get('format') === 'json' ? '[]' : '') : body);
  } catch (e) {
    res.statusCode = 502;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'upstream failed', detail: String(e) }));
  }
}
