// Winds and temperatures aloft at a point and time.
// The NWS FB (FD) winds aloft tables ended in Nov 2026 with the NAM retirement,
// so this uses GFS/HRRR pressure-level data from Open-Meteo (free, no key).
// Usage: /api/winds?lat=47.4&lon=-122.3&time=2026-12-13T18:00Z
const LEVELS = [925, 850, 700, 600, 500, 400, 300, 250]; // hPa ≈ 2.5k … 34k ft

export default async function handler(req, res) {
  const u = new URL(req.url, 'http://x');
  const lat = Number(u.searchParams.get('lat'));
  const lon = Number(u.searchParams.get('lon'));
  const when = u.searchParams.get('time') ? new Date(u.searchParams.get('time')) : new Date();
  res.setHeader('content-type', 'application/json');
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Number.isNaN(when.getTime())) {
    res.statusCode = 400; return res.end(JSON.stringify({ error: 'lat, lon, time required' }));
  }
  const vars = LEVELS.flatMap((p) => [`wind_speed_${p}hPa`, `wind_direction_${p}hPa`, `temperature_${p}hPa`, `geopotential_height_${p}hPa`]);
  const q = new URLSearchParams({
    latitude: lat.toFixed(3), longitude: lon.toFixed(3), hourly: vars.join(','),
    wind_speed_unit: 'kn', timezone: 'GMT', forecast_days: '4', past_days: '1', models: 'gfs_seamless',
  });
  try {
    const url = `https://api.open-meteo.com/v1/forecast?${q}`;
    const r = await fetch(url).catch(() => new Promise((ok) => setTimeout(ok, 400)).then(() => fetch(url)));
    if (!r.ok) throw new Error(`open-meteo ${r.status}`);
    const d = await r.json();
    const times = d.hourly.time.map((t) => Date.parse(`${t}:00Z`));
    let i = 0;
    for (let k = 1; k < times.length; k++) if (Math.abs(times[k] - when) < Math.abs(times[i] - when)) i = k;
    const levels = LEVELS.map((p) => ({
      hPa: p,
      altFt: Math.round((d.hourly[`geopotential_height_${p}hPa`][i] * 3.28084) / 100) * 100,
      dir: Math.round(d.hourly[`wind_direction_${p}hPa`][i]),
      kt: Math.round(d.hourly[`wind_speed_${p}hPa`][i]),
      tempC: Math.round(d.hourly[`temperature_${p}hPa`][i]),
    }));
    res.setHeader('cache-control', 'public, s-maxage=1800');
    res.end(JSON.stringify({ lat, lon, validTime: new Date(times[i]).toISOString(), model: 'GFS/HRRR via Open-Meteo', levels }));
  } catch (e) {
    console.error('winds', e); res.statusCode = 502; res.end(JSON.stringify({ error: String(e.message || e) }));
  }
}
