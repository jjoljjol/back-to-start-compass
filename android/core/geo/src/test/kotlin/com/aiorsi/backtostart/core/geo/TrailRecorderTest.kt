package com.aiorsi.backtostart.core.geo

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class TrailRecorderTest {

    private class FakeBackend(var session: Session? = null, var intervalSec: Int = 5) : SessionBackend {
        var saves = 0
        var clears = 0
        var active = 0
        var maxActive = 0

        private fun enter() {
            active += 1
            if (active > maxActive) maxActive = active
        }

        override suspend fun loadSession(): Session? {
            enter()
            delay(1)
            active -= 1
            return session
        }

        override suspend fun saveSession(session: Session): Boolean {
            enter()
            delay(1)
            val text = serializeSession(session)
            active -= 1
            if (text.isEmpty()) return false
            this.session = parseSession(text)
            saves += 1
            return true
        }

        override suspend fun clearSession() {
            enter()
            delay(1)
            session = null
            active -= 1
            clears += 1
        }

        override suspend fun loadIntervalSec(): Int = intervalSec
    }

    private val start = GeoPoint(37.5665, 126.978, accuracy = 8.0, time = 1000L)
    private val dLat = 1.0 / 111_195.0

    @Test
    fun serviceFixesPersistWithoutActivityScope() = runBlocking {
        val backend = FakeBackend()
        // Process-level scope stands in for the app process; it is not tied to any Activity.
        val processScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
        val recorder = TrailRecorder(backend, processScope)

        assertNotNull(recorder.saveStart(start))

        recorder.onFix(GeoPoint(start.lat + dLat, start.lon, accuracy = 6.0, time = 3000L), 1)
        recorder.onFix(GeoPoint(start.lat + 2 * dLat, start.lon, accuracy = 6.0, time = 4000L), 1)

        // Wait for the fire-and-forget service writes to finish.
        val deadline = System.currentTimeMillis() + 5000
        while (backend.session?.trail?.size != 3 && System.currentTimeMillis() < deadline) {
            delay(10)
        }

        val saved = assertNotNull(backend.session)
        assertEquals(listOf(1000L, 3000L, 4000L), saved.trail.map { it.time })
        assertEquals(3, backend.saves)
    }

    @Test
    fun duplicateAndTooSoonFixesDoNotDoubleAppend() = runBlocking {
        val backend = FakeBackend(intervalSec = 5)
        val recorder = TrailRecorder(backend, CoroutineScope(SupervisorJob() + Dispatchers.Unconfined))
        recorder.saveStart(start)

        // Within the 5 s interval: rejected.
        recorder.recordFix(GeoPoint(start.lat + dLat, start.lon, time = 4000L), 5)
        assertEquals(1, backend.session?.trail?.size)

        // Accepted at +5 s.
        recorder.recordFix(GeoPoint(start.lat + dLat, start.lon, time = 6000L), 5)
        assertEquals(2, backend.session?.trail?.size)

        // Same coordinates again: updates accuracy/time, does not add a point.
        recorder.recordFix(GeoPoint(start.lat + dLat, start.lon, accuracy = 4.0, time = 11000L), 5)
        val saved = assertNotNull(backend.session)
        assertEquals(2, saved.trail.size)
        assertEquals(4.0, saved.trail.last().accuracy)
        assertEquals(11000L, saved.trail.last().time)
    }

    @Test
    fun recordFixUsesStoredIntervalWhenNotPassedAndClearsSession() = runBlocking {
        val backend = FakeBackend(intervalSec = 10)
        val recorder = TrailRecorder(backend, CoroutineScope(SupervisorJob() + Dispatchers.Unconfined))
        recorder.saveStart(start)

        recorder.recordFix(GeoPoint(start.lat + dLat, start.lon, time = 5000L))
        assertEquals(1, backend.session?.trail?.size, "10 s interval rejects 4 s fix")
        recorder.recordFix(GeoPoint(start.lat + dLat, start.lon, time = 11000L))
        assertEquals(2, backend.session?.trail?.size)

        recorder.clear()
        assertNull(backend.session)
        assertEquals(1, backend.clears)
        // After clear, a new start and fix work again with a reset throttle.
        recorder.saveStart(start.copy(time = 20000L))
        recorder.recordFix(GeoPoint(start.lat + dLat, start.lon, time = 31000L), 10)
        assertEquals(2, backend.session?.trail?.size)
    }

    @Test
    fun concurrentFixesAndSaveStartNeverInterleaveBackendCalls() = runBlocking {
        val backend = FakeBackend(intervalSec = 1)
        val recorder = TrailRecorder(backend, CoroutineScope(SupervisorJob() + Dispatchers.Default))
        recorder.saveStart(start)

        val jobs = (1..20).map { i ->
            async(Dispatchers.Default) {
                recorder.recordFix(GeoPoint(start.lat + i * dLat, start.lon, time = 1000L + i * 1000L), 1)
            }
        }
        jobs.awaitAll()
        assertTrue(backend.maxActive <= 1, "writes must be serialized, maxActive=${backend.maxActive}")
        val saved = assertNotNull(backend.session)
        // Out-of-order throttling may drop some points, but the trail must stay valid and bounded.
        assertTrue(saved.trail.size in 2..21)
        assertEquals(saved.trail.size, backend.session!!.trail.size)
    }
}
