import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEY, STORAGE_SETTINGS_KEY, SESSION_VERSION, MAX_TRAIL_POINTS,
  isValidPoint, cleanPoint, createSession, normalizeSession, appendPoint,
  sessionStats, trailLength, shouldAcceptUpdate, serializeSession, parseSession,
  loadStoredSession, saveStoredSession, clearStoredSession,
  START_ACCURACY_GATE_M, accuracyAcceptable, shouldSaveStart,
} from './compass-core.js';
import { haversineMeters, bearingDeg, toRad } from './geo-core.js';

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
  };
}

const origin = { lat: 37.5665, lon: 126.978, accuracy: 8, time: 1000 };
const dLat = 1 / 111195;
const dLon = 1 / (111195 * Math.cos(toRad(37.5665)));
const north50 = { lat: origin.lat + 50 * dLat, lon: origin.lon, accuracy: 6, time: 6000 };

test('storage keys and point validation', () => {
  assert.equal(STORAGE_KEY, 'back-to-start-compass:session');
  assert.ok(STORAGE_SETTINGS_KEY.startsWith('back-to-start-compass:'));
  assert.equal(SESSION_VERSION, 1);
  assert.ok(MAX_TRAIL_POINTS >= 1000);
  assert.equal(isValidPoint(origin), true);
  assert.equal(isValidPoint({ lat: 0, lon: 0 }), true);
  assert.equal(isValidPoint({ lat: -90, lon: 180 }), true);
  assert.equal(isValidPoint({ lat: 91, lon: 0 }), false);
  assert.equal(isValidPoint({ lat: 0, lon: -181 }), false);
  assert.equal(isValidPoint({ lat: 'x', lon: 0 }), false);
  assert.equal(isValidPoint({ lat: 10, lon: 10, accuracy: -1 }), false);
  assert.equal(isValidPoint({ lat: 10, lon: 10, time: 'now' }), false);
  assert.equal(isValidPoint(null), false);
  assert.equal(isValidPoint('37,127'), false);
  assert.equal(cleanPoint({ lat: '37.5', lon: '127', accuracy: '5', time: '9' }).lat, 37.5);
  assert.equal(cleanPoint({ lat: 500, lon: 0 }), null);
  assert.equal(cleanPoint(origin).altitude, undefined);
  assert.equal(cleanPoint({ ...origin, altitude: 42 }).altitude, 42);
});

test('createSession stores the start point and starts the trail with it', () => {
  const s = createSession(origin, 12345);
  assert.equal(s.version, SESSION_VERSION);
  assert.equal(s.startedAt, 12345);
  assert.deepEqual(s.start, { lat: origin.lat, lon: origin.lon, accuracy: 8, time: 1000 });
  assert.equal(s.trail.length, 1);
  assert.deepEqual(s.trail[0], s.start);
  // trail point objects are not shared with start (editing one does not change the other)
  s.trail[0].lat = 0;
  assert.notEqual(s.start.lat, 0);
  // Invalid start returns null.
  assert.equal(createSession({ lat: 999, lon: 0 }), null);
  assert.equal(createSession(null), null);
  // No timestamp falls back to the point time or 0.
  assert.equal(createSession({ lat: 1, lon: 2, time: 777 }).startedAt, 777);
  assert.equal(createSession({ lat: 1, lon: 2 }).startedAt, 0);
});

test('normalizeSession cleans broken trail data and rejects sessions without a start', () => {
  assert.equal(normalizeSession(null), null);
  assert.equal(normalizeSession({}), null);
  assert.equal(normalizeSession({ start: { lat: 200, lon: 0 }, trail: [] }), null);
  const s = normalizeSession({
    version: 99,
    startedAt: 'bad',
    start: { lat: '37.5', lon: '127', accuracy: 5, time: 10 },
    trail: [{ lat: 37.5, lon: 127 }, null, { lat: 'nope', lon: 1 }, { lat: 37.5001, lon: 127.0001, accuracy: 9, time: 20 }, 'junk'],
  });
  assert.equal(s.version, SESSION_VERSION);
  assert.equal(s.start.lat, 37.5);
  assert.equal(s.trail.length, 2);
  const noTrail = normalizeSession({ start: { lat: 37.5, lon: 127 } });
  assert.equal(noTrail.trail.length, 1);
  assert.equal(noTrail.trail[0].lat, 37.5);
  const badStarted = normalizeSession({ startedAt: 'x', start: { lat: 1, lon: 2, time: 55 }, trail: [] });
  assert.equal(badStarted.startedAt, 55);
});

