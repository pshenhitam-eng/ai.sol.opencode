package ai.sol.opencode.dexplorer.output

/** Helper JSON kecil agar keluaran --json valid tanpa pustaka tambahan. */
object Json {
    fun str(value: String?): String {
        if (value == null) return "null"
        val builder = StringBuilder(value.length + 2)
        builder.append('"')
        for (c in value) {
            when (c) {
                '"' -> builder.append("\\\"")
                '\\' -> builder.append("\\\\")
                '\n' -> builder.append("\\n")
                '\r' -> builder.append("\\r")
                '\t' -> builder.append("\\t")
                '\b' -> builder.append("\\b")
                '\u000C' -> builder.append("\\f")
                else -> if (c < ' ') builder.append("\\u%04x".format(c.code)) else builder.append(c)
            }
        }
        builder.append('"')
        return builder.toString()
    }

    fun bool(value: Boolean?): String = value?.toString() ?: "null"

    fun num(value: Number): String = value.toString()

    fun array(items: List<String>): String = items.joinToString(",", "[", "]")

    fun obj(vararg pairs: Pair<String, String>): String =
        pairs.joinToString(",", "{", "}") { (key, value) -> str(key) + ":" + value }
}
