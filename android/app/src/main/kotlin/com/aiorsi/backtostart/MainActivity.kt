package com.aiorsi.backtostart

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.aiorsi.backtostart.core.geo.HeadingSource
import com.aiorsi.backtostart.core.geo.INTERVALS
import com.aiorsi.backtostart.core.geo.START_ACCURACY_GATE_M
import com.aiorsi.backtostart.core.geo.SignalQuality
import com.aiorsi.backtostart.core.geo.Strings
import com.aiorsi.backtostart.core.geo.accuracyAcceptable
import com.aiorsi.backtostart.core.geo.formatAccuracy
import com.aiorsi.backtostart.core.geo.formatDeclination
import com.aiorsi.backtostart.core.geo.formatDistance
import com.aiorsi.backtostart.core.geo.resolveArrow
import com.aiorsi.backtostart.core.geo.sessionStats
import com.aiorsi.backtostart.core.geo.signalFromAccuracy
import java.util.Locale
import kotlin.math.roundToLong

class MainActivity : ComponentActivity() {
    private val viewModel: CompassViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Android 15+ (targetSdk 35+) draws the app edge-to-edge behind the system bars.
        // Draw the Surface behind them and keep the content inside the safe drawing insets.
        enableEdgeToEdge()
        setContent { CompassScreen(viewModel) }
    }
}

private fun signalLabel(quality: SignalQuality, lang: String): String = when (quality) {
    SignalQuality.GOOD -> if (lang == "ko") "GPS 신호: 좋음" else "GPS signal: strong"
    SignalQuality.FAIR -> if (lang == "ko") "GPS 신호: 보통" else "GPS signal: fair"
    SignalQuality.POOR -> if (lang == "ko") "GPS 신호: 약함" else "GPS signal: weak"
    SignalQuality.UNKNOWN -> if (lang == "ko") "GPS 신호: 확인 중" else "GPS signal: —"
}

private fun signalColor(quality: SignalQuality): Color = when (quality) {
    SignalQuality.GOOD -> Color(0xFF15803D)
    SignalQuality.FAIR -> Color(0xFFD97706)
    SignalQuality.POOR -> Color(0xFFDC2626)
    SignalQuality.UNKNOWN -> Color(0xFF64748B)
}

