// Pure geo + heading + mini-map math. No DOM, no clock, no random.

export const EARTH_RADIUS_M = 6371000;
export const INTERVALS = Object.freeze([1, 5, 10]);
export const DEFAULT_INTERVAL_SEC = 5;
export const MIN_HEADING_SPEED_MPS = 0.6;

export function toRad(deg) {
  return (deg * Math.PI) / 180;
}

export function toDeg(rad) {
  return (rad * 180) / Math.PI;
}

/** Normalize any angle to [0, 360). */
export function normalizeDeg(deg) {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 0;
  return ((n % 360) + 360) % 360;
}

/** Great-circle distance in meters between two {lat, lon} points (haversine). */
export function haversineMeters(a, b) {
  if (!a || !b) return NaN;
  const lat1 = Number(a.lat);
  const lon1 = Number(a.lon);
  const lat2 = Number(b.lat);
  const lon2 = Number(b.lon);
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return NaN;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const s1 = Math.sin(dLat / 2);
  const s2 = Math.sin(dLon / 2);
  const h = s1 * s1 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * s2 * s2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(Math.max(0, h))));
}

/** Initial bearing from `from` to `to` in degrees clockwise from true north (0..360). */
export function bearingDeg(from, to) {
  if (!from || !to) return NaN;
  const lat1 = Number(from.lat);
  const lon1 = Number(from.lon);
  const lat2 = Number(to.lat);
  const lon2 = Number(to.lon);
  if (![lat1, lon1, lat2, lon2].every(Number.isFinite)) return NaN;
  const p1 = toRad(lat1);
  const p2 = toRad(lat2);
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dLon);
  if (x === 0 && y === 0) return 0;
  return normalizeDeg(toDeg(Math.atan2(y, x)));
}

/** Signed difference target - heading in (-180, 180]. Positive = turn clockwise (to the right). */
export function headingDelta(targetDeg, headingDeg) {
  const d = normalizeDeg(Number(targetDeg) - Number(headingDeg));
  return d > 180 ? d - 360 : d;
}

/**
 * Arrow rotation in degrees clockwise from screen top.
 * With a compass heading, the arrow turns relative to where the device points.
 * Without one, the arrow shows the true bearing (north is up).
 */
export function arrowRotation(targetDeg, headingDeg) {
  const target = normalizeDeg(targetDeg);
  if (headingDeg == null || !Number.isFinite(Number(headingDeg))) return target;
  return normalizeDeg(target - Number(headingDeg));
}

export function formatDistance(meters) {
  if (meters == null || meters === '') return '—';
  const m = Number(meters);
  if (!Number.isFinite(m) || m < 0) return '—';
  if (m < 1000) return `${Math.round(m)} m`;
  if (m < 10000) return `${(m / 1000).toFixed(2)} km`;
  return `${(m / 1000).toFixed(1)} km`;
}

export function formatAccuracy(meters) {
  if (meters == null || meters === '') return '—';
  const m = Number(meters);
  if (!Number.isFinite(m) || m < 0) return '—';
  return `±${Math.round(m)} m`;
}

/** Signal quality from GPS accuracy in meters: good <= 10 m, fair <= 30 m, else poor. */
export function signalFromAccuracy(meters) {
  if (meters == null || meters === '') return 'unknown';
  const m = Number(meters);
  if (!Number.isFinite(m) || m < 0) return 'unknown';
  if (m <= 10) return 'good';
  if (m <= 30) return 'fair';
  return 'poor';
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(r).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function normalizeIntervalSec(value) {
  const n = Number(value);
  return INTERVALS.includes(n) ? n : DEFAULT_INTERVAL_SEC;
}

/**
 * Pick the heading to show.
 * 1) Device orientation sensor (absolute heading, degrees clockwise from north).
 * 2) GPS course over ground when moving fast enough (walking or faster).
 * 3) None -> caller shows a fallback message.
 */
export function chooseHeading({ deviceHeading = null, gpsHeading = null, speed = null } = {}) {
  if (deviceHeading != null && Number.isFinite(Number(deviceHeading))) {
    return { heading: normalizeDeg(deviceHeading), source: 'sensor' };
  }
  const g = gpsHeading == null ? NaN : Number(gpsHeading);
  const v = speed == null ? null : Number(speed);
  const moving = v == null || !Number.isFinite(v) ? gpsHeading != null : v >= MIN_HEADING_SPEED_MPS;
  if (Number.isFinite(g) && moving) return { heading: normalizeDeg(g), source: 'gps' };
  return { heading: null, source: 'none' };
}

/**
 * Convert lat/lon points to local flat meters around the origin (x east, y north),
 * then fit them into a width x height viewport with y flipped for canvas.
 */
export function projectTrail(points, origin, { width = 300, height = 200, padding = 20, minSpanM = 20 } = {}) {
  const oLat = Number(origin && origin.lat);
  const oLon = Number(origin && origin.lon);
  const safeLat = Number.isFinite(oLat) ? oLat : 0;
  const safeLon = Number.isFinite(oLon) ? oLon : 0;
  const cosLat = Math.cos(toRad(safeLat));
  const list = (Array.isArray(points) ? points : []).filter((p) => p && Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lon)));
  const local = list.map((p) => ({
    x: toRad(Number(p.lon) - safeLon) * EARTH_RADIUS_M * cosLat,
    y: toRad(Number(p.lat) - safeLat) * EARTH_RADIUS_M,
  }));
  // Bounds always include the origin (0, 0) so the start marker stays in view.
  let minX = 0; let maxX = 0; let minY = 0; let maxY = 0;
  for (const p of local) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const spanX = Math.max(maxX - minX, minSpanM);
  const spanY = Math.max(maxY - minY, minSpanM);
  const span = Math.max(spanX, spanY);
  const inner = Math.max(1, Math.min(width, height) - padding * 2);
  const scale = inner / span;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const toPx = (x, y) => ({ x: width / 2 + (x - cx) * scale, y: height / 2 - (y - cy) * scale });
  const originPx = toPx(0, 0);
  const trail = local.map((p) => toPx(p.x, p.y));
  const current = trail.length ? { ...trail[trail.length - 1] } : { ...originPx };
  return {
    width,
    height,
    scale,
    metersPerPixel: scale > 0 ? 1 / scale : Infinity,
    origin: originPx,
    start: originPx,
    current,
    trail: trail.length ? trail : [originPx],
    spanM: span,
  };
}

