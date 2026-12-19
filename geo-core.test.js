import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EARTH_RADIUS_M, INTERVALS, DEFAULT_INTERVAL_SEC,
  toRad, toDeg, normalizeDeg, haversineMeters, bearingDeg, headingDelta, arrowRotation,
  formatDistance, formatAccuracy, signalFromAccuracy, formatDuration, normalizeIntervalSec,
  chooseHeading, projectTrail, scaleBarMeters, drawMinimap,
  parseOrientationHeading, isRelativeOrientation, normalizeDeclination,
  magneticToTrue, trueToMagnetic, formatDeclination, resolveArrow,
} from './geo-core.js';

const close = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} got ${a}, want ${b}`);

test('haversine: zero distance and known reference distances', () => {
  const p = { lat: 37.5665, lon: 126.978 };
  assert.equal(haversineMeters(p, p), 0);
  // 1 degree of latitude is about 111.19 km on a sphere of radius 6371 km.
  close(haversineMeters({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }), (EARTH_RADIUS_M * Math.PI) / 180, 1, '1 deg lat');
  // 0.01 degree latitude ~ 1111.95 m
  close(haversineMeters({ lat: 37.5, lon: 127 }, { lat: 37.51, lon: 127 }), 1111.95, 2, '0.01 deg lat');
  // Equator 1 degree of longitude ~ 111.19 km; at 60N it halves.
  close(haversineMeters({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }), 111194.9, 5, '1 deg lon equator');
  close(haversineMeters({ lat: 60, lon: 0 }, { lat: 60, lon: 1 }), 55597.5, 20, '1 deg lon 60N');
  // Seoul City Hall -> Gyeongbokgung (~1.8 km)
  const d = haversineMeters({ lat: 37.5665, lon: 126.978 }, { lat: 37.5796, lon: 126.977 });
  close(d, 1456, 30, 'city hall to gyeongbokgung');
  // Symmetric.
  close(haversineMeters(p, { lat: 37.58, lon: 126.99 }), haversineMeters({ lat: 37.58, lon: 126.99 }, p), 1e-6);
  // Handles bad input.
  assert.ok(Number.isNaN(haversineMeters(p, null)));
  assert.ok(Number.isNaN(haversineMeters({ lat: 'x', lon: 0 }, p)));
});

test('bearing: cardinal directions and normalization', () => {
  const o = { lat: 37.5, lon: 127 };
  close(bearingDeg(o, { lat: 37.51, lon: 127 }), 0, 0.01, 'north');
  close(bearingDeg(o, { lat: 37.49, lon: 127 }), 180, 0.01, 'south');
  close(bearingDeg(o, { lat: 37.5, lon: 127.01 }), 90, 0.05, 'east');
  close(bearingDeg(o, { lat: 37.5, lon: 126.99 }), 270, 0.05, 'west');
  close(bearingDeg(o, { lat: 37.51, lon: 127.01 }), 38.42, 0.5, 'north-east (spherical convergence)');
  assert.equal(bearingDeg(o, o), 0, 'same point -> 0');
  assert.ok(Number.isNaN(bearingDeg(o, null)));
  for (const [lat, lon] of [[-33.8, 151.2], [40.7, -74], [0, 0], [64.1, -21.9]]) {
    const b = bearingDeg({ lat: 10, lon: 20 }, { lat, lon });
    assert.ok(b >= 0 && b < 360, `bearing in range for ${lat},${lon}: ${b}`);
  }
});

test('normalizeDeg wraps any angle into [0, 360)', () => {
  assert.equal(normalizeDeg(0), 0);
  assert.equal(normalizeDeg(360), 0);
  assert.equal(normalizeDeg(-90), 270);
  assert.equal(normalizeDeg(450), 90);
  assert.equal(normalizeDeg(-720), 0);
  assert.equal(normalizeDeg(12.5), 12.5);
  assert.equal(normalizeDeg('bad'), 0);
  assert.equal(normalizeDeg(NaN), 0);
});

test('headingDelta and arrowRotation: target minus heading on a circle', () => {
  assert.equal(headingDelta(90, 0), 90);
  assert.equal(headingDelta(0, 90), -90);
  assert.equal(headingDelta(350, 10), -20);
  assert.equal(headingDelta(10, 350), 20);
  assert.equal(headingDelta(180, 0), 180);
  assert.equal(headingDelta(0, 180), 180);
  assert.equal(headingDelta(0, 0), 0);
  // Arrow rotation is always [0, 360): clockwise from screen top.
  assert.equal(arrowRotation(90, 0), 90);
  assert.equal(arrowRotation(0, 90), 270);
  assert.equal(arrowRotation(350, 10), 340);
  assert.equal(arrowRotation(10, 350), 20);
  // No heading: arrow shows true bearing (north up).
  assert.equal(arrowRotation(135, null), 135);
  assert.equal(arrowRotation(-45, undefined), 315);
  assert.equal(arrowRotation(45, NaN), 45);
  for (let t = 0; t < 360; t += 15) {
    for (let h = 0; h < 360; h += 45) {
      const r = arrowRotation(t, h);
      assert.ok(r >= 0 && r < 360);
      close(((r + h) % 360), t, 1e-9, `rotation ${r} + heading ${h} = target ${t}`);
    }
  }
});

test('formatDistance switches from meters to kilometers', () => {
  assert.equal(formatDistance(0), '0 m');
  assert.equal(formatDistance(4.4), '4 m');
  assert.equal(formatDistance(12.6), '13 m');
  assert.equal(formatDistance(999), '999 m');
  assert.equal(formatDistance(1000), '1.00 km');
  assert.equal(formatDistance(1234), '1.23 km');
  assert.equal(formatDistance(9999), '10.00 km');
  assert.equal(formatDistance(10000), '10.0 km');
  assert.equal(formatDistance(123456), '123.5 km');
  assert.equal(formatDistance(-5), '—');
  assert.equal(formatDistance(NaN), '—');
  assert.equal(formatDistance(null), '—');
});

test('formatAccuracy, signalFromAccuracy and formatDuration', () => {
  assert.equal(formatAccuracy(5), '±5 m');
  assert.equal(formatAccuracy(7.6), '±8 m');
  assert.equal(formatAccuracy(0), '±0 m');
  assert.equal(formatAccuracy(null), '—');
  assert.equal(signalFromAccuracy(4), 'good');
  assert.equal(signalFromAccuracy(10), 'good');
  assert.equal(signalFromAccuracy(11), 'fair');
  assert.equal(signalFromAccuracy(30), 'fair');
  assert.equal(signalFromAccuracy(31), 'poor');
  assert.equal(signalFromAccuracy(250), 'poor');
  assert.equal(signalFromAccuracy(null), 'unknown');
  assert.equal(signalFromAccuracy(-1), 'unknown');
  assert.equal(formatDuration(0), '00:00');
  assert.equal(formatDuration(59), '00:59');
  assert.equal(formatDuration(61), '01:01');
  assert.equal(formatDuration(3599), '59:59');
  assert.equal(formatDuration(3600), '1:00:00');
  assert.equal(formatDuration(3661), '1:01:01');
  assert.equal(formatDuration(-3), '00:00');
  assert.equal(formatDuration(NaN), '00:00');
});

test('chooseHeading prefers sensor, then GPS course while moving, else none', () => {
  assert.deepEqual(chooseHeading({ deviceHeading: 123, gpsHeading: 45, speed: 3 }), { heading: 123, source: 'sensor' });
  assert.deepEqual(chooseHeading({ deviceHeading: -10 }), { heading: 350, source: 'sensor' });
  assert.deepEqual(chooseHeading({ deviceHeading: 0, gpsHeading: 45, speed: 3 }), { heading: 0, source: 'sensor' });
  assert.deepEqual(chooseHeading({ deviceHeading: null, gpsHeading: 75, speed: 1.4 }), { heading: 75, source: 'gps' });
  assert.deepEqual(chooseHeading({ deviceHeading: null, gpsHeading: 75, speed: null }), { heading: 75, source: 'gps' });
  assert.deepEqual(chooseHeading({ gpsHeading: 75, speed: 0.1 }), { heading: null, source: 'none' });
  assert.deepEqual(chooseHeading({ gpsHeading: null, speed: 2 }), { heading: null, source: 'none' });
  assert.deepEqual(chooseHeading(), { heading: null, source: 'none' });
  assert.deepEqual(chooseHeading({ deviceHeading: NaN, gpsHeading: NaN }), { heading: null, source: 'none' });
});

test('parseOrientationHeading accepts only absolute readings; relative alpha is rejected', () => {
  assert.equal(parseOrientationHeading(null), null);
  assert.equal(parseOrientationHeading({ type: 'deviceorientation', alpha: 90, absolute: false }), null);
  assert.equal(parseOrientationHeading({ type: 'deviceorientation', alpha: 90 }), null);
  assert.equal(parseOrientationHeading({ type: 'deviceorientationabsolute', alpha: NaN }), null);
  assert.equal(parseOrientationHeading({ webkitCompassHeading: -1 }), null);
  assert.deepEqual(parseOrientationHeading({ webkitCompassHeading: 45.5 }), { heading: 45.5, absolute: true, source: 'webkitCompassHeading' });
  assert.deepEqual(parseOrientationHeading({ type: 'deviceorientationabsolute', alpha: 90, absolute: true }), { heading: 270, absolute: true, source: 'alpha-absolute' });
  assert.deepEqual(parseOrientationHeading({ type: 'deviceorientation', alpha: 0, absolute: true }), { heading: 0, absolute: true, source: 'alpha-absolute' });
  // Relative readings are detected so the UI can explain why the sensor is not used.
  assert.equal(isRelativeOrientation({ type: 'deviceorientation', alpha: 90 }), true);
  assert.equal(isRelativeOrientation({ type: 'deviceorientation', alpha: 90, absolute: false }), true);
  assert.equal(isRelativeOrientation({ type: 'deviceorientation', alpha: 90, absolute: true }), false);
  assert.equal(isRelativeOrientation({ type: 'deviceorientationabsolute', alpha: 90 }), false);
  assert.equal(isRelativeOrientation({ webkitCompassHeading: 10, alpha: 90 }), false);
  assert.equal(isRelativeOrientation(null), false);
});

test('chooseHeading ignores a relative sensor heading and falls back to GPS or none', () => {
  assert.deepEqual(chooseHeading({ deviceHeading: 123, deviceHeadingAbsolute: false, gpsHeading: 75, speed: 2 }), { heading: 75, source: 'gps' });
  assert.deepEqual(chooseHeading({ deviceHeading: 123, deviceHeadingAbsolute: false }), { heading: null, source: 'none' });
  assert.deepEqual(chooseHeading({ deviceHeading: 123, deviceHeadingAbsolute: true }), { heading: 123, source: 'sensor' });
  assert.deepEqual(chooseHeading({ deviceHeading: 123 }), { heading: 123, source: 'sensor' });
});

test('declination conversion and resolveArrow keep true north and magnetic north explicit', () => {
  assert.equal(normalizeDeclination(null), null);
  assert.equal(normalizeDeclination(''), null);
  assert.equal(normalizeDeclination('bad'), null);
  assert.equal(normalizeDeclination(200), null);
  assert.equal(normalizeDeclination(-181), null);
  assert.equal(normalizeDeclination(-7.5), -7.5);
  assert.equal(normalizeDeclination('8.5'), 8.5);
  assert.equal(normalizeDeclination(0), 0);
  // Declination is east positive: magnetic + east declination = true.
  assert.equal(magneticToTrue(350, 15), 5);
  assert.equal(magneticToTrue(10, -15), 355);
  assert.equal(magneticToTrue(45, null), 45);
  assert.equal(trueToMagnetic(5, 15), 350);
  assert.equal(trueToMagnetic(355, -15), 10);
  assert.equal(trueToMagnetic(45, null), 45);
  assert.equal(formatDeclination(8.5), '+8.5° east');
  assert.equal(formatDeclination(-7.2), '−7.2° west');
  assert.equal(formatDeclination(null), '');
  // Sensor heading is magnetic. With declination it is converted to true north before subtracting.
  assert.deepEqual(
    resolveArrow({ targetTrueDeg: 0, sensorHeadingMagneticDeg: 350, declinationDeg: 15 }),
    { rotation: 355, source: 'sensor', headingTrueDeg: 5, declinationApplied: true },
  );
  // Without declination the result is flagged so the UI says "Declination not applied".
  assert.deepEqual(
    resolveArrow({ targetTrueDeg: 0, sensorHeadingMagneticDeg: 350, declinationDeg: null }),
    { rotation: 10, source: 'sensor', headingTrueDeg: null, declinationApplied: false },
  );
  assert.deepEqual(
    resolveArrow({ targetTrueDeg: 0, sensorHeadingMagneticDeg: 350 }),
    { rotation: 10, source: 'sensor', headingTrueDeg: null, declinationApplied: false },
  );
  // A relative reading is never passed as sensorHeadingMagneticDeg; GPS (true north) takes over.
  assert.deepEqual(
    resolveArrow({ targetTrueDeg: 90, sensorHeadingMagneticDeg: null, gpsHeadingTrueDeg: 45, speed: 2 }),
    { rotation: 45, source: 'gps', headingTrueDeg: 45, declinationApplied: true },
  );
  assert.deepEqual(
    resolveArrow({ targetTrueDeg: 90, gpsHeadingTrueDeg: 45, speed: 0.1 }),
    { rotation: 90, source: 'none', headingTrueDeg: null, declinationApplied: true },
  );
  assert.deepEqual(
    resolveArrow({ targetTrueDeg: 135 }),
    { rotation: 135, source: 'none', headingTrueDeg: null, declinationApplied: true },
  );
});

test('normalizeIntervalSec only allows 1, 5 or 10 seconds', () => {
  assert.deepEqual(INTERVALS, [1, 5, 10]);
  assert.equal(DEFAULT_INTERVAL_SEC, 5);
  assert.equal(normalizeIntervalSec(1), 1);
  assert.equal(normalizeIntervalSec('5'), 5);
  assert.equal(normalizeIntervalSec(10), 10);
  assert.equal(normalizeIntervalSec(3), 5);
  assert.equal(normalizeIntervalSec(0), 5);
  assert.equal(normalizeIntervalSec(null), 5);
  assert.equal(normalizeIntervalSec('x'), 5);
});

test('projectTrail puts north up, origin at the right place and fits every point', () => {
  const origin = { lat: 37.5, lon: 127 };
  // Walk ~100 m north and ~100 m east.
  const north = { lat: 37.5 + 100 / 111195, lon: 127 };
  const east = { lat: 37.5, lon: 127 + 100 / (111195 * Math.cos(toRad(37.5))) };
  const view = projectTrail([origin, north, east], origin, { width: 300, height: 200, padding: 20 });
  assert.equal(view.width, 300);
  assert.equal(view.height, 200);
  for (const p of [view.start, view.current, ...view.trail]) {
    assert.ok(p.x >= 0 && p.x <= 300, `x in bounds: ${p.x}`);
    assert.ok(p.y >= 0 && p.y <= 200, `y in bounds: ${p.y}`);
  }
  // North is up: the north point has a smaller y than the origin.
  const n = view.trail[1];
  assert.ok(n.y < view.start.y, 'north point is above origin');
  close(n.x, view.start.x, 0.5, 'north point same x');
  // East is right: the east point has a larger x than the origin.
  const e = view.trail[2];
  assert.ok(e.x > view.start.x, 'east point is right of origin');
  close(e.y, view.start.y, 0.5, 'east point same y');
  // Scale is consistent with the 100 m offset.
  close((view.start.y - n.y), 100 * view.scale, 1, '100 m maps to 100*scale px');
  // start marker and origin are the same point.
  assert.deepEqual(view.start, view.origin);
  assert.deepEqual(view.current, view.trail[view.trail.length - 1]);
  assert.ok(view.metersPerPixel > 0);
});

test('projectTrail handles a single start point, empty input and a tiny span', () => {
  const origin = { lat: 37.5, lon: 127 };
  const one = projectTrail([origin], origin, { width: 200, height: 160 });
  assert.equal(one.trail.length, 1);
  assert.equal(one.trail[0].x, 100);
  assert.equal(one.trail[0].y, 80);
  assert.ok(one.spanM >= 20, 'minimum span keeps the scale usable');
  const empty = projectTrail([], origin);
  assert.equal(empty.trail.length, 1);
  const bad = projectTrail([null, { lat: 'x', lon: 1 }, { lat: 37.50001, lon: 127.00001 }], origin, { width: 100, height: 100 });
  assert.equal(bad.trail.length, 1);
  assert.ok(Number.isFinite(bad.trail[0].x) && Number.isFinite(bad.trail[0].y));
  const weird = projectTrail([{ lat: 37.5, lon: 127 }], null, { width: 100, height: 100 });
  assert.ok(Number.isFinite(weird.start.x) && Number.isFinite(weird.start.y));
});

test('scaleBarMeters picks a round number that fits', () => {
  const s1 = scaleBarMeters(1, 90);
  assert.equal(s1.meters, 50);
  assert.ok(s1.px <= 90);
  close(s1.px, 50, 1e-9);
  const s2 = scaleBarMeters(10, 90);
  assert.equal(s2.meters, 500);
  close(s2.px, 50, 1e-9);
  const s3 = scaleBarMeters(0.05, 90);
  assert.ok(s3.meters <= 4.5 && s3.px <= 90);
  const bad = scaleBarMeters(0, 90);
  assert.ok(bad.meters > 0 && Number.isFinite(bad.px));
  const bad2 = scaleBarMeters(NaN, 90);
  assert.ok(bad2.meters > 0);
});

function recorder() {
  const calls = [];
  const rec = { calls };
  for (const m of ['save', 'restore', 'fillRect', 'beginPath', 'arc', 'stroke', 'fill', 'moveTo', 'lineTo', 'closePath', 'fillText', 'setLineDash']) {
    rec[m] = (...args) => calls.push([m, ...args]);
  }
  return rec;
}

test('drawMinimap draws background, rings, trail, start, current, north arrow and scale bar (mock positions)', () => {
  // Simulated walk: an L shape, 4 mock GPS fixes.
  const origin = { lat: 37.5665, lon: 126.978 };
  const dLat = 1 / 111195; // ~1 m north
  const dLon = 1 / (111195 * Math.cos(toRad(origin.lat)));
  const mock = [
    origin,
    { lat: origin.lat + 40 * dLat, lon: origin.lon },
    { lat: origin.lat + 80 * dLat, lon: origin.lon + 30 * dLon },
    { lat: origin.lat + 80 * dLat, lon: origin.lon + 70 * dLon },
  ];
  const view = projectTrail(mock, origin, { width: 320, height: 240, padding: 20 });
  const ctx = recorder();
  const out = drawMinimap(ctx, view);
  const names = ctx.calls.map((c) => c[0]);
  assert.ok(names.includes('fillRect'), 'background');
  assert.ok(names.filter((n) => n === 'arc').length >= 6, 'rings + start + current markers');
  const moveTos = ctx.calls.filter((c) => c[0] === 'moveTo');
  const lineTos = ctx.calls.filter((c) => c[0] === 'lineTo');
  assert.ok(moveTos.length >= 4, 'trail start, north arrow, scale bar');
  assert.ok(lineTos.length >= 3, 'trail segments');
  // First moveTo is the trail start (origin pixel), then one lineTo per extra point.
  assert.equal(moveTos[0][1], view.start.x);
  assert.equal(moveTos[0][2], view.start.y);
  assert.equal(lineTos[0][1], view.trail[1].x);
  assert.equal(lineTos[0][2], view.trail[1].y);
  const texts = ctx.calls.filter((c) => c[0] === 'fillText').map((c) => c[1]);
  assert.ok(texts.includes('S'), 'start label');
  assert.ok(texts.includes('N'), 'north label');
  assert.ok(out.label === '5 m' || out.label === '10 m' || out.label === '20 m', `scale label ${out.label}`);
  assert.ok(out.scaleBar.px <= 320 * 0.35 + 0.001);
  // With a single point (just started) it still draws without a trail line.
  const one = projectTrail([origin], origin, { width: 320, height: 240 });
  const ctx2 = recorder();
  const out2 = drawMinimap(ctx2, one);
  assert.ok(ctx2.calls.some((c) => c[0] === 'fillText' && c[1] === 'S'));
  assert.ok(out2.scaleBar.meters > 0);
  // drawMinimap accepts custom palette options and restores the context.
  const ctx3 = recorder();
  drawMinimap(ctx3, view, { bg: '#000', trailColor: '#f00' });
  assert.equal(ctx3.calls[0][0], 'save');
  assert.equal(ctx3.calls[ctx3.calls.length - 1][0], 'restore');
  assert.deepEqual(ctx3.calls.find((c) => c[0] === 'fillRect').slice(1), [0, 0, 320, 240]);
});

test('toRad and toDeg round trip', () => {
  close(toDeg(toRad(180)), 180, 1e-9);
  close(toRad(toDeg(Math.PI)), Math.PI, 1e-12);
});