@Composable
private fun CompassScreen(vm: CompassViewModel) {
    val context = LocalContext.current
    val lang = remember { Strings.detectLang(Locale.getDefault().language) }
    val session by vm.session.collectAsStateWithLifecycle()
    val fix by vm.fix.collectAsStateWithLifecycle()
    val tracking by vm.tracking.collectAsStateWithLifecycle()
    val heading by vm.heading.collectAsStateWithLifecycle()
    val intervalSec by vm.intervalSec.collectAsStateWithLifecycle()

    var pendingStart by remember { mutableStateOf(false) }
    var permissionDenied by remember { mutableStateOf(false) }
    var showAccuracyDialog by remember { mutableStateOf(false) }
    var showClearDialog by remember { mutableStateOf(false) }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { result ->
        val granted = result[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            result[Manifest.permission.ACCESS_COARSE_LOCATION] == true
        if (granted) {
            permissionDenied = false
            if (pendingStart) vm.startTracking()
        } else if (pendingStart) {
            // The user declined the location permission prompt: explain what is missing.
            permissionDenied = true
        }
        pendingStart = false
    }

    val current = fix?.point
    val stats = sessionStats(session, current)
    val sensorReliable = heading.reliable
    val arrow = resolveArrow(
        targetTrueDeg = if (stats.bearingDeg.isFinite()) stats.bearingDeg else 0.0,
        sensorHeadingMagneticDeg = if (sensorReliable) heading.magneticDeg else null,
        gpsHeadingTrueDeg = fix?.bearingDeg,
        speed = fix?.speedMps,
        declinationDeg = fix?.declinationDeg,
    )
    val signal = signalFromAccuracy(current?.accuracy)
    val declText = formatDeclination(fix?.declinationDeg, lang).ifEmpty { Strings.t("declination.unavailable", lang) }
    val northText = when {
        arrow.source == HeadingSource.SENSOR && !arrow.declinationApplied -> Strings.t("north.magnetic", lang)
        else -> Strings.t("north.true", lang)
    }
    val hasStart = stats.hasStart
    val hasDistance = hasStart && stats.distanceM.isFinite()

    MaterialTheme {
        Surface(modifier = Modifier.fillMaxSize()) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .windowInsetsPadding(WindowInsets.safeDrawing)
                    .verticalScroll(rememberScrollState())
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    text = "AIorSI",
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.primary,
                )
                Text(
                    text = Strings.t("app.title", lang),
                    style = MaterialTheme.typography.headlineSmall,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                )

                Text(
                    text = if (hasStart) "↑" else "·",
                    fontSize = 110.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (hasStart) MaterialTheme.colorScheme.primary else Color(0xFF94A3B8),
                    modifier = Modifier.rotate(if (hasDistance) arrow.rotation.toFloat() else 0f),
                )

                Text(
                    text = when {
                        !hasStart -> Strings.t("status.noStart", lang)
                        !hasDistance -> Strings.t("status.waitingFix", lang)
                        else -> formatDistance(stats.distanceM)
                    },
                    style = MaterialTheme.typography.headlineMedium,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                )

                Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    Text(formatAccuracy(current?.accuracy), style = MaterialTheme.typography.bodyLarge)
                    Text(
                        text = signalLabel(signal, lang),
                        style = MaterialTheme.typography.bodyLarge,
                        color = signalColor(signal),
                    )
                }

                if (fix == null && !tracking) {
                    Text(
                        text = Strings.t(if (permissionDenied) "permission.denied" else "hint.startTracking", lang),
                        style = MaterialTheme.typography.bodyMedium,
                        color = if (permissionDenied) Color(0xFFD97706) else MaterialTheme.colorScheme.onSurfaceVariant,
                        textAlign = TextAlign.Center,
                    )
                }

                Text(
                    text = northText,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
                Text(
                    text = Strings.t("declination.label", lang, mapOf("value" to declText)),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )

                if (!sensorReliable) {
                    Text(
                        text = Strings.t("sensor.unreliable", lang),
                        style = MaterialTheme.typography.bodyMedium,
                        color = Color(0xFFD97706),
                        textAlign = TextAlign.Center,
                    )
                }

                Spacer(modifier = Modifier.height(4.dp))

                Text(
                    text = if (lang == "ko") "GPS 간격" else "GPS interval",
                    style = MaterialTheme.typography.labelLarge,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (sec in INTERVALS) {
                        if (sec == intervalSec) {
                            Button(onClick = { vm.setInterval(sec) }) { Text("${sec}s") }
                        } else {
                            OutlinedButton(onClick = { vm.setInterval(sec) }) { Text("${sec}s") }
                        }
                    }
                }

                Button(
                    onClick = {
                        val f = fix ?: return@Button
                        if (accuracyAcceptable(f.point.accuracy)) {
                            vm.saveStart()
                        } else {
                            showAccuracyDialog = true
                        }
                    },
                    enabled = fix != null,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(Strings.t("start.save", lang))
                }

                OutlinedButton(
                    onClick = {
                        if (tracking) {
                            vm.stopTracking()
                        } else {
                            val hasFine = ContextCompat.checkSelfPermission(
                                context,
                                Manifest.permission.ACCESS_FINE_LOCATION,
                            ) == PackageManager.PERMISSION_GRANTED
                            val hasCoarse = ContextCompat.checkSelfPermission(
                                context,
                                Manifest.permission.ACCESS_COARSE_LOCATION,
                            ) == PackageManager.PERMISSION_GRANTED
                            if (hasFine || hasCoarse) {
                                permissionDenied = false
                                vm.startTracking()
                            } else {
                                pendingStart = true
                                val perms = mutableListOf(
                                    Manifest.permission.ACCESS_FINE_LOCATION,
                                    Manifest.permission.ACCESS_COARSE_LOCATION,
                                )
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                                    perms.add(Manifest.permission.POST_NOTIFICATIONS)
                                }
                                permissionLauncher.launch(perms.toTypedArray())
                            }
                        }
                    },
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(Strings.t(if (tracking) "tracking.stop" else "tracking.start", lang))
                }

                OutlinedButton(
                    onClick = { showClearDialog = true },
                    enabled = session != null,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(Strings.t("clear.button", lang))
                }

                Text(
                    text = Strings.t("safety.notice", lang),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
        }

        if (showAccuracyDialog) {
            val acc = fix?.point?.accuracy
            val body = if (acc == null) {
                Strings.t("start.accuracyMissing", lang)
            } else {
                Strings.t(
                    "start.accuracyConfirm",
                    lang,
                    mapOf(
                        "accuracy" to acc.roundToLong().toString(),
                        "gate" to START_ACCURACY_GATE_M.roundToLong().toString(),
                    ),
                )
            }
            AlertDialog(
                onDismissRequest = { showAccuracyDialog = false },
                title = { Text(Strings.t("start.accuracyTitle", lang)) },
                text = { Text(body) },
                confirmButton = {
                    TextButton(
                        onClick = {
                            showAccuracyDialog = false
                            vm.saveStart()
                        },
                    ) { Text(Strings.t("start.accuracyOk", lang)) }
                },
                dismissButton = {
                    TextButton(onClick = { showAccuracyDialog = false }) {
                        Text(Strings.t("start.accuracyCancel", lang))
                    }
                },
            )
        }

        if (showClearDialog) {
            AlertDialog(
                onDismissRequest = { showClearDialog = false },
                title = { Text(Strings.t("clear.title", lang)) },
                text = { Text(Strings.t("clear.confirm", lang)) },
                confirmButton = {
                    TextButton(
                        onClick = {
                            showClearDialog = false
                            vm.clear()
                        },
                    ) { Text(Strings.t("clear.button", lang)) }
                },
                dismissButton = {
                    TextButton(onClick = { showClearDialog = false }) {
                        Text(Strings.t("clear.cancel", lang))
                    }
                },
            )
        }
    }
}
