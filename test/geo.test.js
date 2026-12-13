import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as g from '../public/js/geo.js';

const SEA = { lat: 47.45, lon: -122.31 }, PDX = { lat: 45.59, lon: -122.6 };
test('distance and course', () => {
  const d = g.distNm(SEA, PDX);
  assert.ok(d > 105 && d < 120, String(d));
  const c = g.courseDeg(SEA, PDX);
  assert.ok(c > 180 && c < 200, String(c));
});
test('polygon on route', () => {
  const box = [{ lat: 46, lon: -123 }, { lat: 46, lon: -122 }, { lat: 47, lon: -122 }, { lat: 47, lon: -123 }, { lat: 46, lon: -123 }];
  const route = g.densify(SEA, PDX, 10);
  assert.ok(g.polygonTouchesRoute(box, route, 0));
  const far = box.map((p) => ({ lat: p.lat, lon: p.lon - 5 }));
  assert.ok(!g.polygonTouchesRoute(far, route, 25));
});
