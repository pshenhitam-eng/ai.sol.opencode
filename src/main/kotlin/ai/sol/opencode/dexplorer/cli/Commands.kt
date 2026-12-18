package ai.sol.opencode.dexplorer.cli

import ai.sol.opencode.dexplorer.apk.Manifest
import ai.sol.opencode.dexplorer.apk.ManifestInfo
import ai.sol.opencode.dexplorer.output.Json
import java.nio.file.Files
import java.nio.file.Paths
import java.nio.file.StandardCopyOption

object Commands {
    private data class Totals(
        val classes: Int = 0,
        val methods: Int = 0,
        val fields: Int = 0,
        val strings: Int = 0,
    ) {
        operator fun plus(other: Totals): Totals = Totals(
            classes + other.classes,
            methods + other.methods,
            fields + other.fields,
            strings + other.strings,
        )
    }

    fun formatSize(bytes: Long): String = when {
        bytes >= 1024L * 1024L -> "%.1f MB".format(bytes / 1024.0 / 1024.0)
        bytes >= 1024L -> "%.1f KB".format(bytes / 1024.0)
        else -> "$bytes B"
    }

    private fun Number.grouped(): String = "%,d".format(this.toLong())

    private fun manifestOf(src: Source): ManifestInfo {
        val apk = src.apk ?: throw CliError("AndroidManifest.xml hanya ada di APK, bukan berkas DEX")
        val data = apk.read("AndroidManifest.xml") ?: throw CliError("AndroidManifest.xml tidak ditemukan di APK")
        return Manifest.parse(data)
    }

    fun info(raw: List<String>) {
        val args = Args(raw, flagOptions = setOf("json"))
        val path = args.requirePositional(0, "berkas")
        openSource(path).use { src ->
            val manifest = src.apk?.read("AndroidManifest.xml")?.let { data ->
                runCatching { Manifest.parse(data) }.getOrNull()
            }
            val totals = src.dexes.fold(Totals()) { acc, dex ->
                acc + Totals(
                    dex.header.classDefsSize,
                    dex.header.methodIdsSize,
                    dex.header.fieldIdsSize,
                    dex.header.stringIdsSize,
                )
            }

            if (args.has("json")) {
                val dexItems = src.dexes.map { dex ->
                    Json.obj(
                        "name" to Json.str(dex.name),
                        "version" to Json.str(dex.header.version),
                        "size" to Json.num(dex.header.fileSize),
                        "classes" to Json.num(dex.header.classDefsSize),
                        "methods" to Json.num(dex.header.methodIdsSize),
                        "fields" to Json.num(dex.header.fieldIdsSize),
                        "strings" to Json.num(dex.header.stringIdsSize),
                    )
                }
                val manifestJson = manifest?.let { m ->
                    Json.obj(
                        "package" to Json.str(m.packageName),
                        "versionName" to Json.str(m.versionName),
                        "versionCode" to Json.str(m.versionCode),
                        "minSdk" to Json.str(m.minSdk),
                        "targetSdk" to Json.str(m.targetSdk),
                        "permissions" to Json.array(m.permissions.map { Json.str(it) }),
                        "activities" to Json.array(m.activities.map { Json.str(it) }),
                        "services" to Json.array(m.services.map { Json.str(it) }),
                        "receivers" to Json.array(m.receivers.map { Json.str(it) }),
                        "providers" to Json.array(m.providers.map { Json.str(it) }),
                        "debuggable" to Json.bool(m.debuggable),
                        "allowBackup" to Json.bool(m.allowBackup),
                    )
                } ?: "null"
                println(
                    Json.obj(
                        "path" to Json.str(src.path.toString()),
                        "type" to Json.str(if (src.isApk) "apk" else "dex"),
                        "size" to Json.num(Files.size(src.path)),
                        "classes" to Json.num(totals.classes),
                        "methods" to Json.num(totals.methods),
                        "fields" to Json.num(totals.fields),
                        "strings" to Json.num(totals.strings),
                        "dex" to Json.array(dexItems),
                        "manifest" to manifestJson,
                        "resources" to Json.num(src.apk?.resourceEntries()?.size ?: 0),
                        "assets" to Json.num(src.apk?.assetEntries()?.size ?: 0),
                    )
                )
                return
            }

            println("Berkas   : ${src.path} (${formatSize(Files.size(src.path))})")
            println("Jenis    : ${if (src.isApk) "APK" else "DEX"}")
            println("DEX      : ${src.dexes.size} berkas (${src.dexes.joinToString(", ") { it.name }})")
            if (!src.isApk) println("Versi DEX: ${src.dexes.first().header.version}")
            println("Kelas    : ${totals.classes.grouped()}")
            println("Metode   : ${totals.methods.grouped()}")
            println("Field    : ${totals.fields.grouped()}")
            println("String   : ${totals.strings.grouped()}")
            manifest?.let { m ->
                val version = listOfNotNull(m.versionName, m.versionCode?.let { "(versionCode $it)" }).joinToString(" ")
                println("Manifest : ${m.packageName ?: "-"}${if (version.isNotEmpty()) " $version" else ""}")
                if (m.minSdk != null || m.targetSdk != null) {
                    println("SDK      : min ${m.minSdk ?: "?"}, target ${m.targetSdk ?: "?"}")
                }
                println("Izin     : ${m.permissions.size}")
                println("Komponen : ${m.activities.size} aktivitas, ${m.services.size} service, ${m.receivers.size} receiver, ${m.providers.size} provider")
                if (m.debuggable) println("Catatan  : APK debuggable")
            }
            src.apk?.let { apk ->
                println("Res      : ${apk.resourceEntries().size.grouped()} entri")
                println("Assets   : ${apk.assetEntries().size.grouped()} entri")
                println("Lib      : ${apk.libEntries().size.grouped()} entri")
            }
        }
    }

