package ai.sol.opencode.dexplorer.cli

import ai.sol.opencode.dexplorer.dex.AccessFlags
import ai.sol.opencode.dexplorer.dex.DexClass
import ai.sol.opencode.dexplorer.dex.DexInvoke
import ai.sol.opencode.dexplorer.dex.DexMethod
import ai.sol.opencode.dexplorer.dex.prettyClass
import ai.sol.opencode.dexplorer.output.Json

object Listing {
    private fun display(value: String): String = value
        .replace("\r", "\\r")
        .replace("\n", "\\n")
        .replace("\t", "\\t")

    private fun truncation(shown: Int, total: Int, unit: String) {
        if (total > shown) {
            System.err.println("... $shown dari $total $unit ditampilkan (--limit 0 untuk semua)")
        }
    }

    fun classes(raw: List<String>) {
        val args = Args(raw, valueOptions = setOf("q", "query", "limit"), flagOptions = setOf("json"))
        val path = args.requirePositional(0, "berkas")
        val matcher = Matcher(args.value("q", "query"), false)
        val limit = args.limit()
        openSource(path).use { src ->
            val prefix = if (src.dexes.size > 1) "[%s] " else ""
            var total = 0
            var shown = 0
            val items = mutableListOf<String>()
            for (dex in src.dexes) {
                for (cls in dex.classes()) {
                    if (!matcher.matches(cls.name) && !matcher.matches(prettyClass(cls.name))) continue
                    total++
                    if (shown >= limit) continue
                    shown++
                    if (args.has("json")) {
                        items += Json.obj(
                            "dex" to Json.str(dex.name),
                            "name" to Json.str(cls.name),
                            "pretty" to Json.str(prettyClass(cls.name)),
                            "super" to Json.str(cls.superName),
                            "access" to Json.str(AccessFlags.forClass(cls.accessFlags)),
                        )
                    } else {
                        val superName = cls.superName?.let { " extends ${prettyClass(it)}" } ?: ""
                        println(prefix.format(dex.name) + "${AccessFlags.forClass(cls.accessFlags)} ${prettyClass(cls.name)}$superName")
                    }
                }
            }
            if (args.has("json")) {
                println(Json.array(items))
            } else {
                if (total == 0) println("Tidak ada kelas yang cocok.")
                truncation(shown, total, "kelas")
            }
        }
    }

    fun methods(raw: List<String>) {
        val args = Args(raw, valueOptions = setOf("q", "query", "c", "class", "limit"), flagOptions = setOf("json"))
        val path = args.requirePositional(0, "berkas")
        val nameMatcher = Matcher(args.value("q", "query"), false)
        val classMatcher = Matcher(args.value("c", "class"), false)
        val limit = args.limit()
        openSource(path).use { src ->
            val prefix = if (src.dexes.size > 1) "[%s] " else ""
            var total = 0
            var shown = 0
            val items = mutableListOf<String>()
            for (dex in src.dexes) {
                for (cls in dex.classes()) {
                    if (!classMatcher.matches(cls.name) && !classMatcher.matches(prettyClass(cls.name))) continue
                    for (method in cls.methods) {
                        if (!nameMatcher.matches(method.name) && !nameMatcher.matches(method.id)) continue
                        total++
                        if (shown >= limit) continue
                        shown++
                        if (args.has("json")) {
                            items += Json.obj(
                                "dex" to Json.str(dex.name),
                                "class" to Json.str(method.owner),
                                "name" to Json.str(method.name),
                                "descriptor" to Json.str(method.descriptor),
                                "return" to Json.str(method.returnType),
                                "params" to Json.array(method.parameters.map { Json.str(it) }),
                                "access" to Json.str(AccessFlags.forMember(method.accessFlags)),
                            )
                        } else {
                            println(prefix.format(dex.name) + "${prettyClass(method.owner)} -> ${method.name}${method.descriptor} [${AccessFlags.forMember(method.accessFlags)}]")
                        }
                    }
                }
            }
            if (args.has("json")) {
                println(Json.array(items))
            } else {
                if (total == 0) println("Tidak ada metode yang cocok.")
                truncation(shown, total, "metode")
            }
        }
    }

    fun fields(raw: List<String>) {
        val args = Args(raw, valueOptions = setOf("q", "query", "c", "class", "limit"), flagOptions = setOf("json"))
        val path = args.requirePositional(0, "berkas")
        val nameMatcher = Matcher(args.value("q", "query"), false)
        val classMatcher = Matcher(args.value("c", "class"), false)
        val limit = args.limit()
        openSource(path).use { src ->
            val prefix = if (src.dexes.size > 1) "[%s] " else ""
            var total = 0
            var shown = 0
            val items = mutableListOf<String>()
            for (dex in src.dexes) {
                for (cls in dex.classes()) {
                    if (!classMatcher.matches(cls.name) && !classMatcher.matches(prettyClass(cls.name))) continue
                    for (field in cls.fields) {
                        if (!nameMatcher.matches(field.name) && !nameMatcher.matches(field.type)) continue
                        total++
                        if (shown >= limit) continue
                        shown++
                        if (args.has("json")) {
                            items += Json.obj(
                                "dex" to Json.str(dex.name),
                                "class" to Json.str(field.owner),
                                "name" to Json.str(field.name),
                                "type" to Json.str(field.type),
                                "access" to Json.str(AccessFlags.forMember(field.accessFlags)),
                            )
                        } else {
                            println(prefix.format(dex.name) + "${prettyClass(field.owner)} -> ${field.name} : ${field.type} [${AccessFlags.forMember(field.accessFlags)}]")
                        }
                    }
                }
            }
            if (args.has("json")) {
                println(Json.array(items))
            } else {
                if (total == 0) println("Tidak ada field yang cocok.")
                truncation(shown, total, "field")
            }
        }
    }

