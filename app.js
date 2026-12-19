import { BRAND, formatPageTitle } from './app-core.js';
import {
  formatDistance, formatAccuracy, signalFromAccuracy, formatDuration,
  normalizeIntervalSec, parseOrientationHeading, isRelativeOrientation,
  normalizeDeclination, formatDeclination, resolveArrow, projectTrail, drawMinimap,
} from './geo-core.js';
import {
  STORAGE_KEY, STORAGE_SETTINGS_KEY, createSession, appendPoint, sessionStats,
  shouldAcceptUpdate, loadStoredSession, saveStoredSession, clearStoredSession,
  shouldSaveStart,
} from './compass-core.js';
import { detectLang, t } from './i18n.js';

// Session data is stored in localStorage under "back-to-start-compass:session" (STORAGE_KEY).
// Nothing here uses the network: no fetch, no XHR, no beacons. Location stays on the device.

const SIGNAL_TEXT = { good: 'GPS: strong', fair: 'GPS: fair', poor: 'GPS: weak', unknown: 'GPS: —' };
const GEO_OPTIONS = { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 };

function $(id) { return document.getElementById(id); }

let session = null;
let current = null;
let watchId = null;
let tracking = false;
let restored = false;
let intervalSec = 5;
let lastAcceptedMs = null;
let lastFixAt = 0;
let lastPosHeading = null;
let lastSpeed = null;

let deviceHeading = null;
let headingAbsolute = false;
let sensorActive = false;
let sensorAttached = false;
let relativeSensorOnly = false;
let headingPermissionNeeded = false;
let hudFrame = false;
let declinationDeg = null;
let uiLang = 'en';

let wakeLock = null;
let wakeSupported = false;
let wakeDenied = false;
let battery = null;