    fun manifest(raw: List<String>) {
        val args = Args(raw, flagOptions = setOf("json"))
        val path = args.requirePositional(0, "berkas")
        openSource(path).use { src ->
            val m = manifestOf(src)
            if (args.has("json")) {
                println(
                    Json.obj(
                        "package" to Json.str(m.packageName),
                        "versionName" to Json.str(m.versionName),
                        "versionCode" to Json.str(m.versionCode),
                        "minSdk" to Json.str(m.minSdk),
                        "targetSdk" to Json.str(m.targetSdk),
                        "permissions" to Json.array(m.permissions.map { Json.str(it) }),
                        "activities" to Json.array(m.activities.map { Json.str(it) }),
                        "services" to Json.array(m.services.map { Json.str(it) }),
                        "receivers" to Json.array(m.receivers.map { Json.str(it) }),
                        "providers" to Json.array(m.providers.map { Json.str(it) }),
                        "applicationLabel" to Json.str(m.applicationLabel),
                        "debuggable" to Json.bool(m.debuggable),
                        "allowBackup" to Json.bool(m.allowBackup),
                    )
                )
                return
            }
            println("Paket        : ${m.packageName ?: "-"}")
            println("Versi        : ${m.versionName ?: "-"}${m.versionCode?.let { " (code $it)" } ?: ""}")
            println("Min SDK      : ${m.minSdk ?: "-"}")
            println("Target SDK   : ${m.targetSdk ?: "-"}")
            println("Label        : ${m.applicationLabel ?: "-"}")
            println("Debuggable   : ${if (m.debuggable) "ya" else "tidak"}")
            println("Allow backup : ${m.allowBackup?.let { if (it) "ya" else "tidak" } ?: "tidak diketahui"}")
            if (m.permissions.isNotEmpty()) {
                println("Izin (${m.permissions.size}):")
                m.permissions.forEach { println("  - $it") }
            }
            if (m.activities.isNotEmpty()) {
                println("Aktivitas (${m.activities.size}):")
                m.activities.forEach { println("  - $it") }
            }
            if (m.services.isNotEmpty()) {
                println("Service (${m.services.size}):")
                m.services.forEach { println("  - $it") }
            }
            if (m.receivers.isNotEmpty()) {
                println("Receiver (${m.receivers.size}):")
                m.receivers.forEach { println("  - $it") }
            }
            if (m.providers.isNotEmpty()) {
                println("Provider (${m.providers.size}):")
                m.providers.forEach { println("  - $it") }
            }
        }
    }

    fun permissions(raw: List<String>) {
        val args = Args(raw, flagOptions = setOf("json"))
        val path = args.requirePositional(0, "berkas")
        openSource(path).use { src ->
            val permissions = manifestOf(src).permissions
            if (args.has("json")) {
                println(Json.array(permissions.map { Json.str(it) }))
            } else if (permissions.isEmpty()) {
                println("Tidak ada izin.")
            } else {
                permissions.forEach(::println)
            }
        }
    }

