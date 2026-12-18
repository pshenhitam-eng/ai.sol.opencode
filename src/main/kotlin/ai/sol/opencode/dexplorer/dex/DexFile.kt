package ai.sol.opencode.dexplorer.dex

import ai.sol.opencode.dexplorer.io.BinaryReader

/** Header DEX (112 byte pertama). */
data class DexHeader(
    val version: String,
    val checksum: Long,
    val fileSize: Long,
    val headerSize: Int,
    val stringIdsSize: Int,
    val stringIdsOff: Int,
    val typeIdsSize: Int,
    val typeIdsOff: Int,
    val protoIdsSize: Int,
    val protoIdsOff: Int,
    val fieldIdsSize: Int,
    val fieldIdsOff: Int,
    val methodIdsSize: Int,
    val methodIdsOff: Int,
    val classDefsSize: Int,
    val classDefsOff: Int,
    val dataSize: Int,
    val dataOff: Int,
) {
    companion object {
        private const val ENDIAN_CONSTANT = 0x12345678L

        fun read(reader: BinaryReader): DexHeader {
            reader.position(0)
            val magic = reader.bytes(8)
            val magicText = String(magic, 0, 4, Charsets.US_ASCII)
            require(magicText == "dex\n") { "Bukan berkas DEX (magic: ${String(magic, Charsets.ISO_8859_1).trimEnd('\u0000')})" }
            val version = String(magic, 4, 3, Charsets.US_ASCII)
            val checksum = reader.u4()
            reader.bytes(20) // SHA-1 signature
            val fileSize = reader.u4()
            val headerSize = reader.u4().toInt()
            val endianTag = reader.u4()
            require(endianTag == ENDIAN_CONSTANT) { "Endian tidak didukung: 0x${endianTag.toString(16)}" }
            reader.u4() // link_size
            reader.u4() // link_off
            reader.u4() // map_off
            val stringIdsSize = reader.u4().toInt()
            val stringIdsOff = reader.u4().toInt()
            val typeIdsSize = reader.u4().toInt()
            val typeIdsOff = reader.u4().toInt()
            val protoIdsSize = reader.u4().toInt()
            val protoIdsOff = reader.u4().toInt()
            val fieldIdsSize = reader.u4().toInt()
            val fieldIdsOff = reader.u4().toInt()
            val methodIdsSize = reader.u4().toInt()
            val methodIdsOff = reader.u4().toInt()
            val classDefsSize = reader.u4().toInt()
            val classDefsOff = reader.u4().toInt()
            val dataSize = reader.u4().toInt()
            val dataOff = reader.u4().toInt()
            return DexHeader(
                version, checksum, fileSize, headerSize,
                stringIdsSize, stringIdsOff,
                typeIdsSize, typeIdsOff,
                protoIdsSize, protoIdsOff,
                fieldIdsSize, fieldIdsOff,
                methodIdsSize, methodIdsOff,
                classDefsSize, classDefsOff,
                dataSize, dataOff,
            )
        }
    }
}

/**
 * Pembaca DEX minimal tanpa dependensi eksternal.
 * String dan proto di-cache, class_data diurai saat diminta saja.
 */
class DexFile(val name: String, private val data: ByteArray) {
    val header: DexHeader = DexHeader.read(BinaryReader(data))

    private val stringCache = arrayOfNulls<String>(header.stringIdsSize)
    private val protoCache = arrayOfNulls<Proto>(header.protoIdsSize)

    data class Proto(val returnType: String, val parameters: List<String>)

    fun string(index: Int): String {
        require(index in 0 until header.stringIdsSize) { "Indeks string di luar batas: $index" }
        stringCache[index]?.let { return it }
        val reader = BinaryReader(data)
        reader.position(header.stringIdsOff + index * 4)
        val offset = reader.u4().toInt()
        reader.position(offset)
        reader.uleb128() // panjang utf16, tidak diperlukan
        val value = reader.mutf8z()
        stringCache[index] = value
        return value
    }

    fun type(index: Int): String {
        val reader = BinaryReader(data)
        reader.position(header.typeIdsOff + index * 4)
        return string(reader.u4().toInt())
    }

