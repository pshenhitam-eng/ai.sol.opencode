package ai.sol.opencode.dexplorer.dex

/** Referensi metode dari method_ids, dengan proto yang sudah diurai. */
data class MethodRef(
    val owner: String,
    val name: String,
    val returnType: String,
    val parameters: List<String>,
) {
    val descriptor: String get() = "(${parameters.joinToString("")})$returnType"
    val id: String get() = "$owner->$name$descriptor"
}

/** Referensi field dari field_ids. */
data class FieldRef(
    val owner: String,
    val name: String,
    val type: String,
)

data class DexMethod(
    val owner: String,
    val name: String,
    val returnType: String,
    val parameters: List<String>,
    val accessFlags: Int,
    val codeOff: Int = 0,
) {
    val descriptor: String get() = "(${parameters.joinToString("")})$returnType"
    val id: String get() = "$owner->$name$descriptor"
}

/** Satu instruksi invoke yang ditemukan di dalam code_item. */
data class DexInvoke(val opcode: Int, val method: MethodRef) {
    val opcodeName: String
        get() = when (opcode) {
            0x6e -> "invoke-virtual"
            0x6f -> "invoke-super"
            0x70 -> "invoke-direct"
            0x71 -> "invoke-static"
            0x72 -> "invoke-interface"
            0x74 -> "invoke-virtual/range"
            0x75 -> "invoke-super/range"
            0x76 -> "invoke-direct/range"
            0x77 -> "invoke-static/range"
            0x78 -> "invoke-interface/range"
            0xfa -> "invoke-polymorphic"
            0xfb -> "invoke-polymorphic/range"
            else -> "invoke-0x%02x".format(opcode)
        }
}

data class DexField(
    val owner: String,
    val name: String,
    val type: String,
    val accessFlags: Int,
)

data class DexClass(
    val name: String,
    val superName: String?,
    val accessFlags: Int,
    val sourceFile: String?,
    val fields: List<DexField>,
    val methods: List<DexMethod>,
)

/** Terjemahan access_flags DEX menjadi kata seperti di dexdump. */
object AccessFlags {
    fun forClass(flags: Int): String = buildList {
        if (flags and 0x1 != 0) add("public")
        if (flags and 0x2 != 0) add("private")
        if (flags and 0x4 != 0) add("protected")
        if (flags and 0x8 != 0) add("static")
        if (flags and 0x10 != 0) add("final")
        if (flags and 0x200 != 0) add("interface")
        if (flags and 0x400 != 0) add("abstract")
        if (flags and 0x1000 != 0) add("synthetic")
        if (flags and 0x2000 != 0) add("annotation")
        if (flags and 0x4000 != 0) add("enum")
    }.joinToString(" ")

    fun forMember(flags: Int): String = buildList {
        if (flags and 0x1 != 0) add("public")
        if (flags and 0x2 != 0) add("private")
        if (flags and 0x4 != 0) add("protected")
        if (flags and 0x8 != 0) add("static")
        if (flags and 0x10 != 0) add("final")
        if (flags and 0x20 != 0) add("synchronized")
        if (flags and 0x40 != 0) add("volatile")
        if (flags and 0x80 != 0) add("transient")
        if (flags and 0x100 != 0) add("native")
        if (flags and 0x400 != 0) add("abstract")
        if (flags and 0x800 != 0) add("strictfp")
        if (flags and 0x1000 != 0) add("synthetic")
        if (flags and 0x2000 != 0) add("annotation")
        if (flags and 0x4000 != 0) add("enum")
        if (flags and 0x10000 != 0) add("constructor")
        if (flags and 0x20000 != 0) add("declared-synchronized")
    }.joinToString(" ")
}

/** Lcom/contoh/Aplikasi; -> com.contoh.Aplikasi */
fun prettyClass(descriptor: String): String =
    if (descriptor.length > 2 && descriptor.startsWith("L") && descriptor.endsWith(";")) {
        descriptor.substring(1, descriptor.length - 1).replace('/', '.')
    } else {
        descriptor
    }

/** Deskriptor tipe DEX yang lebih mudah dibaca. */
fun prettyType(descriptor: String): String = when (descriptor) {
    "V" -> "void"
    "Z" -> "boolean"
    "B" -> "byte"
    "S" -> "short"
    "C" -> "char"
    "I" -> "int"
    "J" -> "long"
    "F" -> "float"
    "D" -> "double"
    else -> if (descriptor.startsWith("[")) descriptor else prettyClass(descriptor)
}
