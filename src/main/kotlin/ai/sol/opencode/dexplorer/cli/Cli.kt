package ai.sol.opencode.dexplorer.cli

import ai.sol.opencode.dexplorer.VERSION
import ai.sol.opencode.dexplorer.apk.ApkArchive
import ai.sol.opencode.dexplorer.dex.DexFile
import java.nio.file.Path
import java.nio.file.Paths
import kotlin.io.path.exists
import kotlin.io.path.readBytes

class CliError(message: String) : Exception(message)

/** Parser argumen kecil: opsi bernilai, flag, dan argumen posisional. */
class Args(
    raw: List<String>,
    valueOptions: Set<String> = emptySet(),
    flagOptions: Set<String> = emptySet(),
) {
    val positional = mutableListOf<String>()
    private val values = mutableMapOf<String, String>()
    private val flags = mutableSetOf<String>()

    init {
        var i = 0
        while (i < raw.size) {
            val token = raw[i]
            when {
                token == "--" -> {
                    positional += raw.drop(i + 1)
                    i = raw.size
                }
                token.startsWith("--") -> {
                    val body = token.substring(2)
                    val eq = body.indexOf('=')
                    if (eq >= 0) {
                        val key = body.substring(0, eq)
                        if (key !in valueOptions) throw CliError("Opsi tidak dikenal: --$key")
                        values[key] = body.substring(eq + 1)
                    } else when {
                        body in valueOptions -> {
                            if (i + 1 >= raw.size) throw CliError("Opsi --$body butuh nilai")
                            values[body] = raw[++i]
                        }
                        body in flagOptions -> flags += body
                        else -> throw CliError("Opsi tidak dikenal: --$body")
                    }
                }
                token.length > 1 && token.startsWith("-") -> {
                    val key = token.substring(1)
                    when {
                        key in valueOptions -> {
                            if (i + 1 >= raw.size) throw CliError("Opsi -$key butuh nilai")
                            values[key] = raw[++i]
                        }
                        key in flagOptions -> flags += key
                        else -> throw CliError("Opsi tidak dikenal: -$key")
                    }
                }
                else -> positional += token
            }
            i++
        }
    }

    fun value(vararg keys: String): String? = keys.firstNotNullOfOrNull { values[it] }

    fun has(vararg keys: String): Boolean = keys.any { it in flags || it in values }

    fun int(vararg keys: String): Int? {
        val raw = value(*keys) ?: return null
        return raw.toIntOrNull() ?: throw CliError("Nilai bukan angka: $raw")
    }

    fun requirePositional(index: Int, name: String): String =
        positional.getOrNull(index) ?: throw CliError("Argumen <$name> wajib diisi")

    /** Batas hasil: bawaan 200, 0 berarti tanpa batas. */
    fun limit(default: Int = 200): Int {
        val value = int("limit") ?: return default
        if (value < 0) throw CliError("--limit tidak boleh negatif")
        return if (value == 0) Int.MAX_VALUE else value
    }
}

/** Pencocokan teks: substring (peka/tidak peka) atau regex. */
class Matcher(pattern: String?, regex: Boolean) {
    private val raw = pattern?.takeIf { it.isNotBlank() }
    private val rx = if (regex && raw != null) Regex(raw, RegexOption.IGNORE_CASE) else null
    private val variants = raw?.let { listOf(it, it.replace('.', '/'), it.replace('/', '.')) }?.distinct()

    fun matches(text: String): Boolean {
        if (raw == null) return true
        rx?.let { return it.containsMatchIn(text) }
        return variants!!.any { text.contains(it, ignoreCase = true) }
    }
}

/** Sumber masukan: APK (ZIP) berisi banyak DEX, atau satu berkas DEX. */
class Source(
    val path: Path,
    val apk: ApkArchive?,
    val dexes: List<DexFile>,
) : AutoCloseable {
    val isApk: Boolean get() = apk != null

    override fun close() {
        apk?.close()
    }
}

