// Pure geo + heading math ported from geo-core.js.
// No Android APIs, no clock, no random, no network.

package com.aiorsi.backtostart.core.geo

import java.util.Locale
import kotlin.math.abs
import kotlin.math.asin
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToLong
import kotlin.math.sin
import kotlin.math.sqrt

const val EARTH_RADIUS_M: Double = 6_371_000.0
const val START_ACCURACY_GATE_M: Double = 30.0
const val DEFAULT_INTERVAL_SEC: Int = 5
const val MIN_HEADING_SPEED_MPS: Double = 0.6
val INTERVALS: List<Int> = listOf(1, 5, 10)

fun toRad(deg: Double): Double = deg * Math.PI / 180.0

fun toDeg(rad: Double): Double = rad * 180.0 / Math.PI

/** Normalize any angle to [0, 360). Non-finite input returns 0. */
fun normalizeDeg(deg: Double): Double {
    if (!deg.isFinite()) return 0.0
    val n = deg % 360.0
    return when {
        n == 0.0 -> 0.0
        n < 0.0 -> n + 360.0
        else -> n
    }
}

/** Great-circle distance in meters between two points (haversine). NaN on invalid input. */
fun haversineMeters(a: GeoPoint?, b: GeoPoint?): Double {
    if (a == null || b == null) return Double.NaN
    if (!a.lat.isFinite() || !a.lon.isFinite() || !b.lat.isFinite() || !b.lon.isFinite()) return Double.NaN
    val dLat = toRad(b.lat - a.lat)
    val dLon = toRad(b.lon - a.lon)
    val s1 = sin(dLat / 2.0)
    val s2 = sin(dLon / 2.0)
    val h = s1 * s1 + cos(toRad(a.lat)) * cos(toRad(b.lat)) * s2 * s2
    return 2.0 * EARTH_RADIUS_M * asin(min(1.0, sqrt(max(0.0, h))))
}

/** Initial bearing from [from] to [to] in degrees clockwise from true north, in [0, 360). */
fun bearingDeg(from: GeoPoint?, to: GeoPoint?): Double {
    if (from == null || to == null) return Double.NaN
    if (!from.lat.isFinite() || !from.lon.isFinite() || !to.lat.isFinite() || !to.lon.isFinite()) return Double.NaN
    val p1 = toRad(from.lat)
    val p2 = toRad(to.lat)
    val dLon = toRad(to.lon - from.lon)
    val y = sin(dLon) * cos(p2)
    val x = cos(p1) * sin(p2) - sin(p1) * cos(p2) * cos(dLon)
    if (x == 0.0 && y == 0.0) return 0.0
    return normalizeDeg(toDeg(atan2(y, x)))
}

/**
 * Signed difference target - heading, normalized to (-180, 180].
 * Positive means turn clockwise (to the right).
 */
fun headingDelta(targetDeg: Double, headingDeg: Double): Double {
    if (!targetDeg.isFinite() || !headingDeg.isFinite()) return Double.NaN
    val d = normalizeDeg(targetDeg - headingDeg)
    return if (d > 180.0) d - 360.0 else d
}

/**
 * Arrow rotation in degrees clockwise from screen top.
 * With a heading, the arrow turns relative to where the device points.
 * Without a heading, the arrow shows the true bearing (north is up).
 */
fun arrowRotation(targetDeg: Double, headingDeg: Double?): Double {
    val target = normalizeDeg(targetDeg)
    if (headingDeg == null || !headingDeg.isFinite()) return target
    return normalizeDeg(target - headingDeg)
}

fun formatDistance(meters: Double?): String {
    if (meters == null || !meters.isFinite() || meters < 0.0) return "—"
    if (meters < 1000.0) return "${meters.roundToLong()} m"
    if (meters < 10_000.0) return String.format(Locale.US, "%.2f km", meters / 1000.0)
    return String.format(Locale.US, "%.1f km", meters / 1000.0)
}

fun formatAccuracy(meters: Double?): String {
    if (meters == null || !meters.isFinite() || meters < 0.0) return "—"
    return "±${meters.roundToLong()} m"
}

enum class SignalQuality { GOOD, FAIR, POOR, UNKNOWN }

/** Signal quality from GPS accuracy in meters: good <= 10 m, fair <= 30 m, else poor. */
fun signalFromAccuracy(meters: Double?): SignalQuality {
    if (meters == null || !meters.isFinite() || meters < 0.0) return SignalQuality.UNKNOWN
    if (meters <= 10.0) return SignalQuality.GOOD
    if (meters <= 30.0) return SignalQuality.FAIR
    return SignalQuality.POOR
}

fun normalizeIntervalSec(value: Int?): Int =
    if (value != null && INTERVALS.contains(value)) value else DEFAULT_INTERVAL_SEC

/**
 * Start-point accuracy gate. Accuracy at or below the gate is safe to save.
 * A bigger value or missing accuracy needs an explicit confirmation.
 */
fun accuracyAcceptable(accuracy: Double?, gateM: Double = START_ACCURACY_GATE_M): Boolean {
    if (accuracy == null || !accuracy.isFinite() || accuracy < 0.0) return false
    return accuracy <= gateM
}

