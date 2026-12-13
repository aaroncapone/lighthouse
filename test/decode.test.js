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

test('tafAt picks FM and TEMPO', () => {
  const taf = { validTimeFrom: 0, validTimeTo: 1000, fcsts: [
    { timeFrom: 0, timeTo: 500, fcstChange: null, wdir: 180, wspd: 5, visib: '6+', clouds: [{ cover: 'BKN', base: 2000 }] },
    { timeFrom: 100, timeTo: 200, fcstChange: 'TEMPO', visib: '2', clouds: [{ cover: 'OVC', base: 800 }] },
    { timeFrom: 500, timeTo: 1000, fcstChange: 'FM', wdir: 270, wspd: 10, visib: '6+', clouds: [{ cover: 'SCT', base: 5000 }] },
    { timeFrom: 700, timeTo: 800, timeBec: 800, fcstChange: 'BECMG', wdir: 300, wspd: 15, clouds: [] },
  ] };
  const a = d.tafAt(taf, 150);
  assert.equal(a.base.wdir, 180); assert.equal(a.temps.length, 1);
  assert.equal(d.tafAt(taf, 600).base.wdir, 270);
  const b = d.tafAt(taf, 900).base;
  assert.equal(b.wdir, 300); assert.equal(b.clouds[0].cover, 'SCT');
  assert.equal(d.tafAt(taf, 2000), null);
});

test('winds aloft helpers', () => {
  const lv = [{ altFt: 3000, dir: 350, kt: 20, tempC: 5 }, { altFt: 6000, dir: 10, kt: 20, tempC: -1 }];
  const w = d.windAtAlt(lv, 4500);
  assert.ok(w.dir === 0 || w.dir === 360, String(w.dir));
  assert.equal(d.freezingLevel(lv), 5500);
  assert.ok(Math.abs(d.headwind(360, 20, 0) - 20) < 0.01);
});