    fun proto(index: Int): Proto {
        require(index in 0 until header.protoIdsSize) { "Indeks proto di luar batas: $index" }
        protoCache[index]?.let { return it }
        val reader = BinaryReader(data)
        reader.position(header.protoIdsOff + index * 12)
        reader.u4() // shorty_idx
        val returnType = type(reader.u4().toInt())
        val parametersOff = reader.u4().toInt()
        val parameters = if (parametersOff == 0) {
            emptyList()
        } else {
            val params = BinaryReader(data).position(parametersOff)
            val count = params.u4().toInt()
            List(count) { type(params.u2()) }
        }
        val value = Proto(returnType, parameters)
        protoCache[index] = value
        return value
    }

    fun method(index: Int): MethodRef {
        val reader = BinaryReader(data)
        reader.position(header.methodIdsOff + index * 8)
        val classIndex = reader.u2()
        val protoIndex = reader.u2()
        val name = string(reader.u4().toInt())
        val proto = proto(protoIndex)
        return MethodRef(type(classIndex), name, proto.returnType, proto.parameters)
    }

    fun field(index: Int): FieldRef {
        val reader = BinaryReader(data)
        reader.position(header.fieldIdsOff + index * 8)
        val classIndex = reader.u2()
        val typeIndex = reader.u2()
        val name = string(reader.u4().toInt())
        return FieldRef(type(classIndex), name, type(typeIndex))
    }

    data class ClassDef(
        val classIndex: Int,
        val accessFlags: Int,
        val superclassIndex: Int,
        val sourceFileIndex: Int,
        val classDataOff: Int,
    )

    fun classDef(index: Int): ClassDef {
        val reader = BinaryReader(data)
        reader.position(header.classDefsOff + index * 32)
        val classIndex = reader.u4().toInt()
        val accessFlags = reader.u4().toInt()
        val superclassIndex = reader.u4().toInt()
        reader.u4() // interfaces_off
        val sourceFileIndex = reader.u4().toInt()
        reader.u4() // annotations_off
        val classDataOff = reader.u4().toInt()
        reader.u4() // static_values_off
        return ClassDef(classIndex, accessFlags, superclassIndex, sourceFileIndex, classDataOff)
    }

    val classCount: Int get() = header.classDefsSize

    fun classes(): Sequence<DexClass> =
        (0 until header.classDefsSize).asSequence().map { parseClass(classDef(it)) }

    private fun parseClass(definition: ClassDef): DexClass {
        val className = type(definition.classIndex)
        val superName = if (definition.superclassIndex == NO_INDEX) null else type(definition.superclassIndex)
        val sourceFile = if (definition.sourceFileIndex == NO_INDEX) null else string(definition.sourceFileIndex)
        val fields = ArrayList<DexField>()
        val methods = ArrayList<DexMethod>()

        if (definition.classDataOff != 0) {
            val reader = BinaryReader(data).position(definition.classDataOff)
            val staticFields = reader.uleb128()
            val instanceFields = reader.uleb128()
            val directMethods = reader.uleb128()
            val virtualMethods = reader.uleb128()

            // Setiap daftar (static, instance, direct, virtual) punya diff sendiri
            // yang dimulai dari 0, jadi indeks harus direset per daftar.
            fun readFields(count: Int) {
                var index = 0
                repeat(count) {
                    index += reader.uleb128()
                    val access = reader.uleb128()
                    val ref = field(index)
                    fields += DexField(ref.owner, ref.name, ref.type, access)
                }
            }

            fun readMethods(count: Int) {
                var index = 0
                repeat(count) {
                    index += reader.uleb128()
                    val access = reader.uleb128()
                    val codeOff = reader.uleb128()
                    val ref = method(index)
                    methods += DexMethod(ref.owner, ref.name, ref.returnType, ref.parameters, access, codeOff)
                }
            }

            readFields(staticFields)
            readFields(instanceFields)
            readMethods(directMethods)
            readMethods(virtualMethods)
        }

        return DexClass(className, superName, definition.accessFlags, sourceFile, fields, methods)
    }

    /** Ambil larik code unit (insns) dari code_item; kosong bila metode tanpa kode. */
    fun codeUnits(codeOff: Int): IntArray {
        if (codeOff == 0) return IntArray(0)
        val reader = BinaryReader(data).position(codeOff)
        reader.u2() // registers_size
        reader.u2() // ins_size
        reader.u2() // outs_size
        reader.u2() // tries_size
        reader.u4() // debug_info_off
        val insnsSize = reader.u4().toInt()
        return IntArray(insnsSize) { reader.u2() }
    }

