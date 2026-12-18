#!/usr/bin/env bash
# Bangun dexplorer.jar tanpa Gradle: javac untuk bagian Java, kotlinc untuk Kotlin.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
KOTLIN_HOME="${KOTLIN_HOME:-$HOME/.local/kotlin}"
KOTLINC="$KOTLIN_HOME/bin/kotlinc"
JAVAC="${JAVAC:-javac}"
JAR="${JAR:-jar}"
BUILD="$ROOT/build"

if [[ ! -x "$KOTLINC" ]]; then
  echo "kotlinc tidak ditemukan di $KOTLINC" >&2
  echo "Setel KOTLIN_HOME ke direktori instalasi Kotlin." >&2
  exit 1
fi

rm -rf "$BUILD/classes" "$BUILD/dexplorer.jar"
mkdir -p "$BUILD/classes"

mapfile -t JAVA_SOURCES < <(find "$ROOT/src/main/java" -name '*.java' | sort)
mapfile -t KOTLIN_SOURCES < <(find "$ROOT/src/main/kotlin" -name '*.kt' | sort)

echo "== javac (${#JAVA_SOURCES[@]} berkas)"
"$JAVAC" --release 17 -d "$BUILD/classes" "${JAVA_SOURCES[@]}"

echo "== kotlinc (${#KOTLIN_SOURCES[@]} berkas)"
"$KOTLINC" -jvm-target 17 -classpath "$BUILD/classes" -include-runtime \
  -d "$BUILD/dexplorer.jar" "${KOTLIN_SOURCES[@]}"

echo "== masukkan kelas Java ke jar"
"$JAR" uf "$BUILD/dexplorer.jar" -C "$BUILD/classes" .

echo "Selesai: $BUILD/dexplorer.jar"
