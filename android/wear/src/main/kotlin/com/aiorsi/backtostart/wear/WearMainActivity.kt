// Wear OS compass: wrist arrow (start bearing - current heading), distance, accuracy ±m.
// The start point arrives from the phone over the Wear Data Layer API.

package com.aiorsi.backtostart.wear

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.hardware.GeomagneticField
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Bundle
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import com.aiorsi.backtostart.core.geo.GeoPoint
import com.aiorsi.backtostart.core.geo.HeadingSource
import com.aiorsi.backtostart.core.geo.Strings
import com.aiorsi.backtostart.core.geo.bearingDeg
import com.aiorsi.backtostart.core.geo.cleanPoint
import com.aiorsi.backtostart.core.geo.formatAccuracy
import com.aiorsi.backtostart.core.geo.formatDeclination
import com.aiorsi.backtostart.core.geo.formatDistance
import com.aiorsi.backtostart.core.geo.haversineMeters
import com.aiorsi.backtostart.core.geo.normalizeDeclination
import com.aiorsi.backtostart.core.geo.normalizeDeg
import com.aiorsi.backtostart.core.geo.resolveArrow
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.android.gms.wearable.DataClient
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable
import java.util.Locale
import kotlin.math.roundToInt

data class WearFix(
    val point: GeoPoint,
    val speedMps: Double?,
    val bearingDeg: Double?,
    val declinationDeg: Double?,
)

class WearMainActivity : ComponentActivity() {

    private lateinit var fused: FusedLocationProviderClient
    private lateinit var sensorManager: SensorManager
    private var rotationVector: Sensor? = null
    private val rotationMatrix = FloatArray(9)
    private val orientation = FloatArray(3)

    private val startState = mutableStateOf<GeoPoint?>(null)
    private val fixState = mutableStateOf<WearFix?>(null)
    private val headingState = mutableStateOf<Double?>(null)
    private val sensorAvailableState = mutableStateOf(true)
    private val sensorReliableState = mutableStateOf(false)
    private var askedLocationPermission = false

    private val dataListener = DataClient.OnDataChangedListener { events ->
        for (event in events) {
            if (event.dataItem.uri.path == WearData.PATH_START) {
                startState.value = WearData.readStart(DataMapItem.fromDataItem(event.dataItem).dataMap)
            }
        }
    }

    private val locationCallback = object : LocationCallback() {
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
            val point = cleanPoint(
                GeoPoint(
                    lat = loc.latitude,
                    lon = loc.longitude,
                    accuracy = if (loc.hasAccuracy()) loc.accuracy.toDouble() else null,
                    time = timeMs,
                    altitude = if (loc.hasAltitude()) loc.altitude else null,
                ),
            ) ?: return
            fixState.value = WearFix(
                point = point,
                speedMps = if (loc.hasSpeed()) loc.speed.toDouble() else null,
                bearingDeg = if (loc.hasBearing()) loc.bearing.toDouble() else null,
                declinationDeg = normalizeDeclination(declination),
            )
        }
    }

    private val sensorListener = object : SensorEventListener {
        override fun onSensorChanged(event: SensorEvent) {
            if (event.sensor.type != Sensor.TYPE_ROTATION_VECTOR) return
            SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values)
            SensorManager.getOrientation(rotationMatrix, orientation)
            // getOrientation azimuth is clockwise from magnetic north, in radians.
            headingState.value = normalizeDeg(Math.toDegrees(orientation[0].toDouble()))
        }

        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
            if (sensor?.type == Sensor.TYPE_ROTATION_VECTOR) {
                sensorReliableState.value = accuracy >= SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM
            }
        }
    }

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { result ->
        if (result.values.any { it }) subscribeLocation()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        fused = LocationServices.getFusedLocationProviderClient(this)
        sensorManager = getSystemService(Context.SENSOR_SERVICE) as SensorManager
        rotationVector = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
        sensorAvailableState.value = rotationVector != null
        val lang = Strings.detectLang(Locale.getDefault().language)
        setContent {
            WearScreen(
                lang = lang,
                start = startState.value,
                fix = fixState.value,
                headingMagneticDeg = headingState.value,
                sensorAvailable = sensorAvailableState.value,
                sensorReliable = sensorReliableState.value,
                onSync = { requestSyncFromPhone() },
            )
        }
    }

    override fun onResume() {
        super.onResume()
        rotationVector?.let {
            sensorManager.registerListener(sensorListener, it, SensorManager.SENSOR_DELAY_UI)
        }
        Wearable.getDataClient(this).addListener(dataListener).addOnFailureListener { }
        readStartFromDataLayer()
        if (hasLocationPermission()) {
            subscribeLocation()
        } else if (!askedLocationPermission) {
            askedLocationPermission = true
            permissionLauncher.launch(
                arrayOf(
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION,
                ),
            )
        }
    }

    override fun onPause() {
        super.onPause()
        sensorManager.unregisterListener(sensorListener)
        Wearable.getDataClient(this).removeListener(dataListener)
        fused.removeLocationUpdates(locationCallback)
    }

    private fun hasLocationPermission(): Boolean {
        val fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION)
        val coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION)
        return fine == PackageManager.PERMISSION_GRANTED || coarse == PackageManager.PERMISSION_GRANTED
    }

    private fun subscribeLocation() {
        if (!hasLocationPermission()) return
        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 5_000L)
            .setMinUpdateIntervalMillis(5_000L)
            .build()
        try {
            fused.requestLocationUpdates(request, locationCallback, Looper.getMainLooper())
        } catch (_: SecurityException) {
            // Permission was revoked between the check and the request.
        }
    }

    private fun readStartFromDataLayer() {
        Wearable.getDataClient(this).getDataItems(WearData.startCollectionUri())
            .addOnSuccessListener { buffer ->
                try {
                    var found: GeoPoint? = null
                    for (item in buffer) {
                        found = WearData.readStart(DataMapItem.fromDataItem(item).dataMap)
                    }
                    startState.value = found
                } finally {
                    buffer.release()
                }
            }
            .addOnFailureListener { }
    }

    private fun requestSyncFromPhone() {
        Wearable.getNodeClient(this).connectedNodes.addOnSuccessListener { nodes ->
            for (node in nodes) {
                Wearable.getMessageClient(this)
                    .sendMessage(node.id, WearData.PATH_REQUEST, ByteArray(0))
                    .addOnFailureListener { }
            }
        }.addOnFailureListener { }
    }
}

