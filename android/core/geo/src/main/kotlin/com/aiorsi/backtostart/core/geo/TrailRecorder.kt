// Process-scoped recorder for the start point and trail.
// The tracking service calls onFix for every accepted GPS fix. Writes run in the recorder's
// own scope, not in an Activity lifecycle scope, so they continue after the Activity dies.
// All writes share one Mutex so concurrent fixes, saveStart and clear never interleave.

package com.aiorsi.backtostart.core.geo

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/** Local persistence boundary for the session and settings. Implemented by DataStore in :core:data. */
interface SessionBackend {
    suspend fun loadSession(): Session?
    suspend fun saveSession(session: Session): Boolean
    suspend fun clearSession()
    suspend fun loadIntervalSec(): Int
}

/** Single write path for the stored session. */
class TrailRecorder(
    private val backend: SessionBackend,
    private val scope: CoroutineScope,
) {
    private val mutex = Mutex()
    private var lastAcceptedMs: Long? = null

    /** Record a valid GPS fix from the foreground service. The write runs in [scope]. */
    fun onFix(point: GeoPoint, intervalSec: Int? = null) {
        scope.launch { recordFix(point, intervalSec) }
    }

    /** Suspend form of [onFix], serialized with saveStart and clear. */
    suspend fun recordFix(point: GeoPoint, intervalSec: Int? = null) {
        mutex.withLock {
            val interval = normalizeIntervalSec(intervalSec ?: backend.loadIntervalSec())
            if (!shouldAcceptUpdate(lastAcceptedMs, point.time, interval)) return@withLock
            val session = backend.loadSession() ?: return@withLock
            val updated = appendPoint(session, point) ?: return@withLock
            lastAcceptedMs = point.time
            backend.saveSession(updated)
        }
    }

    /** Save a new start point as the first trail point. Returns null when the point is unusable. */
    suspend fun saveStart(point: GeoPoint): Session? = mutex.withLock {
        val session = createSession(point) ?: return@withLock null
        lastAcceptedMs = point.time
        backend.saveSession(session)
        session
    }

    /** Clear the stored session and reset the update throttle. */
    suspend fun clear() {
        mutex.withLock {
            lastAcceptedMs = null
            backend.clearSession()
        }
    }
}