const NICE_SCALES = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];

/** Pick a round scale-bar length in meters that fits in maxPx pixels. */
export function scaleBarMeters(metersPerPixel, maxPx = 90) {
  const mpp = Number(metersPerPixel);
  if (!Number.isFinite(mpp) || mpp <= 0) return { meters: 10, px: Math.min(maxPx, 90) };
  const maxMeters = mpp * maxPx;
  let best = NICE_SCALES[0];
  for (const v of NICE_SCALES) {
    if (v <= maxMeters) best = v;
  }
  return { meters: best, px: best / mpp };
}

/**
 * Draw the mini-map into a 2D canvas context. North is always up.
 * ctx only needs standard CanvasRenderingContext2D methods, so tests can pass a recorder.
 */
export function drawMinimap(ctx, view, opts = {}) {
  const W = view.width;
  const H = view.height;
  const bg = opts.bg || '#f8fafc';
  const trailColor = opts.trailColor || '#16a34a';
  const startColor = opts.startColor || '#15803d';
  const curColor = opts.curColor || '#2563eb';
  const ink = opts.ink || '#0f172a';

  ctx.save();
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Faint center rings for orientation.
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 1;
  for (const r of [0.18, 0.36]) {
    ctx.beginPath();
    ctx.arc(view.start.x, view.start.y, Math.min(W, H) * r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Trail line.
  if (view.trail.length > 1) {
    ctx.strokeStyle = trailColor;
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(view.trail[0].x, view.trail[0].y);
    for (let i = 1; i < view.trail.length; i += 1) ctx.lineTo(view.trail[i].x, view.trail[i].y);
    ctx.stroke();
  }

  // Start marker (green dot with white ring + S label).
  ctx.beginPath();
  ctx.arc(view.start.x, view.start.y, 10, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(view.start.x, view.start.y, 7, 0, Math.PI * 2);
  ctx.fillStyle = startColor;
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (typeof ctx.fillText === 'function') ctx.fillText('S', view.start.x, view.start.y + 0.5);

  // Current position marker (blue dot with white ring).
  ctx.beginPath();
  ctx.arc(view.current.x, view.current.y, 9, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(view.current.x, view.current.y, 6, 0, Math.PI * 2);
  ctx.fillStyle = curColor;
  ctx.fill();

  // North arrow, top-right.
  const nx = W - 22;
  const ny = 26;
  ctx.strokeStyle = ink;
  ctx.fillStyle = ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(nx, ny + 12);
  ctx.lineTo(nx, ny - 10);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(nx, ny - 16);
  ctx.lineTo(nx - 6, ny - 6);
  ctx.lineTo(nx + 6, ny - 6);
  ctx.closePath();
  ctx.fill();
  ctx.font = 'bold 11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  if (typeof ctx.fillText === 'function') ctx.fillText('N', nx, ny + 26);

  // Scale bar, bottom-left.
  const bar = scaleBarMeters(view.metersPerPixel, Math.min(90, W * 0.35));
  const bx = 14;
  const by = H - 16;
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(bx, by);
  ctx.lineTo(bx + bar.px, by);
  ctx.moveTo(bx, by - 4);
  ctx.lineTo(bx, by + 4);
  ctx.moveTo(bx + bar.px, by - 4);
  ctx.lineTo(bx + bar.px, by + 4);
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = '11px system-ui, sans-serif';
  const label = bar.meters >= 1000 ? `${bar.meters / 1000} km` : `${bar.meters} m`;
  if (typeof ctx.fillText === 'function') ctx.fillText(label, bx, by - 7);

  ctx.restore();
  return { scaleBar: bar, label };
}
