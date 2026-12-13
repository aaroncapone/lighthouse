import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../public/js/decode.js';

test('wx groups', () => {
  assert.equal(d.decodeWxGroup('-RA'), 'light rain');
  assert.equal(d.decodeWxGroup('+TSRA'), 'heavy thunderstorm with rain');
  assert.equal(d.decodeWxGroup('-SHSN'), 'light snow showers');
  assert.equal(d.decodeWxGroup('FZFG'), 'freezing fog');
  assert.equal(d.decodeWxGroup('VCSH'), 'showers in the vicinity');
  assert.equal(d.decodeWxGroup('BR'), 'mist');
  assert.equal(d.decodeWxGroup('-FZDZ'), 'light freezing drizzle');
  assert.equal(d.decodeWxGroup('BLSN'), 'blowing snow');
});

test('visibility', () => {
  assert.equal(d.parseVis('10+'), 10);
  assert.equal(d.parseVis('1 1/2'), 1.5);
  assert.equal(d.parseVis('1/4'), 0.25);
  assert.equal(d.visText('10+'), 'more than 10 statute miles');
  assert.equal(d.visText('1 1/2'), '1 1/2 statute miles');
});

test('ceiling and category', () => {
  assert.equal(d.ceiling([{ cover: 'FEW', base: 800 }, { cover: 'BKN', base: 2500 }, { cover: 'OVC', base: 4000 }]), 2500);
  assert.equal(d.ceiling([{ cover: 'SCT', base: 800 }]), null);
  assert.equal(d.flightCategory(2500, 10), 'MVFR');
  assert.equal(d.flightCategory(null, 10), 'VFR');
  assert.equal(d.flightCategory(800, 10), 'IFR');
  assert.equal(d.flightCategory(null, 0.5), 'LIFR');
  assert.equal(d.flightCategory(3500, 5), 'MVFR');
});

test('runway winds', () => {
  // Wind straight down runway 04 (true 31)
  const r = d.runwayWinds([{ id: '04/22', alignment: 31 }], 31, 10, null, '13W');
  assert.equal(r[0].end, '04');
  assert.ok(Math.abs(r[0].head - 10) < 0.01);
  assert.ok(Math.abs(r[0].cross) < 0.01);
  // 90° crosswind from the right on 36
  const x = d.runwayWinds([{ id: '36/18', alignment: 0 }], 90, 20, null, '0E');
  const r36 = x.find((e) => e.end === '36');
  assert.ok(Math.abs(r36.cross - 20) < 0.01);
});

test('density altitude', () => {
  const { pa, da } = d.altitudes(0, 15, 29.92);
  assert.ok(Math.abs(pa) < 1);
  assert.ok(Math.abs(da) < 1);
  const hot = d.altitudes(1609, 30, 30.10); // Denver-ish summer
  assert.ok(hot.da > 8000 && hot.da < 9500, String(hot.da));
});