test('appendPoint adds points, ignores exact duplicates, replaces accuracy and caps the trail', () => {
  const s0 = createSession(origin, 1000);
  const s1 = appendPoint(s0, north50);
  assert.equal(s1.trail.length, 2);
  assert.equal(s0.trail.length, 1, 'immutable: original unchanged');
  const sameAgain = appendPoint(s1, { ...north50, accuracy: 4, time: 7000 });
  assert.equal(sameAgain.trail.length, 2, 'duplicate position does not add a point');
  assert.equal(sameAgain.trail[1].accuracy, 4);
  assert.equal(sameAgain.trail[1].time, 7000);
  const bad = appendPoint(s1, { lat: 500, lon: 0 });
  assert.equal(bad.trail.length, 2, 'invalid point ignored');
  assert.equal(appendPoint(null, north50), null);
  // Cap: keep the newest points.
  let s = s0;
  for (let i = 1; i <= 12; i += 1) s = appendPoint(s, { lat: origin.lat + i * dLat, lon: origin.lon, time: 1000 + i }, 5);
  assert.equal(s.trail.length, 5);
  assert.equal(s.trail[s.trail.length - 1].time, 1012, 'newest kept');
  assert.equal(s.trail[0].time, 1008, 'oldest dropped');
});

test('sessionStats and trailLength match haversine and bearing', () => {
  const s = createSession(origin, 1000);
  const stats0 = sessionStats(s, origin);
  assert.equal(stats0.hasStart, true);
  assert.equal(stats0.distanceM, 0);
  assert.equal(stats0.points, 1);
  const stats = sessionStats(s, north50);
  assert.ok(Math.abs(stats.distanceM - 50) < 1.5, `distance ~50 m, got ${stats.distanceM}`);
  assert.ok(Math.abs(stats.bearingDeg - 180) < 0.5, `bearing back to start ~180, got ${stats.bearingDeg}`);
  assert.equal(stats.points, 1);
  assert.equal(sessionStats(null, origin).hasStart, false);
  assert.ok(Number.isNaN(sessionStats(s, null).distanceM));
  assert.ok(Number.isNaN(sessionStats(s, { lat: 999, lon: 0 }).distanceM));

  const east = { lat: origin.lat, lon: origin.lon + 30 * dLon };
  const s2 = appendPoint(appendPoint(s, north50, 100), east, 100);
  assert.ok(Math.abs(trailLength(s2) - (50 + haversineMeters(north50, east))) < 0.01);
  assert.equal(trailLength(s), 0);
  assert.equal(trailLength(null), 0);
  const eStats = sessionStats(s2, east);
  assert.ok(Math.abs(eStats.bearingDeg - 270) < 2, `looking from east back to origin is west: ${eStats.bearingDeg}`);
  const direct = bearingDeg(east, origin);
  assert.ok(Math.abs(direct - 270) < 2);
});

