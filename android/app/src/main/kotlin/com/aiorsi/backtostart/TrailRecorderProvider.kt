// One TrailRecorder per app process. The foreground service and the ViewModel share it,
// so trail writes do not depend on an Activity or ViewModel scope.

package com.aiorsi.backtostart

import android.content.Context
import com.aiorsi.backtostart.core.data.SessionStore
import com.aiorsi.backtostart.core.geo.TrailRecorder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob

object TrailRecorderProvider {
    @Volatile
    private var instance: TrailRecorder? = null

    fun get(context: Context): TrailRecorder =
        instance ?: synchronized(this) {
            instance ?: TrailRecorder(
                backend = SessionStore(context.applicationContext),
                scope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
            ).also { instance = it }
        }
}
