// Pure session state ported from compass-core.js.
// Start point, trail, cap, stats, throttle and a plain-text storage shape.
// No Android APIs, no clock, no network.

package com.aiorsi.backtostart.core.geo

const val SESSION_VERSION: Int = 1
const val MAX_TRAIL_POINTS: Int = 5000

data class GeoPoint(
    val lat: Double,
    val lon: Double,
    val accuracy: Double? = null,
    val time: Long = 0L,
    val altitude: Double? = null,
)

data class Session(
    val version: Int = SESSION_VERSION,
    val startedAt: Long,
    val start: GeoPoint,
    val trail: List<GeoPoint>,
)

fun isValidPoint(p: GeoPoint?): Boolean {
    if (p == null) return false
    if (!p.lat.isFinite() || !p.lon.isFinite()) return false
    if (p.lat < -90.0 || p.lat > 90.0 || p.lon < -180.0 || p.lon > 180.0) return false
    val acc = p.accuracy
    if (acc != null && (!acc.isFinite() || acc < 0.0)) return false
    val alt = p.altitude
    if (alt != null && !alt.isFinite()) return false
    return true
}

fun cleanPoint(p: GeoPoint?): GeoPoint? {
    if (!isValidPoint(p)) return null
    val src = p!!
    val alt = src.altitude
    return GeoPoint(
        lat = src.lat,
        lon = src.lon,
        accuracy = src.accuracy,
        time = src.time,
        altitude = if (alt != null && alt.isFinite()) alt else null,
    )
}

/** Create a new session with the start point as the first trail point. */
fun createSession(start: GeoPoint?, startedAt: Long? = null): Session? {
    val pt = cleanPoint(start) ?: return null
    val stamp = startedAt ?: pt.time
    return Session(
        version = SESSION_VERSION,
        startedAt = stamp,
        start = pt,
        trail = listOf(pt.copy()),
    )
}

/** Validate and clean a stored session object. Returns null when unusable. */
fun normalizeSession(raw: Session?): Session? {
    if (raw == null) return null
    val start = cleanPoint(raw.start) ?: return null
    val cleaned = raw.trail.mapNotNull { cleanPoint(it) }
    val trail = if (cleaned.isEmpty()) listOf(start.copy()) else cleaned
    val trimmed = if (trail.size > MAX_TRAIL_POINTS) trail.takeLast(MAX_TRAIL_POINTS) else trail
    return Session(
        version = SESSION_VERSION,
        startedAt = raw.startedAt,
        start = start,
        trail = trimmed,
    )
}

/** Append a point to the trail. Exact duplicates of the last point update accuracy/time only. */
fun appendPoint(session: Session?, point: GeoPoint?, maxPoints: Int = MAX_TRAIL_POINTS): Session? {
    val s = normalizeSession(session) ?: return null
    val pt = cleanPoint(point) ?: return s
    val last = s.trail.lastOrNull()
    if (last != null && last.lat == pt.lat && last.lon == pt.lon) {
        val copy = s.trail.toMutableList()
        copy[copy.size - 1] = last.copy(accuracy = pt.accuracy, time = pt.time)
        return s.copy(trail = copy)
    }
    val trail = s.trail + pt
    val cap = maxOf(2, if (maxPoints <= 0) MAX_TRAIL_POINTS else maxPoints)
    return s.copy(trail = if (trail.size > cap) trail.takeLast(cap) else trail)
}

data class SessionStats(
    val hasStart: Boolean,
    val distanceM: Double,
    val bearingDeg: Double,
    val points: Int,
)

/** Live numbers for the HUD: distance + bearing from the current point back to the start. */
fun sessionStats(session: Session?, current: GeoPoint?): SessionStats {
    val s = normalizeSession(session)
        ?: return SessionStats(hasStart = false, distanceM = Double.NaN, bearingDeg = Double.NaN, points = 0)
    if (!isValidPoint(current)) {
        return SessionStats(hasStart = true, distanceM = Double.NaN, bearingDeg = Double.NaN, points = s.trail.size)
    }
    return SessionStats(
        hasStart = true,
        distanceM = haversineMeters(current, s.start),
        bearingDeg = bearingDeg(current, s.start),
        points = s.trail.size,
    )
}

/** Total walked path length of the trail in meters. */
fun trailLength(session: Session?): Double {
    val s = normalizeSession(session) ?: return 0.0
    if (s.trail.size < 2) return 0.0
    var sum = 0.0
    for (i in 1 until s.trail.size) sum += haversineMeters(s.trail[i - 1], s.trail[i])
    return sum
}

/** Throttle decision for incoming GPS updates: accept the first, then one per intervalSec. */
fun shouldAcceptUpdate(lastAcceptedMs: Long?, nowMs: Long?, intervalSec: Int?): Boolean {
    val interval = maxOf(1, intervalSec ?: 1) * 1000L
    if (lastAcceptedMs == null) return true
    if (nowMs == null) return false
    return nowMs - lastAcceptedMs >= interval
}

/**
 * Serialize a session to plain text for local storage.
 * Format: "v1" line, startedAt line, then one "lat,lon,accuracy,time,altitude" line per trail point.
 */
fun serializeSession(session: Session?): String {
    val s = normalizeSession(session) ?: return ""
    val sb = StringBuilder()
    sb.append('v').append(s.version).append('\n')
    sb.append(s.startedAt).append('\n')
    for (p in s.trail) {
        sb.append(p.lat).append(',')
            .append(p.lon).append(',')
            .append(p.accuracy?.toString() ?: "").append(',')
            .append(p.time).append(',')
            .append(p.altitude?.toString() ?: "")
            .append('\n')
    }
    return sb.toString()
}

/** Parse a stored session text into a clean session, or null. Never throws. */
fun parseSession(text: String?): Session? {
    if (text.isNullOrBlank()) return null
    return try {
        val lines = text.trim().lines()
        if (lines.size < 3) return null
        if (!lines[0].trim().startsWith("v")) return null
        val startedAt = lines[1].trim().toLongOrNull() ?: return null
        val trail = ArrayList<GeoPoint>()
        for (i in 2 until lines.size) {
            val line = lines[i].trim()
            if (line.isEmpty()) continue
            val parts = line.split(',')
            if (parts.size < 4) return null
            val lat = parts[0].toDoubleOrNull() ?: return null
            val lon = parts[1].toDoubleOrNull() ?: return null
            val acc = parts[2].toDoubleOrNull()
            val time = parts[3].toLongOrNull() ?: 0L
            val alt = if (parts.size >= 5) parts[4].toDoubleOrNull() else null
            trail.add(GeoPoint(lat = lat, lon = lon, accuracy = acc, time = time, altitude = alt))
        }
        if (trail.isEmpty()) return null
        normalizeSession(Session(SESSION_VERSION, startedAt, trail.first(), trail))
    } catch (_: Exception) {
        null
    }
}