test('start accuracy gate constant is 30 m and bad accuracy needs confirmation before saving', () => {
  assert.equal(START_ACCURACY_GATE_M, 30);
  assert.equal(accuracyAcceptable(0), true);
  assert.equal(accuracyAcceptable(10), true);
  assert.equal(accuracyAcceptable(30), true);
  assert.equal(accuracyAcceptable('8'), true);
  assert.equal(accuracyAcceptable(30.1), false);
  assert.equal(accuracyAcceptable(31), false);
  assert.equal(accuracyAcceptable(250), false);
  assert.equal(accuracyAcceptable(null), false);
  assert.equal(accuracyAcceptable(undefined), false);
  assert.equal(accuracyAcceptable(''), false);
  assert.equal(accuracyAcceptable(NaN), false);
  assert.equal(accuracyAcceptable(-1), false);
  assert.equal(accuracyAcceptable(45, 50), true);

  // Good accuracy saves directly and never calls the confirm callback.
  let asked = 0;
  assert.equal(shouldSaveStart(8, () => { asked += 1; return false; }), true);
  assert.equal(asked, 0);
  assert.equal(shouldSaveStart(30, () => { asked += 1; return false; }), true);
  assert.equal(asked, 0);
  // Bad or missing accuracy saves only after the injected confirm returns true.
  assert.equal(shouldSaveStart(45, () => { asked += 1; return false; }), false);
  assert.equal(asked, 1);
  assert.equal(shouldSaveStart(45, () => true), true);
  assert.equal(shouldSaveStart(31, () => false), false);
  assert.equal(shouldSaveStart(null, () => true), true);
  assert.equal(shouldSaveStart(null, () => false), false);
  assert.equal(shouldSaveStart(45), false, 'no confirm callback means do not save');
  let seen = null;
  assert.equal(shouldSaveStart(42, (acc, gate) => { seen = [acc, gate]; return true; }), true);
  assert.deepEqual(seen, [42, 30]);
});

test('shouldAcceptUpdate throttles GPS updates to the chosen interval', () => {
  assert.equal(shouldAcceptUpdate(null, 0, 5), true);
  assert.equal(shouldAcceptUpdate(1000, 5999, 5), false);
  assert.equal(shouldAcceptUpdate(1000, 6000, 5), true);
  assert.equal(shouldAcceptUpdate(1000, 6500, 5), true);
  assert.equal(shouldAcceptUpdate(1000, 1500, 1), false);
  assert.equal(shouldAcceptUpdate(1000, 2000, 1), true);
  assert.equal(shouldAcceptUpdate(1000, 10999, 10), false);
  assert.equal(shouldAcceptUpdate(1000, 11000, 10), true);
  assert.equal(shouldAcceptUpdate(1000, NaN, 5), false);
  assert.equal(shouldAcceptUpdate(1000, 5000, 0), true, 'bad interval treated as 1 s minimum');
});

test('serializeSession / parseSession round trip and reject corrupt text', () => {
  let s = createSession(origin, 1000);
  s = appendPoint(s, north50);
  const text = serializeSession(s);
  assert.equal(typeof text, 'string');
  const back = parseSession(text);
  assert.deepEqual(back, s);
  assert.equal(parseSession('not json'), null);
  assert.equal(parseSession(''), null);
  assert.equal(parseSession(null), null);
  assert.equal(parseSession('{}'), null);
  assert.equal(parseSession(JSON.stringify({ start: { lat: 10, lon: 10 } })).trail.length, 1);
  assert.equal(serializeSession(null), '');
});

test('local storage save / load / clear supports offline revisit restore', () => {
  const storage = memoryStorage();
  const s = appendPoint(createSession(origin, 1000), north50);
  assert.equal(saveStoredSession(storage, s), true);
  assert.ok(storage.map.has(STORAGE_KEY));
  const restored = loadStoredSession(storage);
  assert.deepEqual(restored, s);
  assert.equal(restored.trail.length, 2);
  assert.equal(restored.start.lat, origin.lat);

  // Simulate an offline revisit: a brand new storage-like reader with only the stored text.
  const text = storage.map.get(STORAGE_KEY);
  const revisit = memoryStorage({ [STORAGE_KEY]: text });
  assert.deepEqual(loadStoredSession(revisit).start, s.start);

  // Corrupt or missing data never throws.
  assert.equal(loadStoredSession(memoryStorage({ [STORAGE_KEY]: '{broken' })), null);
  assert.equal(loadStoredSession(memoryStorage()), null);
  assert.equal(loadStoredSession(null), null);
  const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('quota'); }, removeItem() { throw new Error('no'); } };
  assert.equal(loadStoredSession(throwing), null);
  assert.equal(saveStoredSession(throwing, s), false);
  assert.equal(clearStoredSession(throwing), false);

  assert.equal(clearStoredSession(storage), true);
  assert.equal(loadStoredSession(storage), null);
  assert.equal(saveStoredSession(storage, null), false);
});
