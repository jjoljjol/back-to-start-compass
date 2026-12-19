// Pure session state for the back-to-start compass: start point, trail, storage shape.
// No DOM, no timers, no network. Callers pass timestamps in.

import { haversineMeters, bearingDeg } from './geo-core.js';

export const STORAGE_KEY = 'back-to-start-compass:session';
export const STORAGE_SETTINGS_KEY = 'back-to-start-compass:settings';
export const SESSION_VERSION = 1;
export const MAX_TRAIL_POINTS = 5000;
/** Start-point accuracy gate in meters. A fix worse than this needs an explicit confirmation. */
export const START_ACCURACY_GATE_M = 30;

/** True when a GPS accuracy value (meters) is safe to save as the start point without a warning. */
export function accuracyAcceptable(accuracy, gateM = START_ACCURACY_GATE_M) {
  if (accuracy == null || accuracy === '') return false;
  const m = Number(accuracy);
  if (!Number.isFinite(m) || m < 0) return false;
  return m <= gateM;
}

/**
 * Decide whether to save a start point with this accuracy.
 * Good accuracy saves directly. Bad or missing accuracy calls confirmFn(accuracy, gateM)
 * and saves only when it returns true. confirmFn is injected for tests.
 */
export function shouldSaveStart(accuracy, confirmFn, gateM = START_ACCURACY_GATE_M) {
  if (accuracyAcceptable(accuracy, gateM)) return true;
  if (typeof confirmFn !== 'function') return false;
  return Boolean(confirmFn(Number(accuracy), gateM));
}

export function isValidPoint(p) {
  if (!p || typeof p !== 'object') return false;
  const lat = Number(p.lat);
  const lon = Number(p.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return false;
  if (p.accuracy != null && (!Number.isFinite(Number(p.accuracy)) || Number(p.accuracy) < 0)) return false;
  if (p.time != null && !Number.isFinite(Number(p.time))) return false;
  return true;
}

export function cleanPoint(p) {
  if (!isValidPoint(p)) return null;
  const out = {
    lat: Number(p.lat),
    lon: Number(p.lon),
    accuracy: p.accuracy == null ? null : Number(p.accuracy),
    time: p.time == null ? 0 : Number(p.time),
  };
  if (p.altitude != null && Number.isFinite(Number(p.altitude))) out.altitude = Number(p.altitude);
  return out;
}

/** Create a new session with the start point as the first trail point. */
export function createSession(start, startedAt = null) {
  const pt = cleanPoint(start);
  if (!pt) return null;
  const stamp = startedAt == null || !Number.isFinite(Number(startedAt)) ? (pt.time || 0) : Number(startedAt);
  return {
    version: SESSION_VERSION,
    startedAt: stamp,
    start: { ...pt },
    trail: [{ ...pt }],
  };
}

/** Validate and clean a stored/parsed session object. Returns null when unusable. */
export function normalizeSession(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const start = cleanPoint(raw.start);
  if (!start) return null;
  const trailIn = Array.isArray(raw.trail) ? raw.trail : [];
  const trail = trailIn.map(cleanPoint).filter(Boolean);
  if (!trail.length) trail.push({ ...start });
  const trimmed = trail.length > MAX_TRAIL_POINTS ? trail.slice(trail.length - MAX_TRAIL_POINTS) : trail;
  return {
    version: SESSION_VERSION,
    startedAt: Number.isFinite(Number(raw.startedAt)) ? Number(raw.startedAt) : (start.time || 0),
    start,
    trail: trimmed,
  };
}

/** Append a point to the trail. Exact duplicates of the last point are ignored. */
export function appendPoint(session, point, maxPoints = MAX_TRAIL_POINTS) {
  const s = normalizeSession(session);
  const pt = cleanPoint(point);
  if (!s) return null;
  if (!pt) return s;
  const last = s.trail[s.trail.length - 1];
  if (last && last.lat === pt.lat && last.lon === pt.lon) {
    const copy = { trail: s.trail.slice() };
    copy.trail[copy.trail.length - 1] = { ...last, accuracy: pt.accuracy, time: pt.time };
    return { ...s, trail: copy.trail };
  }
  const trail = [...s.trail, pt];
  const cap = Math.max(2, Number(maxPoints) || MAX_TRAIL_POINTS);
  return { ...s, trail: trail.length > cap ? trail.slice(trail.length - cap) : trail };
}

/** Live numbers for the HUD: distance + initial bearing from the current point back to the start. */
export function sessionStats(session, current) {
  const s = normalizeSession(session);
  if (!s) return { hasStart: false, distanceM: NaN, bearingDeg: NaN, points: 0 };
  if (!isValidPoint(current)) {
    return { hasStart: true, distanceM: NaN, bearingDeg: NaN, points: s.trail.length };
  }
  return {
    hasStart: true,
    distanceM: haversineMeters(current, s.start),
    bearingDeg: bearingDeg(current, s.start),
    points: s.trail.length,
  };
}

/** Total walked path length of the trail in meters. */
export function trailLength(session) {
  const s = normalizeSession(session);
  if (!s || s.trail.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < s.trail.length; i += 1) sum += haversineMeters(s.trail[i - 1], s.trail[i]);
  return sum;
}

/** Throttle decision for incoming GPS updates: accept the first, then one per intervalSec. */
export function shouldAcceptUpdate(lastAcceptedMs, nowMs, intervalSec) {
  const interval = Math.max(1, Number(intervalSec) || 1) * 1000;
  const last = lastAcceptedMs == null || lastAcceptedMs === '' ? NaN : Number(lastAcceptedMs);
  const now = nowMs == null || nowMs === '' ? NaN : Number(nowMs);
  if (!Number.isFinite(last)) return Number.isFinite(now) || nowMs == null;
  if (!Number.isFinite(now)) return false;
  return now - last >= interval;
}

export function serializeSession(session) {
  const s = normalizeSession(session);
  if (!s) return '';
  return JSON.stringify(s);
}

/** Parse a JSON string into a clean session, or null. Never throws. */
export function parseSession(text) {
  if (!text) return null;
  try {
    return normalizeSession(JSON.parse(String(text)));
  } catch {
    return null;
  }
}

/** Read a restored session from a storage-like object (e.g. localStorage). Never throws. */
export function loadStoredSession(storage) {
  try {
    if (!storage || typeof storage.getItem !== 'function') return null;
    return parseSession(storage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Save a session into a storage-like object. Returns true on success. */
export function saveStoredSession(storage, session) {
  try {
    if (!storage || typeof storage.setItem !== 'function') return false;
    const text = serializeSession(session);
    if (!text) return false;
    storage.setItem(STORAGE_KEY, text);
    return true;
  } catch {
    return false;
  }
}

/** Remove the stored session. Returns true on success. */
export function clearStoredSession(storage) {
  try {
    if (!storage || typeof storage.removeItem !== 'function') return false;
    storage.removeItem(STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}