@Composable
private fun WearScreen(
    lang: String,
    start: GeoPoint?,
    fix: WearFix?,
    headingMagneticDeg: Double?,
    sensorAvailable: Boolean,
    sensorReliable: Boolean,
    onSync: () -> Unit,
) {
    val point = fix?.point
    val distanceM = if (start != null && point != null) haversineMeters(point, start) else Double.NaN
    val targetBearing = if (start != null && point != null) bearingDeg(point, start) else Double.NaN
    val sensorUsable = sensorAvailable && sensorReliable && headingMagneticDeg != null
    val arrow = resolveArrow(
        targetTrueDeg = if (targetBearing.isFinite()) targetBearing else 0.0,
        sensorHeadingMagneticDeg = if (sensorUsable) headingMagneticDeg else null,
        gpsHeadingTrueDeg = fix?.bearingDeg,
        speed = fix?.speedMps,
        declinationDeg = fix?.declinationDeg,
    )
    val declText = formatDeclination(fix?.declinationDeg).ifEmpty { Strings.t("declination.unavailable", lang) }
    val northKey = if (arrow.source == HeadingSource.SENSOR && !arrow.declinationApplied) "north.magnetic" else "north.true"

    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Color(0xFF22C55E),
            background = Color(0xFF0B1220),
            surface = Color(0xFF0B1220),
            onSurface = Color(0xFFF1F5F9),
        ),
    ) {
        Surface(modifier = Modifier.fillMaxSize()) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
            ) {
                Text(text = "AIorSI", fontSize = 10.sp, color = MaterialTheme.colorScheme.primary)

                if (start == null) {
                    Text(
                        text = Strings.t("wear.waitingStart", lang),
                        fontSize = 13.sp,
                        textAlign = TextAlign.Center,
                    )
                } else {
                    Text(
                        text = "↑",
                        fontSize = 56.sp,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.rotate(if (distanceM.isFinite()) arrow.rotation.toFloat() else 0f),
                    )
                    Text(
                        text = if (distanceM.isFinite()) formatDistance(distanceM) else Strings.t("status.waitingFix", lang),
                        fontSize = 22.sp,
                        fontWeight = FontWeight.Bold,
                        textAlign = TextAlign.Center,
                    )
                    Text(text = formatAccuracy(point?.accuracy), fontSize = 14.sp)
                    Text(text = northKey.let { Strings.t(it, lang) }, fontSize = 9.sp, color = Color(0xFF94A3B8), textAlign = TextAlign.Center)
                }

                if (!sensorUsable) {
                    Text(
                        text = Strings.t("sensor.unreliable", lang),
                        fontSize = 10.sp,
                        color = Color(0xFFF59E0B),
                        textAlign = TextAlign.Center,
                    )
                }

                Text(text = declText, fontSize = 10.sp, color = Color(0xFF94A3B8), textAlign = TextAlign.Center)

                Button(
                    onClick = onSync,
                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                ) {
                    Text(text = Strings.t("wear.syncButton", lang), fontSize = 11.sp)
                }
            }
        }
    }
}
