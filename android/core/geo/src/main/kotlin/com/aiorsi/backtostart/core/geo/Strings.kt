// Small UI text table ported from i18n.js. English and Korean keys.

package com.aiorsi.backtostart.core.geo

const val DEFAULT_LANG: String = "en"
val SUPPORTED_LANGS: List<String> = listOf("en", "ko")

object Strings {
    private val en: Map<String, String> = mapOf(
        "app.title" to "Back to Start",
        "clear.title" to "Clear",
        "clear.confirm" to "Clear the saved start point and trail? This cannot be undone.",
        "clear.button" to "Clear",
        "clear.cancel" to "Cancel",
        "start.save" to "Save start point",
        "start.accuracyTitle" to "Accuracy warning",
        "start.accuracyConfirm" to "GPS accuracy is ±{accuracy} m, which is worse than the {gate} m limit. Distance and direction can be wrong with this start point. Save it anyway?",
        "start.accuracyMissing" to "GPS accuracy is not available. Distance and direction can be wrong with this start point. Save it anyway?",
        "start.accuracyOk" to "Save",
        "start.accuracyCancel" to "Cancel",
        "sensor.unreliable" to "Direction sensor is not reliable on this device. The arrow shows the true bearing with north up.",
        "sensor.waiting" to "Waiting for the direction sensor",
        "north.true" to "North reference: true north",
        "north.magnetic" to "North reference: magnetic north",
        "declination.label" to "Declination: {value}",
        "declination.unavailable" to "Declination not applied",
        "safety.notice" to "Not a safety or navigation device. Use it as a simple helper only.",
        "wear.waitingStart" to "Waiting for a start point from the phone",
        "wear.syncButton" to "Sync from phone",
        "tracking.start" to "Start tracking",
        "tracking.stop" to "Stop tracking",
        "status.waitingFix" to "Waiting for a GPS fix",
        "status.noStart" to "No start point saved yet",
        "hint.startTracking" to "Tap \"Start tracking\" first to get your current location, then save it as the start point.",
        "permission.denied" to "Location permission is needed to get your current position. Allow location access in Settings.",
    )

    private val ko: Map<String, String> = mapOf(
        "app.title" to "출발점으로",
        "clear.title" to "지우기",
        "clear.confirm" to "저장된 출발점과 이동 경로를 지울까요? 이 동작은 되돌릴 수 없습니다.",
        "clear.button" to "지우기",
        "clear.cancel" to "취소",
        "start.save" to "출발점 저장",
        "start.accuracyTitle" to "정확도 경고",
        "start.accuracyConfirm" to "GPS 정확도가 ±{accuracy}m로 기준 {gate}m보다 나쁩니다. 이 출발점을 저장하면 거리와 방향이 틀어질 수 있습니다. 그래도 저장할까요?",
        "start.accuracyMissing" to "GPS 정확도를 알 수 없습니다. 이 출발점을 저장하면 거리와 방향이 틀어질 수 있습니다. 그래도 저장할까요?",
        "start.accuracyOk" to "저장",
        "start.accuracyCancel" to "취소",
        "sensor.unreliable" to "이 기기의 방향 센서를 신뢰할 수 없습니다. 화살표는 진북 기준 방위를 표시합니다.",
        "sensor.waiting" to "방향 센서를 기다리는 중",
        "north.true" to "북쪽 기준: 진북 (편각 적용)",
        "north.magnetic" to "북쪽 기준: 자북 (편각 미적용)",
        "declination.label" to "편각: {value}",
        "declination.unavailable" to "편각 미적용",
        "safety.notice" to "안전용·길안내 장치가 아닙니다. 간단한 보조 도구로만 사용하세요.",
        "wear.waitingStart" to "폰에서 출발점을 기다리는 중",
        "wear.syncButton" to "폰에서 동기화",
        "tracking.start" to "추적 시작",
        "tracking.stop" to "추적 중지",
        "status.waitingFix" to "GPS 위치를 기다리는 중",
        "status.noStart" to "저장된 출발점이 없습니다",
        "hint.startTracking" to "「추적 시작」을 누르면 현재 위치를 받아 출발점으로 저장할 수 있습니다.",
        "permission.denied" to "현재 위치를 받으려면 위치 권한이 필요합니다. 설정에서 위치 권한을 허용해 주세요.",
    )

    /** Map a BCP 47 language tag to a supported UI language. */
    fun detectLang(language: String?): String =
        if (language != null && language.trim().lowercase().startsWith("ko")) "ko" else DEFAULT_LANG

    /** Look up a key, fill {name} placeholders, and fall back to English then the key itself. */
    fun t(key: String, lang: String = DEFAULT_LANG, vars: Map<String, String> = emptyMap()): String {
        val table = if (lang == "ko") ko else en
        var text = table[key] ?: en[key] ?: key
        for ((name, value) in vars) {
            text = text.replace("{$name}", value)
        }
        return text
    }
}
