package ai.sol.opencode.dexplorer

import ai.sol.opencode.dexplorer.cli.Cli
import kotlin.system.exitProcess

const val VERSION = "0.1.0"

fun main(args: Array<String>) {
    exitProcess(Cli.run(args))
}
