// Small geo helpers for route/area filtering. Distances in nautical miles.
const R_NM = 3440.065;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

export function distNm(a, b) {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial true course from a to b, degrees. */
export function courseDeg(a, b) {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

/** Great-circle intermediate point, f in [0,1]. */
export function interpolate(a, b, f) {
  const d = distNm(a, b) / R_NM;
  if (d === 0) return { ...a };
  const A = Math.sin((1 - f) * d) / Math.sin(d);
  const B = Math.sin(f * d) / Math.sin(d);
  const x = A * Math.cos(rad(a.lat)) * Math.cos(rad(a.lon)) + B * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon));
  const y = A * Math.cos(rad(a.lat)) * Math.sin(rad(a.lon)) + B * Math.cos(rad(b.lat)) * Math.sin(rad(b.lon));
  const z = A * Math.sin(rad(a.lat)) + B * Math.sin(rad(b.lat));
  return { lat: deg(Math.atan2(z, Math.hypot(x, y))), lon: deg(Math.atan2(y, x)) };
}

/** Points along a→b every `stepNm` (always includes both ends). */
export function densify(a, b, stepNm) {
  const d = distNm(a, b);
  const n = Math.max(1, Math.ceil(d / stepNm));
  return Array.from({ length: n + 1 }, (_, i) => ({ ...interpolate(a, b, i / n), f: i / n }));
}

export function pointInPolygon(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].lon, yi = poly[i].lat, xj = poly[j].lon, yj = poly[j].lat;
    if ((yi > p.lat) !== (yj > p.lat) && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Distance from p to segment a–b, using a local flat projection (fine at these scales). */
function distToSegNm(p, a, b) {
  const k = Math.cos(rad(p.lat));
  const ax = (a.lon - p.lon) * k * 60, ay = (a.lat - p.lat) * 60;
  const bx = (b.lon - p.lon) * k * 60, by = (b.lat - p.lat) * 60;
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** True if any route point is inside the polygon or within bufferNm of its edge. */
export function polygonTouchesRoute(poly, routePts, bufferNm) {
  if (!poly?.length) return false;
  const pts = poly.map((c) => ({ lat: Number(c.lat), lon: Number(c.lon) }));
  for (const p of routePts) {
    if (pts.length > 2 && pointInPolygon(p, pts)) return true;
    for (let i = 0; i < pts.length - 1; i++) if (distToSegNm(p, pts[i], pts[i + 1]) <= bufferNm) return true;
    if (pts.length === 1 && distNm(p, pts[0]) <= bufferNm) return true;
  }
  return false;
}