function readSettings() {
  try {
    const raw = window.localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return {};
    const v = JSON.parse(raw);
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

function saveSettings() {
  try {
    window.localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify({ intervalSec }));
  } catch {
    /* storage may be blocked; the app still works for this visit */
  }
}

function showError(text) {
  const box = $('error-box');
  box.textContent = text;
  box.hidden = !text;
}

function setStatus(text) {
  $('status').textContent = text;
}

function geolocationAvailable() {
  return typeof navigator !== 'undefined' && 'geolocation' in navigator && navigator.geolocation;
}

function checkSecure() {
  return window.isSecureContext !== false;
}

function geoErrorMessage(err) {
  const code = err && err.code;
  if (code === 1) {
    return 'Location permission was denied. Allow location access for this site in your browser settings, then tap START again.';
  }
  if (code === 2) {
    return 'No GPS fix. Move outdoors or near a window, wait a moment, and try again. Indoors the accuracy drops or no fix arrives.';
  }
  if (code === 3) {
    return 'GPS took too long to answer. Move to open sky and try again.';
  }
  return 'GPS is not available right now. Check that location is turned on and try again.';
}

/* ---------- wake lock ---------- */

function updateWakeUI() {
  const el = $('wakelock');
  if (wakeLock) el.textContent = 'Kept on (Wake Lock)';
  else if (wakeDenied) el.textContent = 'Wake Lock denied';
  else if (!wakeSupported) el.textContent = 'Not supported';
  else if (tracking) el.textContent = 'Not active';
  else el.textContent = '—';
  $('wake-note').textContent = !wakeSupported
    ? 'Wake Lock is not supported on this browser, so the screen may turn off and pause GPS. Keep the screen on by hand.'
    : 'Wake Lock keeps the screen on where the browser supports it. The browser releases it when you switch apps.';
}

async function requestWakeLock() {
  wakeSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator && navigator.wakeLock;
  if (!wakeSupported || wakeLock) { updateWakeUI(); return; }
  try {
    const lock = await navigator.wakeLock.request('screen');
    wakeLock = lock;
    wakeDenied = false;
    lock.addEventListener('release', () => {
      if (wakeLock === lock) wakeLock = null;
      updateWakeUI();
    });
  } catch {
    wakeLock = null;
    wakeDenied = true;
  }
  updateWakeUI();
}

async function releaseWakeLock() {
  const lock = wakeLock;
  wakeLock = null;
  if (lock) {
    try { await lock.release(); } catch { /* already released */ }
  }
  updateWakeUI();
}

/* ---------- battery ---------- */

async function setupBattery() {
  if (typeof navigator === 'undefined' || typeof navigator.getBattery !== 'function') {
    $('battery-item').hidden = true;
    return;
  }
  try {
    battery = await navigator.getBattery();
    $('battery-item').hidden = false;
    const render = () => {
      const pct = Math.round(battery.level * 100);
      $('battery').textContent = `${pct}%${battery.charging ? ' (charging)' : ''}`;
    };
    render();
    battery.addEventListener('levelchange', render);
    battery.addEventListener('chargingchange', render);
  } catch {
    $('battery-item').hidden = true;
  }
}

/* ---------- heading sensor ---------- */

function onOrientation(ev) {
  const parsed = parseOrientationHeading(ev);
  if (!parsed) {
    // Relative alpha readings are not absolute directions. Never use them as a heading.
    if (isRelativeOrientation(ev)) {
      relativeSensorOnly = true;
      scheduleHud();
    }
    return;
  }
  deviceHeading = parsed.heading;
  headingAbsolute = true;
  sensorActive = true;
  relativeSensorOnly = false;
  scheduleHud();
}

/** Magnetic declination from the GPS fix when the device/browser provides it; else null. */
function readDeclination(coords) {
  const d = coords ? normalizeDeclination(coords.declination) : null;
  return d == null ? declinationDeg : d;
}

function attachOrientation() {
  if (sensorAttached) return;
  sensorAttached = true;
  window.addEventListener('deviceorientationabsolute', onOrientation);
  window.addEventListener('deviceorientation', onOrientation);
}

function setupHeading() {
  if (typeof window.DeviceOrientationEvent === 'undefined') {
    headingPermissionNeeded = false;
    sensorActive = false;
    $('heading-permission-btn').hidden = true;
    return;
  }
  if (typeof window.DeviceOrientationEvent.requestPermission === 'function') {
    headingPermissionNeeded = true;
    $('heading-permission-btn').hidden = false;
  } else {
    attachOrientation();
    headingPermissionNeeded = false;
    $('heading-permission-btn').hidden = true;
  }
}

async function askHeadingPermission() {
  showError('');
  try {
    const result = await window.DeviceOrientationEvent.requestPermission();
    if (result === 'granted') {
      attachOrientation();
      $('heading-permission-btn').hidden = true;
      headingPermissionNeeded = false;
      setStatus('Compass access allowed. The arrow now turns with your phone.');
    } else {
      showError('Compass permission was denied. The app still shows distance and a north-up arrow. You can allow motion access in your browser settings and reload.');
    }
  } catch {
    showError('Compass permission could not be requested on this browser. The app still shows distance and a north-up arrow.');
  }
}

/* ---------- HUD rendering ---------- */

function scheduleHud() {
  if (hudFrame) return;
  hudFrame = true;
  const run = () => { hudFrame = false; renderHud(); };
  if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(run);
  else window.setTimeout(run, 60);
}

function updateButtons() {
  $('start-btn').hidden = Boolean(session);
  $('resume-btn').hidden = !(session && !tracking);
  $('clear-btn').hidden = !session;
}

function renderHud() {
  const hud = $('hud');
  if (!session) { hud.hidden = true; return; }
  hud.hidden = false;

  const stats = sessionStats(session, current);
  $('distance').textContent = Number.isFinite(stats.distanceM) ? formatDistance(stats.distanceM) : '—';
  $('accuracy').textContent = current ? formatAccuracy(current.accuracy) : '—';

  const sig = signalFromAccuracy(current ? current.accuracy : null);
  const sigEl = $('signal');
  sigEl.className = `signal ${sig}`;
  $('signal-text').textContent = SIGNAL_TEXT[sig] || 'GPS: —';

  // Only an absolute sensor heading is accepted. Sensor north is magnetic; GPS bearing is true north.
  const sensorHeading = sensorActive && headingAbsolute && deviceHeading != null ? deviceHeading : null;
  const resolved = resolveArrow({
    targetTrueDeg: stats.bearingDeg,
    sensorHeadingMagneticDeg: sensorHeading,
    gpsHeadingTrueDeg: lastPosHeading,
    speed: lastSpeed,
    declinationDeg,
  });
  const rotation = Number.isFinite(stats.bearingDeg) ? resolved.rotation : 0;
  const arrow = $('arrow');
  arrow.style.transform = `rotate(${rotation.toFixed(1)}deg)`;
  arrow.setAttribute('aria-label', Number.isFinite(stats.bearingDeg)
    ? `Arrow pointing to your start point, turn ${Math.round(resolved.rotation)} degrees clockwise from the top`
    : 'Arrow pointing to your start point');

  const sourceEl = $('heading-source');
  const northEl = $('north-reference');
  const declEl = $('declination-note');
  const fallbackEl = $('heading-fallback');
  const declText = formatDeclination(declinationDeg);
  if (resolved.source === 'sensor') {
    if (resolved.declinationApplied) {
      sourceEl.textContent = 'Heading: compass sensor (absolute heading) · North reference: true north';
      northEl.textContent = `North reference: true north (magnetic declination ${declText} applied to the compass sensor).`;
      declEl.hidden = true;
    } else {
      sourceEl.textContent = 'Heading: compass sensor (absolute heading, magnetic north) · North reference: magnetic north';
      northEl.textContent = 'North reference: magnetic north from the compass sensor (declination not applied).';
      declEl.textContent = 'Declination not applied: this device did not provide magnetic declination, so the compass sensor shows magnetic north while the start bearing uses true north. The arrow can be off by the local declination.';
      declEl.hidden = false;
    }
    fallbackEl.hidden = true;
  } else if (resolved.source === 'gps') {
    sourceEl.textContent = 'Heading: GPS direction of travel · North reference: true north';
    northEl.textContent = 'North reference: true north (GPS direction of travel).';
    declEl.hidden = true;
    fallbackEl.hidden = true;
  } else {
    sourceEl.textContent = headingPermissionNeeded
      ? 'Heading: no compass yet — tap “Allow compass (motion) access”. Direction sensor is not reliable until an absolute heading is available.'
      : 'Heading: direction sensor not reliable on this device (no absolute heading) — no sensor heading is used.';
    northEl.textContent = 'North reference: true north (north is up).';
    if (relativeSensorOnly) {
      declEl.textContent = 'This device gave only a relative orientation reading (alpha without an absolute flag). Relative readings are not used because they cannot give a reliable absolute direction. Walk faster than a slow stroll for a GPS direction of travel.';
      declEl.hidden = false;
    } else {
      declEl.hidden = true;
    }
    fallbackEl.hidden = false;
  }

  const pts = session.trail.length;
  $('trail-count').textContent = `${pts} point${pts === 1 ? '' : 's'}`;
  updateWakeUI();
  drawMap();
}

function updateClock() {
  if (!session) return;
  const seconds = session.startedAt ? (Date.now() - session.startedAt) / 1000 : 0;
  $('elapsed').textContent = formatDuration(seconds);
  if (lastFixAt) {
    const age = Math.max(0, Math.round((Date.now() - lastFixAt) / 1000));
    $('last-fix').textContent = age <= 1 ? 'now' : `${age} s ago`;
  } else {
    $('last-fix').textContent = tracking ? 'waiting…' : '—';
  }
}

function drawMap() {
  if (!session) return;
  const canvas = $('minimap');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const cssW = Math.max(200, Math.round(canvas.clientWidth || 320));
  const cssH = Math.max(180, Math.round(canvas.clientHeight || 240));
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const view = projectTrail(session.trail, session.start, { width: cssW, height: cssH, padding: 22 });
  drawMinimap(ctx, view);
}

/* ---------- session lifecycle ---------- */

function stopWatch() {
  if (watchId !== null && geolocationAvailable()) {
    try { navigator.geolocation.clearWatch(watchId); } catch { /* ignore */ }
  }
  watchId = null;
  tracking = false;
}

function applyRestored(s) {
  session = s;
  restored = true;
  current = null;
  lastAcceptedMs = null;
  lastFixAt = 0;
  updateButtons();
  renderHud();
  updateClock();
  setStatus('Saved start point restored from this device. Tap “Resume tracking” to use GPS again, or “Clear start point” to delete it.');
}

function onPosition(pos) {
  if (!session) return;
  const now = Date.now();
  if (!shouldAcceptUpdate(lastAcceptedMs, now, intervalSec)) return;
  lastAcceptedMs = now;
  lastFixAt = now;
  const c = pos.coords;
  declinationDeg = readDeclination(c);
  if (pos.coords.heading != null && Number.isFinite(pos.coords.heading)) lastPosHeading = pos.coords.heading;
  lastSpeed = pos.coords.speed != null && Number.isFinite(pos.coords.speed) ? pos.coords.speed : null;
  const point = {
    lat: c.latitude,
    lon: c.longitude,
    accuracy: c.accuracy,
    altitude: c.altitude,
    time: pos.timestamp || now,
  };
  current = { lat: point.lat, lon: point.lon, accuracy: point.accuracy, time: point.time };
  session = appendPoint(session, point) || session;
  saveStoredSession(window.localStorage, session);
  renderHud();
  updateClock();
  setStatus('Tracking. Keep this page open and the screen on.');
}

function onPositionError(err) {
  if (err && err.code === 1) {
    stopWatch();
    updateButtons();
    setStatus('Tracking stopped: location permission was denied.');
  }
  showError(geoErrorMessage(err));
}

function startWatch() {
  if (!geolocationAvailable()) {
    showError('This browser cannot read GPS location. Open the site over HTTPS in a modern browser with location support.');
    return;
  }
  if (!checkSecure()) {
    showError('Location needs a secure page. Open this page over HTTPS so the browser allows GPS.');
    return;
  }
  stopWatch();
  showError('');
  watchId = navigator.geolocation.watchPosition(onPosition, onPositionError, {
    ...GEO_OPTIONS,
    maximumAge: intervalSec * 1000,
  });
  tracking = true;
  updateButtons();
  requestWakeLock();
  setStatus('Tracking. Keep this page open and the screen on.');
  window.setTimeout(() => {
    if (tracking && !lastFixAt) setStatus('Waiting for a GPS fix… move outdoors or near a window.');
  }, 12000);
}

async function beginNewStart() {
  showError('');
  if (!geolocationAvailable()) {
    showError('This browser cannot read GPS location. Open the site over HTTPS in a modern browser with location support.');
    return;
  }
  if (!checkSecure()) {
    showError('Location needs a secure page. Open this page over HTTPS so the browser allows GPS.');
    return;
  }
  stopWatch();
  setStatus('Getting a high-accuracy start point… stand still outdoors.');
  $('start-btn').disabled = true;
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      $('start-btn').disabled = false;
      const c = pos.coords;
      declinationDeg = readDeclination(c);
      const accuracyM = c.accuracy == null || !Number.isFinite(Number(c.accuracy)) ? NaN : Number(c.accuracy);
      const allowSave = shouldSaveStart(accuracyM, (acc, gate) => window.confirm(
        t('start.accuracyConfirm', uiLang, {
          accuracy: Number.isFinite(acc) ? Math.round(acc) : '?',
          gate,
        }),
      ));
      if (!allowSave) {
        setStatus('Start point not saved because GPS accuracy was worse than the limit. Wait for a better fix and tap START again.');
        return;
      }
      const now = Date.now();
      const startPoint = {
        lat: c.latitude,
        lon: c.longitude,
        accuracy: c.accuracy,
        altitude: c.altitude,
        time: pos.timestamp || now,
      };
      const next = createSession(startPoint, now);
      if (!next) {
        showError('The GPS fix looked invalid. Wait a moment and tap START again.');
        setStatus('No valid start point yet. Tap START again.');
        return;
      }
      session = next;
      current = { lat: startPoint.lat, lon: startPoint.lon, accuracy: startPoint.accuracy, time: startPoint.time };
      restored = false;
      lastAcceptedMs = now;
      lastFixAt = now;
      saveStoredSession(window.localStorage, session);
      renderHud();
      updateClock();
      startWatch();
    },
    (err) => {
      $('start-btn').disabled = false;
      showError(geoErrorMessage(err));
      setStatus('No start point saved. Fix the problem above and tap START again.');
    },
    GEO_OPTIONS,
  );
}