    fun strings(raw: List<String>) {
        val args = Args(
            raw,
            valueOptions = setOf("q", "query", "limit"),
            flagOptions = setOf("json", "regex", "dupes"),
        )
        val path = args.requirePositional(0, "berkas")
        val matcher = Matcher(args.value("q", "query"), args.has("regex"))
        val limit = args.limit()
        openSource(path).use { src ->
            var total = 0
            var shown = 0
            val seen = HashSet<String>()
            val items = mutableListOf<String>()
            for (dex in src.dexes) {
                for (index in 0 until dex.header.stringIdsSize) {
                    val value = dex.string(index)
                    if (!args.has("dupes") && !seen.add(value)) continue
                    if (!matcher.matches(value)) continue
                    total++
                    if (shown >= limit) continue
                    shown++
                    if (args.has("json")) items += Json.str(value) else println(display(value))
                }
            }
            if (args.has("json")) {
                println(Json.array(items))
            } else {
                if (total == 0) println("Tidak ada string yang cocok.")
                truncation(shown, total, "string")
            }
        }
    }

    fun search(raw: List<String>) {
        val args = Args(
            raw,
            valueOptions = setOf("q", "query", "limit"),
            flagOptions = setOf("json", "classes", "methods", "fields", "strings", "all", "regex"),
        )
        val queryOption = args.value("q", "query")
        val pattern = queryOption ?: args.positional.getOrNull(0) ?: throw CliError("Argumen <pola> wajib diisi")
        val path = (if (queryOption != null) args.positional.getOrNull(0) else args.positional.getOrNull(1))
            ?: throw CliError("Argumen <berkas> wajib diisi")
        val matcher = Matcher(pattern, args.has("regex"))
        val limit = args.limit()
        val all = args.has("all") || !(args.has("classes") || args.has("methods") || args.has("fields") || args.has("strings"))
        val wantClasses = all || args.has("classes")
        val wantMethods = all || args.has("methods")
        val wantFields = all || args.has("fields")
        val wantStrings = all || args.has("strings")

        openSource(path).use { src ->
            var total = 0
            var shown = 0
            val items = mutableListOf<String>()

            fun hit(kind: String, dex: String, value: String) {
                total++
                if (shown >= limit) return
                shown++
                if (args.has("json")) {
                    items += Json.obj(
                        "kind" to Json.str(kind),
                        "dex" to Json.str(dex),
                        "value" to Json.str(value),
                    )
                } else {
                    println("[$kind] $value  (${dex})")
                }
            }

            for (dex in src.dexes) {
                for (cls in dex.classes()) {
                    if (wantClasses && (matcher.matches(cls.name) || matcher.matches(prettyClass(cls.name)))) {
                        hit("kelas", dex.name, prettyClass(cls.name))
                    }
                    if (wantFields) {
                        for (field in cls.fields) {
                            if (matcher.matches(field.name) || matcher.matches(field.type) || matcher.matches(field.owner)) {
                                hit("field", dex.name, "${prettyClass(field.owner)}->${field.name}:${field.type}")
                            }
                        }
                    }
                    if (wantMethods) {
                        for (method in cls.methods) {
                            if (matcher.matches(method.name) || matcher.matches(method.descriptor) || matcher.matches(method.id)) {
                                hit("metode", dex.name, "${prettyClass(method.owner)}->${method.name}${method.descriptor}")
                            }
                        }
                    }
                }
                if (wantStrings) {
                    for (index in 0 until dex.header.stringIdsSize) {
                        val value = dex.string(index)
                        if (matcher.matches(value)) hit("string", dex.name, display(value))
                    }
                }
            }

            if (args.has("json")) {
                println(Json.array(items))
            } else {
                if (total == 0) println("Tidak ada hasil untuk: $pattern")
                truncation(shown, total, "hasil")
            }
        }
    }

    private fun edgeJson(dex: String, caller: DexMethod, invoke: DexInvoke): String = Json.obj(
        "dex" to Json.str(dex),
        "caller" to Json.str(caller.id),
        "callerClass" to Json.str(caller.owner),
        "callee" to Json.str(invoke.method.id),
        "calleeClass" to Json.str(invoke.method.owner),
        "opcode" to Json.str(invoke.opcodeName),
    )

