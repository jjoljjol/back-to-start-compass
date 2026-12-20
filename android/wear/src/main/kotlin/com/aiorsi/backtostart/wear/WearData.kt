// Wear side helpers for the Data Layer start-point item.
// Path constants must match the phone module (WearSync.kt).

package com.aiorsi.backtostart.wear

import android.net.Uri
import com.aiorsi.backtostart.core.geo.GeoPoint
import com.aiorsi.backtostart.core.geo.cleanPoint
import com.google.android.gms.wearable.DataMap

object WearData {
    const val PATH_START = "/backtostart/start"
    const val PATH_REQUEST = "/backtostart/request"

    fun startCollectionUri(): Uri = Uri.parse("wear://*$PATH_START")

    fun readStart(dataMap: DataMap): GeoPoint? {
        if (!dataMap.getBoolean("hasStart", false)) return null
        val lat = dataMap.getDouble("lat", Double.NaN)
        val lon = dataMap.getDouble("lon", Double.NaN)
        val accuracy = if (dataMap.containsKey("accuracy")) dataMap.getDouble("accuracy") else null
        val time = dataMap.getLong("time", 0L)
        return cleanPoint(
            GeoPoint(
                lat = lat,
                lon = lon,
                accuracy = accuracy?.takeIf { it.isFinite() },
                time = time,
            ),
        )
    }
}
