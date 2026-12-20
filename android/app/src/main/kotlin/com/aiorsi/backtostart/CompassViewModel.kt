// Phone compass state: local DataStore session, foreground tracking, heading sensor and wear sync.

package com.aiorsi.backtostart

import android.app.Application
import android.content.Intent
import androidx.core.content.ContextCompat
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.aiorsi.backtostart.core.data.AppSettings
import com.aiorsi.backtostart.core.data.SessionStore
import com.aiorsi.backtostart.core.geo.DEFAULT_INTERVAL_SEC
import com.aiorsi.backtostart.core.geo.Session
import com.aiorsi.backtostart.core.geo.normalizeIntervalSec
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

class CompassViewModel(application: Application) : AndroidViewModel(application) {

    private val appContext = application.applicationContext
    private val store = SessionStore(appContext)
    private val trailRecorder = TrailRecorderProvider.get(appContext)
    private val headingSensor = HeadingSensor(appContext)

    val session: StateFlow<Session?> = store.session
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    val intervalSec: StateFlow<Int> = store.settings
        .map { it.intervalSec }
        .stateIn(viewModelScope, SharingStarted.Eagerly, DEFAULT_INTERVAL_SEC)

    val fix: StateFlow<LocationFix?> = LocationBus.fix
    val tracking: StateFlow<Boolean> = LocationBus.tracking
    val heading: StateFlow<HeadingState> = headingSensor.state

    private val _infoMessage = MutableStateFlow<String?>(null)
    val infoMessage: StateFlow<String?> = _infoMessage.asStateFlow()

    init {
        headingSensor.start()
    }

    fun setInterval(sec: Int) {
        val normalized = normalizeIntervalSec(sec)
        viewModelScope.launch { store.saveSettings(AppSettings(intervalSec = normalized)) }
        if (LocationBus.tracking.value) startTracking(normalized)
    }

    fun startTracking(intervalOverride: Int? = null) {
        val interval = normalizeIntervalSec(intervalOverride ?: intervalSec.value)
        val intent = Intent(appContext, LocationTrackingService::class.java)
            .putExtra(LocationTrackingService.EXTRA_INTERVAL_SEC, interval)
        ContextCompat.startForegroundService(appContext, intent)
    }

    fun stopTracking() {
        appContext.stopService(Intent(appContext, LocationTrackingService::class.java))
    }

    /**
     * Save the current fix as the start point.
     * The UI checks accuracyAcceptable() first and shows the confirmation dialog when the
     * accuracy is worse than the 30 m gate or missing.
     */
    fun saveStart() {
        val f = fix.value ?: return
        viewModelScope.launch {
            val newSession = trailRecorder.saveStart(f.point) ?: return@launch
            WearSync.push(appContext, newSession)
        }
    }

    fun clear() {
        viewModelScope.launch {
            trailRecorder.clear()
            WearSync.push(appContext, null)
        }
    }

    fun clearFix() {
        LocationBus.clearFix()
    }

    override fun onCleared() {
        headingSensor.stop()
        super.onCleared()
    }
}