fun openSource(pathText: String): Source {
    val path = Paths.get(pathText)
    if (!path.exists()) throw CliError("Berkas tidak ditemukan: $pathText")
    if (path.toFile().isDirectory) throw CliError("Berkas adalah direktori: $pathText")
    return if (ApkArchive.isZip(path)) {
        val apk = ApkArchive(path)
        val dexEntries = apk.dexEntries()
        if (dexEntries.isEmpty()) {
            apk.close()
            throw CliError("Tidak ada classes*.dex di $pathText")
        }
        Source(path, apk, dexEntries.map { DexFile(it.name, apk.read(it)) })
    } else {
        Source(path, null, listOf(DexFile(path.fileName.toString(), path.readBytes())))
    }
}

object Cli {
    fun run(arguments: Array<String>): Int {
        val args = arguments.toList()
        if (args.isEmpty() || args[0] in setOf("help", "-h", "--help")) {
            println(HELP)
            return 0
        }
        if (args[0] in setOf("version", "-v", "--version")) {
            println("dexplorer $VERSION")
            return 0
        }
        return try {
            when (args[0]) {
                "info" -> Commands.info(args.drop(1))
                "manifest" -> Commands.manifest(args.drop(1))
                "permissions" -> Commands.permissions(args.drop(1))
                "dexes" -> Commands.dexes(args.drop(1))
                "resources" -> Commands.resources(args.drop(1))
                "extract" -> Commands.extract(args.drop(1))
                "classes" -> Listing.classes(args.drop(1))
                "methods" -> Listing.methods(args.drop(1))
                "fields" -> Listing.fields(args.drop(1))
                "strings" -> Listing.strings(args.drop(1))
                "search" -> Listing.search(args.drop(1))
                "refs", "panggilan", "xref" -> Listing.refs(args.drop(1))
                "show" -> Listing.show(args.drop(1))
                else -> throw CliError("Perintah tidak dikenal: ${args[0]}. Jalankan 'dexplorer help'.")
            }
            0
        } catch (e: CliError) {
            System.err.println("dexplorer: ${e.message}")
            2
        } catch (e: Exception) {
            if (System.getenv("DEXPLORER_DEBUG") != null) e.printStackTrace()
            System.err.println("dexplorer: ${e.message ?: e.javaClass.simpleName}")
            1
        }
    }

    private val HELP = """
        dexplorer $VERSION - penjelajah APK/DEX

        Pemakaian:
          dexplorer <perintah> [opsi] <berkas.apk|classes.dex>

        Perintah:
          info         Ringkasan APK/DEX (kelas, metode, field, string, manifest)
          manifest     Ringkasan AndroidManifest (paket, versi, SDK, izin, komponen)
          permissions  Daftar izin dari manifest
          dexes        Daftar classes*.dex beserta statistiknya
          classes      Daftar kelas
          methods      Daftar metode
          fields       Daftar field
          strings      Daftar string
          search       Cari di kelas/metode/field/string
          refs         Referensi panggilan metode (alias: panggilan, xref)
          show         Detail satu kelas
          resources    Daftar res/, assets/, lib/ di APK
          extract      Ekstrak isi APK ke direktori
          version      Versi dexplorer
          help         Bantuan ini

        Opsi umum:
          -q, --query <teks>  Filter substring (tidak peka huruf besar/kecil)
          --regex             Perlakukan filter sebagai regex (search/strings)
          --json              Keluaran JSON
          --limit <n>         Batas hasil (0 = semua, bawaan 200)
          -c, --class <nama>  Filter kelas untuk methods/fields/refs
          -o, --out <dir>     Direktori tujuan untuk extract
          --callees           refs: tampilkan metode yang dipanggil oleh pola
                              (bawaan: tampilkan pemanggil dari pola)
          --res --assets --lib --manifest --dex
                              Pilih kategori untuk resources/extract

        Contoh:
          dexplorer info aplikasi.apk
          dexplorer classes aplikasi.apk -q MainActivity
          dexplorer methods aplikasi.apk -c com.contoh.Main
          dexplorer search https aplikasi.apk
          dexplorer refs aplikasi.apk onCreate
          dexplorer refs aplikasi.apk com.contoh.Main -q muat --callees
          dexplorer show aplikasi.apk com.contoh.Main
          dexplorer extract aplikasi.apk -o hasil
    """.trimIndent()
}
