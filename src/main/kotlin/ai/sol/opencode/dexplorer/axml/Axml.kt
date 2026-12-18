package ai.sol.opencode.dexplorer.axml

import ai.sol.opencode.dexplorer.io.BinaryReader

data class AxmlAttribute(
    val namespace: String?,
    val name: String,
    val rawValue: String?,
    val type: Int,
    val stringValue: String?,
) {
    val isReference: Boolean get() = type == TYPE_REFERENCE

    companion object {
        const val TYPE_REFERENCE = 0x01
    }
}

data class AxmlElement(
    val namespace: String?,
    val name: String,
    val attributes: List<AxmlAttribute>,
    val children: MutableList<AxmlElement> = mutableListOf(),
) {
    fun attribute(name: String, namespace: String? = null): AxmlAttribute? =
        attributes.firstOrNull { it.name == name && (namespace == null || it.namespace == namespace) }

    fun value(name: String, namespace: String? = null): String? =
        attribute(name, namespace)?.stringValue
}

/** Parser binary AndroidManifest.xml (AXML) minimal. */
object Axml {
    private const val TYPE_STRING_POOL = 0x0001
    private const val TYPE_XML = 0x0003
    private const val TYPE_START_ELEMENT = 0x0102
    private const val TYPE_END_ELEMENT = 0x0103

    fun parse(data: ByteArray): AxmlElement {
        val reader = BinaryReader(data)
        val chunkType = reader.u2()
        val headerSize = reader.u2()
        val chunkSize = reader.u4().toInt()
        require(chunkType == TYPE_XML) { "Bukan dokumen AXML (chunk 0x${chunkType.toString(16)})" }

        var strings: List<String> = emptyList()
        val stack = ArrayDeque<AxmlElement>()
        var root: AxmlElement? = null
        var position = headerSize

        while (position + 8 <= chunkSize) {
            reader.position(position)
            val type = reader.u2()
            val headerSize = reader.u2()
            val total = reader.u4().toInt()
            when (type) {
                TYPE_STRING_POOL -> strings = readStringPool(reader, position)
                TYPE_START_ELEMENT -> {
                    val element = readStartElement(reader, position, headerSize, strings)
                    if (stack.isEmpty()) root = element
                    stack.lastOrNull()?.children?.add(element)
                    stack.addLast(element)
                }
                TYPE_END_ELEMENT -> if (stack.isNotEmpty()) stack.removeLast()
            }
            if (total <= 0) break
            position += total
        }
        return root ?: error("Tidak ada elemen root di AXML")
    }

    private fun readStringPool(reader: BinaryReader, chunkStart: Int): List<String> {
        val stringCount = reader.u4().toInt()
        reader.u4() // styleCount
        val flags = reader.u4().toInt()
        val stringsStart = reader.u4().toInt()
        reader.u4() // stylesStart
        val offsets = IntArray(stringCount) { reader.u4().toInt() }
        val utf8 = (flags and (1 shl 8)) != 0
        val base = chunkStart + stringsStart
        return List(stringCount) { index ->
            reader.position(base + offsets[index])
            if (utf8) {
                var length = reader.u1()
                if (length and 0x80 != 0) {
                    length = ((length and 0x7f) shl 8) or reader.u1()
                }
                var byteLength = reader.u1()
                if (byteLength and 0x80 != 0) {
                    byteLength = ((byteLength and 0x7f) shl 8) or reader.u1()
                }
                String(reader.bytes(byteLength), Charsets.UTF_8)
            } else {
                var length = reader.u2()
                if (length and 0x8000 != 0) {
                    length = ((length and 0x7fff) shl 16) or reader.u2()
                }
                val chars = CharArray(length) { reader.u2().toChar() }
                String(chars)
            }
        }
    }

    private fun readStartElement(
        reader: BinaryReader,
        chunkStart: Int,
        headerSize: Int,
        strings: List<String>,
    ): AxmlElement {
        reader.u4() // lineNumber
        reader.u4() // comment
        val namespaceIndex = reader.u4().toInt()
        val nameIndex = reader.u4().toInt()
        val attributeStart = reader.u2()
        val attributeSize = reader.u2()
        val attributeCount = reader.u2()
        reader.u2() // idIndex
        reader.u2() // classIndex
        reader.u2() // styleIndex

        val attributes = ArrayList<AxmlAttribute>(attributeCount)
        // attributeStart dihitung dari awal ResXMLTree_attrExt,
        // yaitu tepat setelah header chunk (headerSize byte).
        val attributeBase = chunkStart + headerSize + attributeStart
        repeat(attributeCount) { index ->
            reader.position(attributeBase + index * attributeSize)
            val ns = stringOrNull(strings, reader.u4().toInt())
            val name = strings.getOrElse(reader.u4().toInt()) { "?" }
            val raw = stringOrNull(strings, reader.u4().toInt())
            reader.u2() // size
            reader.u1() // res0
            val type = reader.u1()
            val data = reader.u4().toInt()
            val value = when (type) {
                0x03 -> strings.getOrNull(data)
                0x12 -> if (data != 0) "true" else "false"
                0x10 -> data.toString()
                0x11 -> "0x%08x".format(data)
                0x01 -> "@0x%08x".format(data)
                else -> raw
            }
            attributes += AxmlAttribute(ns, name, raw, type, value)
        }

        return AxmlElement(
            namespace = stringOrNull(strings, namespaceIndex),
            name = strings.getOrElse(nameIndex) { "?" },
            attributes = attributes,
        )
    }

    private fun stringOrNull(strings: List<String>, index: Int): String? =
        if (index < 0 || index >= strings.size) null else strings[index]
}
