// Foreground location service: FusedLocationProvider HIGH_ACCURACY at 1/5/10 s.
// The service keeps a location notification visible while tracking is on.
// Location stays on the device; nothing is sent to a server.

package com.aiorsi.backtostart

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.hardware.GeomagneticField
import android.os.Build
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.aiorsi.backtostart.core.geo.DEFAULT_INTERVAL_SEC
import com.aiorsi.backtostart.core.geo.GeoPoint
import com.aiorsi.backtostart.core.geo.isValidPoint
import com.aiorsi.backtostart.core.geo.normalizeDeclination
import com.aiorsi.backtostart.core.geo.normalizeIntervalSec
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Latest GPS fix with its local geomagnetic declination. */
data class LocationFix(
    val point: GeoPoint,
    val speedMps: Double?,
    val bearingDeg: Double?,
    val declinationDeg: Double?,
)

/** In-process bus between the foreground service and the UI. No persistence here. */
object LocationBus {
    private val _fix = MutableStateFlow<LocationFix?>(null)
    val fix: StateFlow<LocationFix?> = _fix.asStateFlow()

    private val _tracking = MutableStateFlow(false)
    val tracking: StateFlow<Boolean> = _tracking.asStateFlow()

    internal fun publishFix(fix: LocationFix) {
        _fix.value = fix
    }

    internal fun setTracking(value: Boolean) {
        _tracking.value = value
    }

    internal fun clearFix() {
        _fix.value = null
    }
}

class LocationTrackingService : Service() {

    private lateinit var fused: FusedLocationProviderClient
    private val trailRecorder by lazy { TrailRecorderProvider.get(applicationContext) }
    private var intervalSec: Int = DEFAULT_INTERVAL_SEC

    private val callback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            val loc = result.lastLocation ?: return
            val timeMs = if (loc.time > 0L) loc.time else System.currentTimeMillis()
            val alt = if (loc.hasAltitude()) loc.altitude else 0.0
            val declination = try {
                GeomagneticField(
                    loc.latitude.toFloat(),
                    loc.longitude.toFloat(),
                    alt.toFloat(),
                    timeMs,
                ).declination.toDouble()
            } catch (_: Exception) {
                null
            }
            val point = GeoPoint(
                lat = loc.latitude,
                lon = loc.longitude,
                accuracy = if (loc.hasAccuracy()) loc.accuracy.toDouble() else null,
                time = timeMs,
                altitude = if (loc.hasAltitude()) loc.altitude else null,
            )
            if (!isValidPoint(point)) return
            trailRecorder.onFix(point, intervalSec)
            LocationBus.publishFix(
                LocationFix(
                    point = point,
                    speedMps = if (loc.hasSpeed()) loc.speed.toDouble() else null,
                    bearingDeg = if (loc.hasBearing()) loc.bearing.toDouble() else null,
                    declinationDeg = normalizeDeclination(declination),
                ),
            )
        }
    }

    override fun onCreate() {
        super.onCreate()
        fused = LocationServices.getFusedLocationProviderClient(this)
        createNotificationChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        intervalSec = normalizeIntervalSec(intent?.getIntExtra(EXTRA_INTERVAL_SEC, DEFAULT_INTERVAL_SEC))
        if (!hasLocationPermission()) {
            stopSelf()
            return START_NOT_STICKY
        }
        startAsForeground()
        requestUpdates()
        LocationBus.setTracking(true)
        return START_STICKY
    }

    override fun onDestroy() {
        if (::fused.isInitialized) {
            fused.removeLocationUpdates(callback)
        }
        LocationBus.setTracking(false)
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun hasLocationPermission(): Boolean {
        val fine = ContextCompat.checkSelfPermission(this, android.Manifest.permission.ACCESS_FINE_LOCATION)
        val coarse = ContextCompat.checkSelfPermission(this, android.Manifest.permission.ACCESS_COARSE_LOCATION)
        return fine == PackageManager.PERMISSION_GRANTED || coarse == PackageManager.PERMISSION_GRANTED
    }

    private fun requestUpdates() {
        val periodMs = intervalSec * 1000L
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, periodMs)
            .setMinUpdateIntervalMillis(periodMs)
            .setMinUpdateDistanceMeters(0f)
            .build()
        try {
            fused.requestLocationUpdates(request, callback, Looper.getMainLooper())
        } catch (_: SecurityException) {
            stopSelf()
        }
    }

    private fun buildNotification(): Notification {
        val openApp = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_compass)
            .setContentTitle(getString(R.string.app_name))
            .setContentText(getString(R.string.tracking_notification_text, intervalSec))
            .setContentIntent(openApp)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .build()
    }

    private fun startAsForeground() {
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun createNotificationChannel() {
        val manager = getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.tracking_channel_name),
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = getString(R.string.tracking_channel_description)
        }
        manager.createNotificationChannel(channel)
    }

    companion object {
        const val EXTRA_INTERVAL_SEC = "interval_sec"
        private const val CHANNEL_ID = "back_to_start_tracking"
        private const val NOTIFICATION_ID = 1001
    }
}