    fun dexes(raw: List<String>) {
        val args = Args(raw, flagOptions = setOf("json"))
        val path = args.requirePositional(0, "berkas")
        openSource(path).use { src ->
            if (args.has("json")) {
                val items = src.dexes.map { dex ->
                    Json.obj(
                        "name" to Json.str(dex.name),
                        "size" to Json.num(dex.header.fileSize),
                        "classes" to Json.num(dex.header.classDefsSize),
                        "methods" to Json.num(dex.header.methodIdsSize),
                        "fields" to Json.num(dex.header.fieldIdsSize),
                        "strings" to Json.num(dex.header.stringIdsSize),
                    )
                }
                println(Json.array(items))
                return
            }
            println("%-18s %10s %9s %9s %9s %9s".format("Nama", "Ukuran", "Kelas", "Metode", "Field", "String"))
            src.dexes.forEach { dex ->
                val h = dex.header
                println(
                    "%-18s %10s %9s %9s %9s %9s".format(
                        dex.name,
                        formatSize(h.fileSize),
                        h.classDefsSize.grouped(),
                        h.methodIdsSize.grouped(),
                        h.fieldIdsSize.grouped(),
                        h.stringIdsSize.grouped(),
                    )
                )
            }
        }
    }

    private fun categorySelected(name: String, args: Args, defaults: Set<String>): Boolean {
        val explicit = listOf("res", "assets", "lib", "manifest", "dex").filter { args.has(it) }.toSet()
        val categories = if (args.has("all") || explicit.isEmpty()) defaults else explicit
        return when {
            name.startsWith("res/") -> "res" in categories
            name.startsWith("assets/") -> "assets" in categories
            name.startsWith("lib/") -> "lib" in categories
            Regex("classes\\d*\\.dex").matches(name) -> "dex" in categories
            name == "AndroidManifest.xml" || name == "resources.arsc" -> "manifest" in categories
            else -> args.has("all")
        }
    }

    fun resources(raw: List<String>) {
        val args = Args(
            raw,
            valueOptions = setOf("q", "query", "limit"),
            flagOptions = setOf("json", "res", "assets", "lib", "manifest", "dex", "all"),
        )
        val path = args.requirePositional(0, "berkas")
        val matcher = Matcher(args.value("q", "query"), false)
        val limit = args.limit()
        openSource(path).use { src ->
            val apk = src.apk ?: throw CliError("Perintah resources hanya untuk APK")
            val entries = apk.entries
                .filter { !it.isDirectory && matcher.matches(it.name) && categorySelected(it.name, args, setOf("res", "assets", "lib", "manifest")) }
                .sortedBy { it.name }
            val shown = entries.take(limit)
            if (args.has("json")) {
                println(
                    Json.array(
                        shown.map {
                            Json.obj(
                                "name" to Json.str(it.name),
                                "size" to Json.num(it.size),
                                "compressed" to Json.num(it.compressedSize),
                            )
                        }
                    )
                )
                return
            }
            shown.forEach { println("%-60s %10s".format(it.name, formatSize(it.size))) }
            if (entries.size > shown.size) {
                System.err.println("... ${shown.size} dari ${entries.size} entri ditampilkan (--limit 0 untuk semua)")
            }
            if (entries.isEmpty()) println("Tidak ada entri yang cocok.")
        }
    }

    fun extract(raw: List<String>) {
        val args = Args(
            raw,
            valueOptions = setOf("o", "out"),
            flagOptions = setOf("all", "dex", "res", "assets", "lib", "manifest"),
        )
        val path = args.requirePositional(0, "berkas")
        openSource(path).use { src ->
            val out = Paths.get(
                args.value("o", "out")
                    ?: (src.path.fileName.toString().substringBeforeLast('.') + "_extracted")
            )
            Files.createDirectories(out)

            val apk = src.apk
            if (apk == null) {
                val target = out.resolve(src.path.fileName)
                Files.copy(src.path, target, StandardCopyOption.REPLACE_EXISTING)
                println("Diekstrak 1 berkas -> $out")
                return
            }

            val entries = apk.entries.filter {
                !it.isDirectory && categorySelected(it.name, args, setOf("res", "assets", "lib", "manifest", "dex"))
            }
            val outRoot = out.normalize()
            for (entry in entries) {
                val target = outRoot.resolve(entry.name).normalize()
                if (!target.startsWith(outRoot)) {
                    throw CliError("Entri ZIP berbahaya (path traversal): ${entry.name}")
                }
                target.parent?.let { Files.createDirectories(it) }
                Files.write(target, apk.read(entry))
            }
            println("Diekstrak ${entries.size} entri -> $out")
        }
    }
}
