// Phone side of the Wear OS Data Layer sync.
// The start point is stored as a Data Layer item. The path prefix constant must match
// the Wear module (WearData.kt). Data Layer runs over the paired watch link, not the internet.

package com.aiorsi.backtostart

import android.content.Context
import com.aiorsi.backtostart.core.geo.Session
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable

object WearSync {
    const val PATH_START = "/backtostart/start"
    const val PATH_REQUEST = "/backtostart/request"

    /** Push the current start point to the paired watch. `session = null` clears it on the watch. */
    fun push(context: Context, session: Session?) {
        val request = PutDataMapRequest.create(PATH_START).apply {
            dataMap.putBoolean("hasStart", session != null)
            dataMap.putLong("updatedAt", System.currentTimeMillis())
            if (session != null) {
                dataMap.putDouble("lat", session.start.lat)
                dataMap.putDouble("lon", session.start.lon)
                session.start.accuracy?.let { dataMap.putDouble("accuracy", it) }
                dataMap.putLong("time", session.start.time)
            }
        }.asPutDataRequest().setUrgent()
        Wearable.getDataClient(context).putDataItem(request).addOnFailureListener {
            // Local-only sync. If no watch is paired, the phone still works.
        }
    }
}
