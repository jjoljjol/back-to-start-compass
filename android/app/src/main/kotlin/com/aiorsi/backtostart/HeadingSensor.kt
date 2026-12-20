// Absolute device heading from TYPE_ROTATION_VECTOR with the sensor accuracy gate.
// The rotation vector is a fused absolute orientation (magnetometer + accelerometer).
// No relative alpha fallback: an unreliable sensor is reported as unreliable.

package com.aiorsi.backtostart

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import com.aiorsi.backtostart.core.geo.normalizeDeg
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlin.math.roundToInt

data class HeadingState(
    val magneticDeg: Double? = null,
    val accuracyStatus: Int = SensorManager.SENSOR_STATUS_UNRELIABLE,
    val sensorAvailable: Boolean = true,
)

/** True only when the direction sensor exists, its accuracy is MEDIUM or better, and a reading arrived. */
val HeadingState.reliable: Boolean
    get() = sensorAvailable &&
        accuracyStatus >= SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM &&
        magneticDeg != null

class HeadingSensor(context: Context) : SensorEventListener {

    private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
    private val rotationVector: Sensor? = sensorManager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)

    private val rotationMatrix = FloatArray(9)
    private val orientation = FloatArray(3)

    private val _state = MutableStateFlow(HeadingState(sensorAvailable = rotationVector != null))
    val state: StateFlow<HeadingState> = _state.asStateFlow()

    fun start() {
        val sensor = rotationVector ?: return
        sensorManager.registerListener(this, sensor, SensorManager.SENSOR_DELAY_UI)
    }

    fun stop() {
        sensorManager.unregisterListener(this)
    }

    override fun onSensorChanged(event: SensorEvent) {
        if (event.sensor.type != Sensor.TYPE_ROTATION_VECTOR) return
        SensorManager.getRotationMatrixFromVector(rotationMatrix, event.values)
        SensorManager.getOrientation(rotationMatrix, orientation)
        // getOrientation azimuth is clockwise from magnetic north, in radians.
        val azimuthDeg = normalizeDeg(Math.toDegrees(orientation[0].toDouble()))
        _state.update { it.copy(magneticDeg = azimuthDeg) }
    }

    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
        if (sensor?.type == Sensor.TYPE_ROTATION_VECTOR) {
            _state.update { it.copy(accuracyStatus = accuracy) }
        }
    }

    companion object {
        fun accuracyLabel(status: Int): String = when (status) {
            SensorManager.SENSOR_STATUS_ACCURACY_HIGH -> "high"
            SensorManager.SENSOR_STATUS_ACCURACY_MEDIUM -> "medium"
            SensorManager.SENSOR_STATUS_ACCURACY_LOW -> "low"
            else -> "unreliable"
        }
    }
}

/** Compass accuracy status from the rotation vector sensor, as a small debug label. */
internal fun HeadingState.accuracyPercent(): Int {
    val levels = SensorManager.SENSOR_STATUS_ACCURACY_HIGH - SensorManager.SENSOR_STATUS_UNRELIABLE
    val clamped = accuracyStatus.coerceIn(SensorManager.SENSOR_STATUS_UNRELIABLE, SensorManager.SENSOR_STATUS_ACCURACY_HIGH)
    return ((clamped.toDouble() / levels) * 100.0).roundToInt()
}
