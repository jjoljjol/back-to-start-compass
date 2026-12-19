import { BRAND, formatPageTitle } from './app-core.js';
import {
  normalizeDeg, formatDistance, formatAccuracy, signalFromAccuracy, formatDuration,
  normalizeIntervalSec, chooseHeading, arrowRotation, projectTrail, drawMinimap,
} from './geo-core.js';
import {
  STORAGE_KEY, STORAGE_SETTINGS_KEY, createSession, appendPoint, sessionStats,
  shouldAcceptUpdate, loadStoredSession, saveStoredSession, clearStoredSession,
} from './compass-core.js';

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
let headingPermissionNeeded = false;
let hudFrame = false;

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
  let heading = null;
  let absolute = false;
  if (typeof ev.webkitCompassHeading === 'number' && Number.isFinite(ev.webkitCompassHeading) && ev.webkitCompassHeading >= 0) {
    heading = ev.webkitCompassHeading;
    absolute = true;
  } else if (ev.alpha != null && Number.isFinite(ev.alpha)) {
    heading = normalizeDeg(360 - ev.alpha);
    absolute = ev.type === 'deviceorientationabsolute' || ev.absolute === true;
  }
  if (heading === null) return;
  deviceHeading = normalizeDeg(heading);
  headingAbsolute = absolute;
  sensorActive = true;
  scheduleHud();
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

  const chosen = chooseHeading({
    deviceHeading: sensorActive ? deviceHeading : null,
    gpsHeading: lastPosHeading,
    speed: lastSpeed,
  });
  let rotation = 0;
  if (Number.isFinite(stats.bearingDeg)) rotation = arrowRotation(stats.bearingDeg, chosen.heading);
  const arrow = $('arrow');
  arrow.style.transform = `rotate(${rotation.toFixed(1)}deg)`;
  arrow.setAttribute('aria-label', Number.isFinite(stats.bearingDeg)
    ? `Arrow pointing to your start point, turn ${Math.round(arrowRotation(stats.bearingDeg, chosen.heading))} degrees clockwise from the top`
    : 'Arrow pointing to your start point');

  if (chosen.source === 'sensor') {
    $('heading-source').textContent = headingAbsolute
      ? 'Heading: compass sensor (true north)'
      : 'Heading: compass sensor (relative — move the phone in a figure-8 to calibrate)';
    $('heading-fallback').hidden = true;
  } else if (chosen.source === 'gps') {
    $('heading-source').textContent = 'Heading: GPS direction of travel';
    $('heading-fallback').hidden = true;
  } else {
    $('heading-source').textContent = headingPermissionNeeded
      ? 'Heading: no compass yet — tap “Allow compass (motion) access”.'
      : 'Heading: no compass reading yet — the arrow uses true north (north is up).';
    $('heading-fallback').hidden = false;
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
$('clear-btn').addEventListener('click', () => { clearAll(); });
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
