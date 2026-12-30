package com.aiorsi.backtostart.core.geo

import org.junit.Test
import kotlin.math.abs
import kotlin.math.cos
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class GeoCoreTest {

    private fun close(expected: Double, actual: Double, eps: Double, msg: String = "") {
        assertTrue(abs(expected - actual) <= eps, "$msg expected $expected got $actual")
    }

    private val origin = GeoPoint(lat = 37.5, lon = 127.0)
    private val dLat = 1.0 / 111_195.0
    private val dLon = 1.0 / (111_195.0 * cos(toRad(37.5)))

    @Test
    fun haversineZeroAndKnownDistances() {
        val p = GeoPoint(lat = 37.5665, lon = 126.978)
        assertEquals(0.0, haversineMeters(p, p))

        // 1 degree of latitude is about 111.19 km on a sphere of radius 6371 km.
        close((EARTH_RADIUS_M * Math.PI) / 180.0, haversineMeters(GeoPoint(0.0, 0.0), GeoPoint(1.0, 0.0)), 1.0, "1 deg lat")
        close(111_194.9, haversineMeters(GeoPoint(0.0, 0.0), GeoPoint(1.0, 0.0)), 10.0, "1 deg lat km")
        // 0.01 degree latitude ~ 1111.95 m
        close(1111.95, haversineMeters(GeoPoint(37.5, 127.0), GeoPoint(37.51, 127.0)), 2.0, "0.01 deg lat")
        // Equator 1 degree of longitude ~ 111.19 km; at 60N it halves.
        close(111_194.9, haversineMeters(GeoPoint(0.0, 0.0), GeoPoint(0.0, 1.0)), 5.0, "1 deg lon equator")
        close(55_597.5, haversineMeters(GeoPoint(60.0, 0.0), GeoPoint(60.0, 1.0)), 20.0, "1 deg lon 60N")
        // Seoul City Hall -> Gyeongbokgung (~1.46 km)
        close(
            1456.0,
            haversineMeters(GeoPoint(37.5665, 126.978), GeoPoint(37.5796, 126.977)),
            30.0,
            "city hall to gyeongbokgung",
        )
        // Symmetric.
        val q = GeoPoint(37.58, 126.99)
        close(haversineMeters(p, q), haversineMeters(q, p), 1e-6)
        // Bad input.
        assertTrue(haversineMeters(p, null).isNaN())
        assertTrue(haversineMeters(GeoPoint(Double.NaN, 0.0), p).isNaN())
    }

    @Test
    fun bearingCardinalDirectionsAndNormalization() {
        close(0.0, bearingDeg(origin, GeoPoint(37.51, 127.0)), 0.01, "north")
        close(180.0, bearingDeg(origin, GeoPoint(37.49, 127.0)), 0.01, "south")
        close(90.0, bearingDeg(origin, GeoPoint(37.5, 127.01)), 0.05, "east")
        close(270.0, bearingDeg(origin, GeoPoint(37.5, 126.99)), 0.05, "west")
        close(38.42, bearingDeg(origin, GeoPoint(37.51, 127.01)), 0.5, "north-east")
        assertEquals(0.0, bearingDeg(origin, origin), "same point -> 0")
        assertTrue(bearingDeg(origin, null).isNaN())
        val targets = listOf(
            GeoPoint(-33.8, 151.2),
            GeoPoint(40.7, -74.0),
            GeoPoint(0.0, 0.0),
            GeoPoint(64.1, -21.9),
        )
        for (target in targets) {
            val b = bearingDeg(GeoPoint(10.0, 20.0), target)
            assertTrue(b >= 0.0 && b < 360.0, "bearing in range for $target: $b")
        }
    }

    @Test
    fun normalizeDegWrapsAnyAngle() {
        assertEquals(0.0, normalizeDeg(0.0))
        assertEquals(0.0, normalizeDeg(360.0))
        assertEquals(270.0, normalizeDeg(-90.0))
        assertEquals(90.0, normalizeDeg(450.0))
        assertEquals(0.0, normalizeDeg(-720.0))
        assertEquals(12.5, normalizeDeg(12.5))
        assertEquals(0.0, normalizeDeg(Double.NaN))
    }

    @Test
    fun headingDeltaIsNormalizedToMinus180Plus180() {
        assertEquals(90.0, headingDelta(90.0, 0.0))
        assertEquals(-90.0, headingDelta(0.0, 90.0))
        assertEquals(-20.0, headingDelta(350.0, 10.0))
        assertEquals(20.0, headingDelta(10.0, 350.0))
        assertEquals(180.0, headingDelta(180.0, 0.0))
        assertEquals(180.0, headingDelta(0.0, 180.0))
        assertEquals(0.0, headingDelta(0.0, 0.0))
        for (t in 0 until 360 step 15) {
            for (h in 0 until 360 step 45) {
                val d = headingDelta(t.toDouble(), h.toDouble())
                assertTrue(d > -180.0 && d <= 180.0, "delta in range: $d")
                close(t.toDouble(), normalizeDeg(h.toDouble() + d), 1e-9)
            }
        }
        assertTrue(headingDelta(Double.NaN, 0.0).isNaN())
    }

    @Test
    fun arrowRotationIsClockwiseFromScreenTop() {
        assertEquals(90.0, arrowRotation(90.0, 0.0))
        assertEquals(270.0, arrowRotation(0.0, 90.0))
        assertEquals(340.0, arrowRotation(350.0, 10.0))
        assertEquals(20.0, arrowRotation(10.0, 350.0))
        // No heading: arrow shows the true bearing (north up).
        assertEquals(135.0, arrowRotation(135.0, null))
        assertEquals(315.0, arrowRotation(-45.0, null))
        assertEquals(45.0, arrowRotation(45.0, Double.NaN))
        for (t in 0 until 360 step 15) {
            for (h in 0 until 360 step 45) {
                val r = arrowRotation(t.toDouble(), h.toDouble())
                assertTrue(r >= 0.0 && r < 360.0)
                close(t.toDouble(), (r + h) % 360.0, 1e-9, "rotation $r + heading $h")
            }
        }
    }

    @Test
    fun startAccuracyGatePassesAt30AndWarnsAt30Point1() {
        assertEquals(30.0, START_ACCURACY_GATE_M)
        assertTrue(accuracyAcceptable(0.0))
        assertTrue(accuracyAcceptable(10.0))
        assertTrue(accuracyAcceptable(30.0), "30.0 passes")
        assertFalse(accuracyAcceptable(30.1), "30.1 warns")
        assertFalse(accuracyAcceptable(31.0))
        assertFalse(accuracyAcceptable(250.0))
        assertFalse(accuracyAcceptable(null))
        assertFalse(accuracyAcceptable(Double.NaN))
        assertFalse(accuracyAcceptable(-1.0))
        assertTrue(accuracyAcceptable(45.0, gateM = 50.0))
    }

    @Test
    fun shouldSaveStartAsksForConfirmationOnlyWhenAccuracyIsBadOrMissing() {
        var asked = 0
        assertTrue(shouldSaveStart(8.0) { _, _ -> asked += 1; false })
        assertEquals(0, asked)
        assertTrue(shouldSaveStart(30.0) { _, _ -> asked += 1; false })
        assertEquals(0, asked)

        assertFalse(shouldSaveStart(30.1) { _, _ -> asked += 1; false })
        assertEquals(1, asked)
        assertFalse(shouldSaveStart(30.1) { _, _ -> asked += 1; false }, "30.1 needs confirmation")
        assertTrue(shouldSaveStart(45.0) { _, _ -> true })
        assertFalse(shouldSaveStart(31.0) { _, _ -> false })
        assertFalse(shouldSaveStart(30.1), "no confirm callback means do not save")
        assertFalse(shouldSaveStart(null), "missing accuracy needs confirmation")

        var seen: Pair<Double, Double>? = null
        assertTrue(shouldSaveStart(42.0) { acc, gate -> seen = acc to gate; true })
        assertEquals(42.0 to 30.0, seen)
        var missingSeen = false
        assertTrue(shouldSaveStart(null) { acc, gate -> missingSeen = acc.isNaN() && gate == 30.0; true })
        assertTrue(missingSeen)
    }

    @Test
    fun distanceAccuracyAndSignalFormatting() {
        assertEquals("0 m", formatDistance(0.0))
        assertEquals("4 m", formatDistance(4.4))
        assertEquals("13 m", formatDistance(12.6))
        assertEquals("999 m", formatDistance(999.0))
        assertEquals("1.00 km", formatDistance(1000.0))
        assertEquals("1.23 km", formatDistance(1234.0))
        assertEquals("10.0 km", formatDistance(10_000.0))
        assertEquals("123.5 km", formatDistance(123_456.0))
        assertEquals("—", formatDistance(-5.0))
        assertEquals("—", formatDistance(Double.NaN))
        assertEquals("—", formatDistance(null))

        assertEquals("±5 m", formatAccuracy(5.0))
        assertEquals("±8 m", formatAccuracy(7.6))
        assertEquals("±0 m", formatAccuracy(0.0))
        assertEquals("—", formatAccuracy(null))

        assertEquals(SignalQuality.GOOD, signalFromAccuracy(4.0))
        assertEquals(SignalQuality.GOOD, signalFromAccuracy(10.0))
        assertEquals(SignalQuality.FAIR, signalFromAccuracy(11.0))
        assertEquals(SignalQuality.FAIR, signalFromAccuracy(30.0))
        assertEquals(SignalQuality.POOR, signalFromAccuracy(31.0))
        assertEquals(SignalQuality.POOR, signalFromAccuracy(250.0))
        assertEquals(SignalQuality.UNKNOWN, signalFromAccuracy(null))
        assertEquals(SignalQuality.UNKNOWN, signalFromAccuracy(-1.0))
    }

    @Test
    fun declinationConversionKeepsTrueNorthAndMagneticNorthExplicit() {
        assertNull(normalizeDeclination(null))
        assertNull(normalizeDeclination(Double.NaN))
        assertNull(normalizeDeclination(200.0))
        assertNull(normalizeDeclination(-181.0))
        assertEquals(-7.5, normalizeDeclination(-7.5))
        assertEquals(0.0, normalizeDeclination(0.0))

        // Declination is east positive: magnetic + east declination = true.
        assertEquals(5.0, magneticToTrue(350.0, 15.0))
        assertEquals(355.0, magneticToTrue(10.0, -15.0))
        assertEquals(45.0, magneticToTrue(45.0, null))
        assertEquals(350.0, trueToMagnetic(5.0, 15.0))
        assertEquals(10.0, trueToMagnetic(355.0, -15.0))
        assertEquals(45.0, trueToMagnetic(45.0, null))
        assertEquals("+8.5° east", formatDeclination(8.5))
        assertEquals("−7.2° west", formatDeclination(-7.2))
        assertEquals("+8.5° east", formatDeclination(8.5, "en"))
        assertEquals("+8.5° 동", formatDeclination(8.5, "ko"))
        assertEquals("−7.2° 서", formatDeclination(-7.2, "ko"))
        assertEquals("", formatDeclination(null, "ko"))
    }

    @Test
    fun resolveArrowAppliesDeclinationAndNeverFakesRelativeSensor() {
        assertEquals(
            ArrowResolution(355.0, HeadingSource.SENSOR, 5.0, true),
            resolveArrow(targetTrueDeg = 0.0, sensorHeadingMagneticDeg = 350.0, declinationDeg = 15.0),
        )
        // Without declination the result is flagged so the UI says "Declination not applied".
        assertEquals(
            ArrowResolution(10.0, HeadingSource.SENSOR, null, false),
            resolveArrow(targetTrueDeg = 0.0, sensorHeadingMagneticDeg = 350.0, declinationDeg = null),
        )
        assertEquals(
            ArrowResolution(10.0, HeadingSource.SENSOR, null, false),
            resolveArrow(targetTrueDeg = 0.0, sensorHeadingMagneticDeg = 350.0),
        )
        // A relative reading is never passed as a sensor heading; GPS (true north) takes over.
        assertEquals(
            ArrowResolution(45.0, HeadingSource.GPS, 45.0, true),
            resolveArrow(targetTrueDeg = 90.0, sensorHeadingMagneticDeg = null, gpsHeadingTrueDeg = 45.0, speed = 2.0),
        )
        assertEquals(
            ArrowResolution(90.0, HeadingSource.NONE, null, true),
            resolveArrow(targetTrueDeg = 90.0, sensorHeadingMagneticDeg = null, gpsHeadingTrueDeg = 45.0, speed = 0.1),
        )
        assertEquals(
            ArrowResolution(135.0, HeadingSource.NONE, null, true),
            resolveArrow(targetTrueDeg = 135.0),
        )
    }

    @Test
    fun chooseHeadingPrefersSensorThenGpsWhileMovingElseNone() {
        assertEquals(HeadingChoice(123.0, HeadingSource.SENSOR), chooseHeading(deviceHeading = 123.0, gpsHeading = 45.0, speed = 3.0))
        assertEquals(HeadingChoice(350.0, HeadingSource.SENSOR), chooseHeading(deviceHeading = -10.0))
        assertEquals(HeadingChoice(75.0, HeadingSource.GPS), chooseHeading(deviceHeading = null, gpsHeading = 75.0, speed = 1.4))
        assertEquals(HeadingChoice(75.0, HeadingSource.GPS), chooseHeading(deviceHeading = null, gpsHeading = 75.0, speed = null))
        assertEquals(HeadingChoice(null, HeadingSource.NONE), chooseHeading(gpsHeading = 75.0, speed = 0.1))
        assertEquals(HeadingChoice(null, HeadingSource.NONE), chooseHeading())
        // A relative sensor reading is rejected and falls back to GPS or none.
        assertEquals(
            HeadingChoice(75.0, HeadingSource.GPS),
            chooseHeading(deviceHeading = 123.0, deviceHeadingAbsolute = false, gpsHeading = 75.0, speed = 2.0),
        )
        assertEquals(
            HeadingChoice(null, HeadingSource.NONE),
            chooseHeading(deviceHeading = 123.0, deviceHeadingAbsolute = false),
        )
    }

    @Test
    fun normalizeIntervalSecOnlyAllows1_5_10() {
        assertEquals(listOf(1, 5, 10), INTERVALS)
        assertEquals(5, DEFAULT_INTERVAL_SEC)
        assertEquals(1, normalizeIntervalSec(1))
        assertEquals(5, normalizeIntervalSec(5))
        assertEquals(10, normalizeIntervalSec(10))
        assertEquals(5, normalizeIntervalSec(3))
        assertEquals(5, normalizeIntervalSec(0))
        assertEquals(5, normalizeIntervalSec(null))
    }

    @Test
    fun pointsAreValidatedAndCleaned() {
        assertTrue(isValidPoint(GeoPoint(0.0, 0.0)))
        assertTrue(isValidPoint(GeoPoint(-90.0, 180.0)))
        assertFalse(isValidPoint(GeoPoint(91.0, 0.0)))
        assertFalse(isValidPoint(GeoPoint(0.0, -181.0)))
        assertFalse(isValidPoint(GeoPoint(Double.NaN, 0.0)))
        assertFalse(isValidPoint(GeoPoint(10.0, 10.0, accuracy = -1.0)))
        assertFalse(isValidPoint(GeoPoint(10.0, 10.0, altitude = Double.NaN)))
        assertFalse(isValidPoint(null))
        assertEquals(42.0, cleanPoint(GeoPoint(37.5, 127.0, altitude = 42.0))?.altitude)
        assertNull(cleanPoint(GeoPoint(500.0, 0.0)))
    }

    @Test
    fun sessionCreateAppendDuplicateCapAndNormalize() {
        val start = GeoPoint(37.5665, 126.978, accuracy = 8.0, time = 1000L)
        val s = createSession(start, 12345L)
        assertNotNull(s)
        assertEquals(SESSION_VERSION, s.version)
        assertEquals(12345L, s.startedAt)
        assertEquals(start, s.start)
        assertEquals(1, s.trail.size)
        assertEquals(s.start, s.trail[0])
        assertNull(createSession(GeoPoint(999.0, 0.0)))
        assertNull(createSession(null))
        assertEquals(777L, createSession(GeoPoint(1.0, 2.0, time = 777L))?.startedAt)

        val north50 = GeoPoint(start.lat + 50 * dLat, start.lon, accuracy = 6.0, time = 6000L)
        val s1 = appendPoint(s, north50)
        assertNotNull(s1)
        assertEquals(2, s1.trail.size)
        assertEquals(1, s.trail.size, "immutable: original unchanged")

        val sameAgain = appendPoint(s1, north50.copy(accuracy = 4.0, time = 7000L))
        assertNotNull(sameAgain)
        assertEquals(2, sameAgain.trail.size, "duplicate does not add a point")
        assertEquals(4.0, sameAgain.trail[1].accuracy)
        assertEquals(7000L, sameAgain.trail[1].time)
        assertEquals(2, appendPoint(s1, GeoPoint(500.0, 0.0))?.trail?.size, "invalid point ignored")
        assertNull(appendPoint(null, north50))

        var capped = s
        for (i in 1..12) {
            capped = appendPoint(capped, GeoPoint(start.lat + i * dLat, start.lon, time = 1000L + i), maxPoints = 5)
        }
        assertNotNull(capped)
        assertEquals(5, capped.trail.size)
        assertEquals(1012L, capped.trail.last().time, "newest kept")
        assertEquals(1008L, capped.trail.first().time, "oldest dropped")

        // Normalize cleans broken trail data and rejects sessions without a start.
        assertNull(normalizeSession(null))
        assertNull(normalizeSession(Session(startedAt = 0L, start = GeoPoint(200.0, 0.0), trail = emptyList())))
        val cleaned = normalizeSession(
            Session(startedAt = 10L, start = start, trail = listOf(GeoPoint(37.5, 127.0), GeoPoint(Double.NaN, 1.0))),
        )
        assertNotNull(cleaned)
        assertEquals(1, cleaned.trail.size)
        val noTrail = normalizeSession(Session(startedAt = 10L, start = start, trail = emptyList()))
        assertEquals(1, noTrail?.trail?.size)
    }

    @Test
    fun sessionStatsAndTrailLengthMatchHaversineAndBearing() {
        val start = GeoPoint(37.5665, 126.978, accuracy = 8.0, time = 1000L)
        val s = createSession(start, 1000L)
        val north50 = GeoPoint(start.lat + 50 * dLat, start.lon, accuracy = 6.0, time = 6000L)

        val stats0 = sessionStats(s, start)
        assertTrue(stats0.hasStart)
        assertEquals(0.0, stats0.distanceM)
        assertEquals(1, stats0.points)

        val stats = sessionStats(s, north50)
        close(50.0, stats.distanceM, 1.5, "distance ~50 m")
        close(180.0, stats.bearingDeg, 0.5, "bearing back to start ~180")
        assertEquals(1, stats.points)

        val noStart = sessionStats(null, start)
        assertFalse(noStart.hasStart)
        assertTrue(sessionStats(s, null).distanceM.isNaN())
        assertTrue(sessionStats(s, GeoPoint(999.0, 0.0)).distanceM.isNaN())

        val east = GeoPoint(start.lat, start.lon + 30 * dLon)
        val s2 = appendPoint(appendPoint(s, north50, maxPoints = 100), east, maxPoints = 100)
        close(50.0 + haversineMeters(north50, east), trailLength(s2), 0.01)
        assertEquals(0.0, trailLength(s))
        assertEquals(0.0, trailLength(null))
        val eastStats = sessionStats(s2, east)
        close(270.0, eastStats.bearingDeg, 2.0, "east point looks west back to start")
    }

    @Test
    fun shouldAcceptUpdateThrottlesToChosenInterval() {
        assertTrue(shouldAcceptUpdate(null, 0L, 5))
        assertFalse(shouldAcceptUpdate(1000L, 5999L, 5))
        assertTrue(shouldAcceptUpdate(1000L, 6000L, 5))
        assertTrue(shouldAcceptUpdate(1000L, 6500L, 5))
        assertFalse(shouldAcceptUpdate(1000L, 1500L, 1))
        assertTrue(shouldAcceptUpdate(1000L, 2000L, 1))
        assertFalse(shouldAcceptUpdate(1000L, 10_999L, 10))
        assertTrue(shouldAcceptUpdate(1000L, 11_000L, 10))
        assertFalse(shouldAcceptUpdate(1000L, null, 5))
        assertTrue(shouldAcceptUpdate(1000L, 5000L, 0), "bad interval treated as 1 s minimum")
    }

    @Test
    fun serializeAndParseSessionRoundTripAndRejectCorruptText() {
        val start = GeoPoint(37.5665, 126.978, accuracy = 8.0, time = 1000L)
        val north50 = GeoPoint(start.lat + 50 * dLat, start.lon, accuracy = 6.0, time = 6000L, altitude = 42.5)
        val s = appendPoint(createSession(start, 1000L), north50)
        val text = serializeSession(s)
        assertTrue(text.startsWith("v1\n1000\n"))
        val back = parseSession(text)
        assertEquals(s, back)

        assertNull(parseSession("not a session"))
        assertNull(parseSession(""))
        assertNull(parseSession(null))
        assertNull(parseSession("v1\n1000\n"))
        assertNull(parseSession("v1\nbad\n37.5,127.0,,0,\n"))
        assertEquals("", serializeSession(null))
    }

    @Test
    fun stringsCoverEnglishAndKoreanKeys() {
        assertEquals("en", Strings.detectLang("en-US"))
        assertEquals("ko", Strings.detectLang("ko-KR"))
        assertEquals("en", Strings.detectLang(null))
        assertTrue(Strings.t("clear.confirm", "en").contains("Clear the saved start point"))
        assertTrue(Strings.t("clear.confirm", "ko").contains("지울까요"))
        val confirm = Strings.t("start.accuracyConfirm", "en", mapOf("accuracy" to "42", "gate" to "30"))
        assertTrue(confirm.contains("±42 m") && confirm.contains("30 m"))
        assertTrue(Strings.t("sensor.unreliable", "ko").contains("센서"))
        assertTrue(Strings.t("safety.notice", "en").contains("Not a safety"))
        // Guidance hints shown before a fix (and after the location permission is denied).
        for (key in listOf("hint.startTracking", "permission.denied")) {
            for (lang in SUPPORTED_LANGS) {
                val text = Strings.t(key, lang)
                assertTrue(text.isNotBlank() && text != key, "missing $key for $lang")
            }
        }
        assertTrue(Strings.t("hint.startTracking", "en").contains("Start tracking"))
        assertTrue(Strings.t("hint.startTracking", "ko").contains("추적 시작"))
        assertTrue(Strings.t("permission.denied", "en").contains("Location permission"))
        assertTrue(Strings.t("permission.denied", "ko").contains("위치 권한"))
        assertEquals("Declination: +8.5° east", Strings.t("declination.label", "en", mapOf("value" to "+8.5° east")))
        assertEquals("편각: +8.5° 동", Strings.t("declination.label", "ko", mapOf("value" to "+8.5° 동")))
        assertEquals("missing.key", Strings.t("missing.key", "en"))
        assertEquals(listOf("en", "ko"), SUPPORTED_LANGS)
    }
}
