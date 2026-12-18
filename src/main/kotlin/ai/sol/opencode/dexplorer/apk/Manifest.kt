package ai.sol.opencode.dexplorer.apk

import ai.sol.opencode.dexplorer.axml.Axml
import ai.sol.opencode.dexplorer.axml.AxmlElement

data class ManifestInfo(
    val packageName: String?,
    val versionName: String?,
    val versionCode: String?,
    val minSdk: String?,
    val targetSdk: String?,
    val permissions: List<String>,
    val activities: List<String>,
    val services: List<String>,
    val receivers: List<String>,
    val providers: List<String>,
    val applicationLabel: String?,
    val debuggable: Boolean,
    val allowBackup: Boolean?,
)

/** Ringkasan AndroidManifest.xml biner. */
object Manifest {
    const val ANDROID_NS = "http://schemas.android.com/apk/res/android"

    fun parse(data: ByteArray): ManifestInfo {
        val root = Axml.parse(data)
        require(root.name == "manifest") { "Root AXML bukan <manifest> (ditemukan <${root.name}>)" }

        val permissions = mutableListOf<String>()
        val activities = mutableListOf<String>()
        val services = mutableListOf<String>()
        val receivers = mutableListOf<String>()
        val providers = mutableListOf<String>()
        var label: String? = null
        var debuggable = false
        var allowBackup: Boolean? = null
        var minSdk: String? = null
        var targetSdk: String? = null

        fun walk(element: AxmlElement) {
            when (element.name) {
                "application" -> {
                    label = element.attribute("label", ANDROID_NS)?.let { attr ->
                        if (attr.isReference) attr.stringValue else attr.rawValue ?: attr.stringValue
                    }
                    debuggable = element.value("debuggable", ANDROID_NS) == "true"
                    allowBackup = element.value("allowBackup", ANDROID_NS)?.let { it == "true" }
                }
                "uses-permission", "uses-permission-sdk-23" ->
                    element.value("name", ANDROID_NS)?.let { permissions += it }
                "uses-sdk" -> {
                    minSdk = element.value("minSdkVersion", ANDROID_NS)
                    targetSdk = element.value("targetSdkVersion", ANDROID_NS)
                }
                "activity", "activity-alias" -> element.value("name", ANDROID_NS)?.let { activities += it }
                "service" -> element.value("name", ANDROID_NS)?.let { services += it }
                "receiver" -> element.value("name", ANDROID_NS)?.let { receivers += it }
                "provider" -> element.value("name", ANDROID_NS)?.let { providers += it }
            }
            element.children.forEach(::walk)
        }
        walk(root)

        return ManifestInfo(
            packageName = root.attribute("package")?.stringValue,
            versionName = root.value("versionName", ANDROID_NS),
            versionCode = root.value("versionCode", ANDROID_NS),
            minSdk = minSdk,
            targetSdk = targetSdk,
            permissions = permissions.distinct(),
            activities = activities.distinct(),
            services = services.distinct(),
            receivers = receivers.distinct(),
            providers = providers.distinct(),
            applicationLabel = label,
            debuggable = debuggable,
            allowBackup = allowBackup,
        )
    }
}
