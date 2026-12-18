package ai.sol.opencode.dexplorer.apk

import java.io.Closeable
import java.nio.file.Path
import java.util.zip.ZipEntry
import java.util.zip.ZipFile

/** Pembungkus APK (berkas ZIP) berbasis java.util.zip. */
class ApkArchive(val path: Path) : Closeable {
    private val zip = ZipFile(path.toFile())
    val entries: List<ZipEntry> = zip.entries().toList()

    fun entry(name: String): ZipEntry? = zip.getEntry(name)

    fun read(entry: ZipEntry): ByteArray =
        zip.getInputStream(entry).use { it.readBytes() }

    fun read(name: String): ByteArray? = entry(name)?.let { read(it) }

    fun dexEntries(): List<ZipEntry> =
        entries.filter { DEX_NAME.matches(it.name) }.sortedBy { dexNumber(it.name) }

    fun manifestEntry(): ZipEntry? = entry("AndroidManifest.xml")

    fun resourceEntries(): List<ZipEntry> = entries.filter { it.name.startsWith("res/") }

    fun assetEntries(): List<ZipEntry> = entries.filter { it.name.startsWith("assets/") }

    fun libEntries(): List<ZipEntry> = entries.filter { it.name.startsWith("lib/") }

    fun dexNumber(name: String): Int {
        val digits = DEX_NAME.find(name)?.groupValues?.get(1).orEmpty()
        return if (digits.isEmpty()) 1 else digits.toInt()
    }

    override fun close() {
        zip.close()
    }

    companion object {
        private val DEX_NAME = Regex("classes(\\d*)\\.dex")

        /** Deteksi APK/ZIP dari magic "PK". */
        fun isZip(path: Path): Boolean {
            if (!path.toFile().isFile) return false
            path.toFile().inputStream().use { input ->
                val a = input.read()
                val b = input.read()
                return a == 'P'.code && b == 'K'.code
            }
        }
    }
}