/**
 * Decide whether to save a start point with this accuracy.
 * Good accuracy saves directly. Bad or missing accuracy calls [confirm] with (accuracy, gate)
 * and saves only when it returns true. The confirm callback is injected for tests and UI.
 */
fun shouldSaveStart(
    accuracy: Double?,
    gateM: Double = START_ACCURACY_GATE_M,
    confirm: ((Double, Double) -> Boolean)? = null,
): Boolean {
    if (accuracyAcceptable(accuracy, gateM)) return true
    if (confirm == null) return false
    return confirm(accuracy ?: Double.NaN, gateM)
}

/** Clean a magnetic declination in degrees (east positive). Returns null when unusable. */
fun normalizeDeclination(value: Double?): Double? {
    if (value == null || !value.isFinite() || value < -180.0 || value > 180.0) return null
    return value
}

/** Magnetic heading -> true heading (declination east positive). No-op when declination is unknown. */
fun magneticToTrue(deg: Double, declinationDeg: Double?): Double {
    val d = normalizeDeclination(declinationDeg) ?: return normalizeDeg(deg)
    return normalizeDeg(deg + d)
}

/** True heading -> magnetic heading (declination east positive). No-op when declination is unknown. */
fun trueToMagnetic(deg: Double, declinationDeg: Double?): Double {
    val d = normalizeDeclination(declinationDeg) ?: return normalizeDeg(deg)
    return normalizeDeg(deg - d)
}

/** Format declination for display, e.g. "+8.5° east" or "−7.2° west" ("+8.5° 동" / "−7.2° 서" in Korean). */
fun formatDeclination(declinationDeg: Double?, lang: String = DEFAULT_LANG): String {
    val d = normalizeDeclination(declinationDeg) ?: return ""
    val absText = String.format(Locale.US, "%.1f", abs(d))
    val ko = lang == "ko"
    val dir = if (d >= 0.0) (if (ko) "동" else "east") else (if (ko) "서" else "west")
    val sign = if (d >= 0.0) "+" else "−"
    return "$sign$absText° $dir"
}

enum class HeadingSource { SENSOR, GPS, NONE }

data class HeadingChoice(val heading: Double?, val source: HeadingSource)

/**
 * Pick the heading to show.
 * 1) Absolute direction sensor reading (deviceHeadingAbsolute must not be false).
 * 2) GPS course over ground (true north) when moving fast enough.
 * 3) None -> caller shows an explicit fallback message.
 * A relative reading is never accepted here.
 */
fun chooseHeading(
    deviceHeading: Double? = null,
    deviceHeadingAbsolute: Boolean = true,
    gpsHeading: Double? = null,
    speed: Double? = null,
): HeadingChoice {
    if (deviceHeadingAbsolute && deviceHeading != null && deviceHeading.isFinite()) {
        return HeadingChoice(normalizeDeg(deviceHeading), HeadingSource.SENSOR)
    }
    val g = gpsHeading
    val moving = if (speed == null || !speed.isFinite()) g != null && g.isFinite() else speed >= MIN_HEADING_SPEED_MPS
    if (g != null && g.isFinite() && moving) return HeadingChoice(normalizeDeg(g), HeadingSource.GPS)
    return HeadingChoice(null, HeadingSource.NONE)
}

data class ArrowResolution(
    val rotation: Double,
    val source: HeadingSource,
    val headingTrueDeg: Double?,
    val declinationApplied: Boolean,
)

/**
 * Resolve the arrow rotation with an explicit north reference.
 * - The target (start bearing) is true north.
 * - The direction sensor gives magnetic north. With a declination it is converted to true north
 *   before subtracting. Without one, declinationApplied is false so the UI can say "Declination not applied".
 * - When no reliable sensor heading exists, GPS course (true north) is used while moving; otherwise
 *   the arrow shows the true bearing with north up.
 */
fun resolveArrow(
    targetTrueDeg: Double,
    sensorHeadingMagneticDeg: Double? = null,
    gpsHeadingTrueDeg: Double? = null,
    speed: Double? = null,
    declinationDeg: Double? = null,
): ArrowResolution {
    val decl = normalizeDeclination(declinationDeg)
    val sensor = sensorHeadingMagneticDeg?.takeIf { it.isFinite() }
    if (sensor != null) {
        val corrected = if (decl != null) magneticToTrue(sensor, decl) else null
        val rotation = if (corrected != null) {
            arrowRotation(targetTrueDeg, corrected)
        } else {
            arrowRotation(targetTrueDeg, sensor)
        }
        return ArrowResolution(rotation, HeadingSource.SENSOR, corrected, decl != null)
    }
    val g = gpsHeadingTrueDeg?.takeIf { it.isFinite() }
    val moving = if (speed == null || !speed.isFinite()) g != null else speed >= MIN_HEADING_SPEED_MPS
    if (g != null && moving) {
        val h = normalizeDeg(g)
        return ArrowResolution(arrowRotation(targetTrueDeg, h), HeadingSource.GPS, h, true)
    }
    return ArrowResolution(arrowRotation(targetTrueDeg, null), HeadingSource.NONE, null, true)
}