    /**
     * Referensi panggilan metode.
     * Bawaan (--callers): siapa yang memanggil metode yang cocok dengan pola.
     * --callees: metode apa saja yang dipanggil oleh metode yang cocok dengan pola.
     */
    fun refs(raw: List<String>) {
        val args = Args(
            raw,
            valueOptions = setOf("q", "query", "c", "class", "limit"),
            flagOptions = setOf("json", "callees", "callers", "regex"),
        )
        val path = args.requirePositional(0, "berkas")
        val pattern = args.value("q", "query")
            ?: args.positional.getOrNull(1)
            ?: throw CliError("Argumen <pola> wajib diisi")
        val matcher = Matcher(pattern, args.has("regex"))
        val classMatcher = Matcher(args.value("c", "class"), false)
        val limit = args.limit()
        val callees = args.has("callees") && !args.has("callers")

        openSource(path).use { src ->
            val prefix = if (src.dexes.size > 1) "[%s] " else ""
            var total = 0
            var shown = 0
            val items = mutableListOf<String>()

            fun edge(dex: String, caller: DexMethod, invoke: DexInvoke) {
                total++
                if (shown >= limit) return
                shown++
                if (args.has("json")) {
                    items += edgeJson(dex, caller, invoke)
                } else {
                    println(prefix.format(dex) + "${caller.id} -> ${invoke.method.id} [${invoke.opcodeName}]")
                }
            }

            for (dex in src.dexes) {
                for (cls in dex.classes()) {
                    for (caller in cls.methods) {
                        if (caller.codeOff == 0) continue
                        if (!classMatcher.matches(caller.owner) && !classMatcher.matches(prettyClass(caller.owner))) continue
                        if (callees) {
                            if (!matcher.matches(caller.name) && !matcher.matches(caller.id)) continue
                            for (invoke in dex.invokes(caller.codeOff)) edge(dex.name, caller, invoke)
                        } else {
                            for (invoke in dex.invokes(caller.codeOff)) {
                                val target = invoke.method
                                if (!matcher.matches(target.name) && !matcher.matches(target.id)) continue
                                edge(dex.name, caller, invoke)
                            }
                        }
                    }
                }
            }

            if (args.has("json")) {
                println(Json.array(items))
            } else {
                if (total == 0) println("Tidak ada referensi panggilan yang cocok.")
                truncation(shown, total, "referensi")
            }
        }
    }

    fun show(raw: List<String>) {
        val args = Args(raw, flagOptions = setOf("json"))
        val path = args.requirePositional(0, "berkas")
        val query = args.requirePositional(1, "kelas")
        openSource(path).use { src ->
            val matches = mutableListOf<Pair<String, DexClass>>()
            for (dex in src.dexes) {
                for (cls in dex.classes()) {
                    val simpleName = cls.name.substringAfterLast('/').removeSuffix(";")
                    if (cls.name == query || prettyClass(cls.name) == query || simpleName == query) {
                        matches += dex.name to cls
                    }
                }
            }
            if (matches.isEmpty()) throw CliError("Kelas tidak ditemukan: $query")
            if (matches.size > 1) {
                println("Beberapa kelas cocok, sebutkan nama lengkap:")
                matches.take(20).forEach { (dex, cls) -> println("  ${prettyClass(cls.name)} [$dex]") }
                return
            }
            val (dexName, cls) = matches.single()
            if (args.has("json")) {
                println(
                    Json.obj(
                        "dex" to Json.str(dexName),
                        "name" to Json.str(cls.name),
                        "pretty" to Json.str(prettyClass(cls.name)),
                        "super" to Json.str(cls.superName),
                        "source" to Json.str(cls.sourceFile),
                        "access" to Json.str(AccessFlags.forClass(cls.accessFlags)),
                        "fields" to Json.array(
                            cls.fields.map {
                                Json.obj(
                                    "name" to Json.str(it.name),
                                    "type" to Json.str(it.type),
                                    "access" to Json.str(AccessFlags.forMember(it.accessFlags)),
                                )
                            }
                        ),
                        "methods" to Json.array(
                            cls.methods.map {
                                Json.obj(
                                    "name" to Json.str(it.name),
                                    "descriptor" to Json.str(it.descriptor),
                                    "return" to Json.str(it.returnType),
                                    "params" to Json.array(it.parameters.map { p -> Json.str(p) }),
                                    "access" to Json.str(AccessFlags.forMember(it.accessFlags)),
                                )
                            }
                        ),
                    )
                )
                return
            }

            println("Kelas  : ${prettyClass(cls.name)}")
            println("DEX    : $dexName")
            println("Akses  : ${AccessFlags.forClass(cls.accessFlags)}")
            println("Super  : ${cls.superName?.let(::prettyClass) ?: "-"}")
            println("Sumber : ${cls.sourceFile ?: "-"}")
            if (cls.fields.isNotEmpty()) {
                println()
                println("Field (${cls.fields.size}):")
                cls.fields.forEach { println("  ${AccessFlags.forMember(it.accessFlags)} ${it.name} : ${it.type}") }
            }
            if (cls.methods.isNotEmpty()) {
                println()
                println("Metode (${cls.methods.size}):")
                cls.methods.forEach { println("  ${AccessFlags.forMember(it.accessFlags)} ${it.name}${it.descriptor}") }
            }
        }
    }
}