function clearAll() {
  stopWatch();
  releaseWakeLock();
  clearStoredSession(window.localStorage);
  session = null;
  current = null;
  restored = false;
  lastAcceptedMs = null;
  lastFixAt = 0;
  lastPosHeading = null;
  lastSpeed = null;
  showError('');
  updateButtons();
  renderHud();
  updateClock();
  $('last-fix').textContent = '—';
  setStatus('Cleared the saved start point and trail from this device. Tap START to save a new start point.');
}

/* ---------- events ---------- */

$('start-btn').addEventListener('click', () => { beginNewStart(); });
$('resume-btn').addEventListener('click', () => { startWatch(); });
$('clear-btn').addEventListener('click', () => {
  if (!window.confirm(t('clear.confirm', uiLang))) return;
  clearAll();
});
$('heading-permission-btn').addEventListener('click', () => { askHeadingPermission(); });

$('interval-select').addEventListener('change', (ev) => {
  intervalSec = normalizeIntervalSec(ev.target.value);
  ev.target.value = String(intervalSec);
  saveSettings();
  if (tracking && session) {
    startWatch();
    setStatus(`GPS interval set to ${intervalSec} s. Tracking continues.`);
  }
});

window.addEventListener('resize', () => { if (session) drawMap(); });

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (tracking && session) requestWakeLock();
    if (session) renderHud();
  }
});

window.addEventListener('pagehide', () => { stopWatch(); });

/* ---------- start ---------- */

function init() {
  uiLang = detectLang(typeof navigator !== 'undefined' ? navigator.language : 'en');
  document.title = formatPageTitle(document.body.dataset.appTitle || document.title);
  for (const el of document.querySelectorAll('[data-brand]')) el.textContent = BRAND;

  const settings = readSettings();
  intervalSec = normalizeIntervalSec(settings.intervalSec);
  $('interval-select').value = String(intervalSec);
  wakeSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator && Boolean(navigator.wakeLock);

  setupHeading();
  setupBattery();
  updateButtons();
  updateWakeUI();
  window.setInterval(updateClock, 1000);

  if (!geolocationAvailable()) {
    showError('This browser cannot read GPS location. Open the site over HTTPS in a modern browser with location support.');
    $('start-btn').disabled = true;
    setStatus('GPS is not supported here.');
    return;
  }
  if (!checkSecure()) {
    showError('Location needs a secure page. Open this page over HTTPS so the browser allows GPS.');
  }

  const saved = loadStoredSession(window.localStorage);
  if (saved) {
    applyRestored(saved);
  } else {
    setStatus('Tap START where you are now. Allow location when the browser asks.');
  }
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

init();
