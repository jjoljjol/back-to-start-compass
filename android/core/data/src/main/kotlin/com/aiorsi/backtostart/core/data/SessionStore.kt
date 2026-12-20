// Local-only storage for the start point, trail and settings.
// DataStore on this device only. No account, no server, no network call.

package com.aiorsi.backtostart.core.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.aiorsi.backtostart.core.geo.DEFAULT_INTERVAL_SEC
import com.aiorsi.backtostart.core.geo.Session
import com.aiorsi.backtostart.core.geo.SessionBackend
import com.aiorsi.backtostart.core.geo.normalizeIntervalSec
import com.aiorsi.backtostart.core.geo.parseSession
import com.aiorsi.backtostart.core.geo.serializeSession
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.sessionDataStore by preferencesDataStore(name = "back_to_start_compass")

data class AppSettings(
    val intervalSec: Int = DEFAULT_INTERVAL_SEC,
)

class SessionStore(private val context: Context) : SessionBackend {

    private val dataStore = context.sessionDataStore

    val session: Flow<Session?> = dataStore.data.map { prefs ->
        parseSession(prefs[SESSION_TEXT])
    }

    val settings: Flow<AppSettings> = dataStore.data.map { prefs ->
        AppSettings(intervalSec = normalizeIntervalSec(prefs[INTERVAL_SEC]))
    }

    override suspend fun loadSession(): Session? = session.first()

    override suspend fun loadIntervalSec(): Int = settings.first().intervalSec

    /** Save a session locally. Returns false when the session is unusable. */
    override suspend fun saveSession(session: Session): Boolean {
        val text = serializeSession(session)
        if (text.isEmpty()) return false
        dataStore.edit { prefs -> prefs[SESSION_TEXT] = text }
        return true
    }

    override suspend fun clearSession() {
        dataStore.edit { prefs -> prefs.remove(SESSION_TEXT) }
    }

    suspend fun saveSettings(settings: AppSettings) {
        dataStore.edit { prefs -> prefs[INTERVAL_SEC] = normalizeIntervalSec(settings.intervalSec) }
    }

    private companion object {
        val SESSION_TEXT = stringPreferencesKey("session_text")
        val INTERVAL_SEC = intPreferencesKey("interval_sec")
    }
}