    /** Semua instruksi invoke di dalam sebuah code_item, sudah diresolusi ke method_ids. */
    fun invokes(codeOff: Int): List<DexInvoke> {
        val units = codeUnits(codeOff)
        if (units.isEmpty()) return emptyList()
        val result = ArrayList<DexInvoke>()
        var pos = 0
        while (pos < units.size) {
            val unit = units[pos]
            val opcode = unit and 0xff
            val width = instructionWidth(units, pos)
            if (isInvoke(opcode)) {
                // 35c/45cc: meth@ ada di unit kedua.
                // 3rc/4rcc: meth@ ada di unit ketiga (unit kedua = register awal).
                val methodIndex = when (opcode) {
                    0x74, 0x75, 0x76, 0x77, 0x78, 0xfb -> if (pos + 2 < units.size) units[pos + 2] else -1
                    0x6e, 0x6f, 0x70, 0x71, 0x72, 0xfa -> if (pos + 1 < units.size) units[pos + 1] else -1
                    else -> -1 // invoke-custom (0xfc/0xfd) memakai call_site_id, bukan method_id
                }
                if (methodIndex >= 0) result += DexInvoke(opcode, method(methodIndex))
            }
            if (width <= 0) break
            pos += width
        }
        if (System.getenv("DEXPLORER_DEBUG") != null && pos != units.size) {
            System.err.println("desync code_item: berhenti di $pos dari ${units.size} code unit")
        }
        return result
    }

    private fun isInvoke(opcode: Int): Boolean =
        opcode in 0x6e..0x72 || opcode in 0x74..0x78 || opcode in 0xfa..0xfd

    /** Panjang instruksi dalam code unit (termasuk payload switch/array). */
    private fun instructionWidth(units: IntArray, pos: Int): Int {
        val unit = units[pos]
        return when (unit) {
            // packed-switch-payload: ident, size, first_key (2), targets (2*size)
            0x0100 -> if (pos + 1 < units.size) 4 + units[pos + 1] * 2 else -1
            // sparse-switch-payload: ident, size, keys (2*size), targets (2*size)
            0x0200 -> if (pos + 1 < units.size) 2 + units[pos + 1] * 4 else -1
            // fill-array-data-payload: ident, element_width, size (4 byte), data
            0x0300 -> if (pos + 3 < units.size) {
                val size = units[pos + 2] or (units[pos + 3] shl 16)
                4 + (units[pos + 1] * size + 1) / 2
            } else {
                -1
            }
            else -> opcodeWidth(unit and 0xff)
        }
    }

    private fun opcodeWidth(opcode: Int): Int = when (opcode) {
        // format 2 code unit
        0x02, 0x05, 0x08, 0x13, 0x15, 0x16, 0x19, 0x1a, 0x1c, 0x1f, 0x20, 0x22, 0x23,
        0x29, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37,
        0x38, 0x39, 0x3a, 0x3b, 0x3c, 0x3d,
        0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x4b, 0x4c, 0x4d, 0x4e, 0x4f,
        0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x5b,
        0x5c, 0x5d, 0x5e, 0x5f, 0x60, 0x61, 0x62, 0x63, 0x64, 0x65, 0x66, 0x67,
        0x68, 0x69, 0x6a, 0x6b, 0x6c, 0x6d,
        0x90, 0x91, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0x9b,
        0x9c, 0x9d, 0x9e, 0x9f, 0xa0, 0xa1, 0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7,
        0xa8, 0xa9, 0xaa, 0xab, 0xac, 0xad, 0xae, 0xaf,
        0xd0, 0xd1, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7,
        0xd8, 0xd9, 0xda, 0xdb, 0xdc, 0xdd, 0xde, 0xdf, 0xe0, 0xe1, 0xe2,
        0xfe, 0xff -> 2
        // format 3 code unit
        0x03, 0x06, 0x09, 0x14, 0x17, 0x1b, 0x24, 0x25, 0x26, 0x2a, 0x2b, 0x2c,
        0x6e, 0x6f, 0x70, 0x71, 0x72, 0x74, 0x75, 0x76, 0x77, 0x78, 0xfc, 0xfd -> 3
        // format 4 code unit
        0xfa, 0xfb -> 4
        // format 5 code unit (const-wide)
        0x18 -> 5
        // sisanya format 1 code unit (10x/11x/11n/12x)
        else -> 1
    }

    companion object {
        private const val NO_INDEX = -1 // 0xFFFFFFFF dibaca sebagai Int -1
    }
}
