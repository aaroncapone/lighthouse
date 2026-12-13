// NOTAMs from the FAA NOTAM API. Needs FAA_CLIENT_ID and FAA_CLIENT_SECRET
// (register at api.faa.gov). Without them it reports configured:false and the
// app links to the FAA NOTAM Search page instead.
// Usage: /api/notams?ids=KSEA,KPDX
export default async function handler(req, res) {
  const u = new URL(req.url, 'http://x');
  const ids = (u.searchParams.get('ids') || '').toUpperCase().split(',').filter((s) => /^[A-Z0-9]{3,4}$/.test(s)).slice(0, 6);
  res.setHeader('content-type', 'application/json');
  const { FAA_CLIENT_ID: id, FAA_CLIENT_SECRET: secret } = process.env;
  if (!id || !secret) return res.end(JSON.stringify({ configured: false, items: [] }));
  try {
    const all = await Promise.all(ids.map(async (loc) => {
      const q = new URLSearchParams({ icaoLocation: loc, responseFormat: 'geoJson', pageSize: '200' });
      const r = await fetch(`https://external-api.faa.gov/notamapi/v1/notams?${q}`, { headers: { client_id: id, client_secret: secret } });
      if (!r.ok) throw new Error(`FAA NOTAM API ${r.status}`);
      const d = await r.json();
      return (d.items || []).map((it) => {
        const n = it.properties?.coreNOTAMData?.notam || {};
        const tr = it.properties?.coreNOTAMData?.notamTranslation?.find((t) => t.type === 'LOCAL_FORMAT');
        return {
          location: loc, number: n.number, classification: n.classification,
          start: n.effectiveStart, end: n.effectiveEnd, text: tr?.simpleText || n.text,
        };
      });
    }));
    res.setHeader('cache-control', 'public, s-maxage=600');
    res.end(JSON.stringify({ configured: true, items: all.flat() }));
  } catch (e) {
    res.statusCode = 502; res.end(JSON.stringify({ configured: true, error: String(e.message || e), items: [] }));
  }
}
