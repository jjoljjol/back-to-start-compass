// Phone side listener: answers a "sync now" request from the watch.

package com.aiorsi.backtostart

import com.aiorsi.backtostart.core.data.SessionStore
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.WearableListenerService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

class PhoneWearListenerService : WearableListenerService() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override fun onMessageReceived(messageEvent: MessageEvent) {
        if (messageEvent.path != WearSync.PATH_REQUEST) return
        scope.launch {
            val session = runCatching { SessionStore(applicationContext).session.first() }.getOrNull()
            WearSync.push(applicationContext, session)
        }
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }
}
