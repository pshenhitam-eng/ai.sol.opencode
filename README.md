<!-- SPDX-License-Identifier: Tom05ivier-commits-1.0 -->
<!-- Copyright (c) 2026 Tomi vier -->

# ai.sol.opencode

Repo ini berisi dua komponen: CLI **dexplorer** untuk memeriksa APK/DEX (Java/Kotlin), dan **agent runtime** TypeScript dengan antrean SQLite serta HTTP API.

## dexplorer

CLI penjelajah APK/DEX minimal tanpa dependensi eksternal. Dibuat untuk
OpenCode (`ai.sol.opencode`) dengan campuran **Java** (pembaca biner) dan
**Kotlin** (parser DEX/AXML dan antarmuka CLI).

### Fitur

- Membaca APK multi-dex (`classes.dex`, `classes2.dex`, ...) dan berkas DEX tunggal.
- Ringkasan header DEX: jumlah string, tipe, proto, field, metode, kelas.
- Daftar kelas, metode, field, dan string dengan filter substring/regex.
- Pencarian terpadu di kelas/metode/field/string.
- Referensi panggilan (`refs`): melacak pemanggil atau metode yang dipanggil
  langsung dari bytecode DEX (`invoke-*`), termasuk format range dan polymorphic.
- Detail satu kelas (super, source file, field, metode, access flags).
- Membaca `AndroidManifest.xml` biner (AXML): paket, versi, SDK, izin, komponen.
- Melihat `res/`, `assets/`, `lib/` dan mengekstrak isi APK dengan aman
  (proteksi path traversal).
- Keluaran `--json` untuk semua perintah daftar/ringkasan utama.

### Struktur

```
dexplorer/
├── build.sh                 # build tanpa Gradle
├── dexplorer                # pembungkus CLI
├── src/main/java/ai/sol/opencode/dexplorer/io/
│   ├── BinaryReader.java    # pembaca little-endian, uleb128, MUTF-8
│   └── Mutf8.java           # decoder Modified UTF-8
├── src/main/kotlin/ai/sol/opencode/dexplorer/
│   ├── Main.kt              # entry point
│   ├── cli/                 # parser argumen, perintah, keluaran
│   ├── dex/                 # header, model, dan parser DEX
│   ├── axml/                # parser AndroidManifest biner
│   ├── apk/                 # pembungkus APK dan manifest
│   └── output/              # helper JSON
└── build/dexplorer.jar      # hasil build
```

### Build

```sh
cd /root/dexplorer
./build.sh
```

Persyaratan: JDK (`javac`, `jar`, `java`) dan Kotlin compiler.
`kotlinc` dicari di `$KOTLIN_HOME/bin/kotlinc` (default `~/.local/kotlin`).

### Pemakaian

```sh
~/dexplorer/dexplorer help
~/dexplorer/dexplorer info aplikasi.apk
~/dexplorer/dexplorer manifest aplikasi.apk
~/dexplorer/dexplorer classes aplikasi.apk -q Activity
~/dexplorer/dexplorer methods aplikasi.apk -c com.contoh.Main
~/dexplorer/dexplorer search http aplikasi.apk --strings
~/dexplorer/dexplorer refs aplikasi.apk onCreate
~/dexplorer/dexplorer refs aplikasi.apk com.contoh.Main -q muat --callees
~/dexplorer/dexplorer show aplikasi.apk com.contoh.Main
~/dexplorer/dexplorer extract aplikasi.apk -o hasil
```

Opsi umum: `--json`, `--limit <n>` (`0` = semua), `-q/--query`,
`-c/--class`, `-o/--out`, `--regex`, `--dupes`.

### Integrasi OpenCode

Skill tersedia di
`~/.config/opencode/skills/dexplorer/SKILL.md` sehingga agen OpenCode dapat
menggunakan CLI ini saat diminta memeriksa APK/DEX.

### Catatan teknis

- Format `class_data_item` menyimpan `*_idx_diff` terpisah untuk tiap daftar
  (static/instance field, direct/virtual method); indeks direset per daftar.
- Pemindaian instruksi menghormati lebar semua format opcode standar DEX
  (termasuk payload `packed-switch`, `sparse-switch`, `fill-array-data`) dan
  mengambil `meth@` dari unit yang benar: unit kedua untuk `35c`/`45cc`,
  unit ketiga untuk `3rc`/`4rcc`.
- Atribut AXML dimulai pada `chunkStart + headerSize + attributeStart`
  (relatif terhadap awal `ResXMLTree_attrExt`).
- Tidak memakai Gradle; `build.sh` menjalankan `javac` lalu `kotlinc`
  (`-include-runtime`) dan menambahkan kelas Java ke jar.

## Agent runtime (TypeScript)

`ai-sol-opencode-god` — antrean SQLite, agent loop dengan tool guardrail, worker pool, scheduler, audit hash chain, dan HTTP API. Modul EVM (ethers/solc) tersedia lewat tool registry.

### Jalankan

Butuh Node.js >= 20.

```bash
npm ci
cp .env.example .env      # isi LLM_URL, LLM_KEY, LLM_MODEL
npm run dev               # atau: npm run build && npm start
npm test
```

Layanan memakai `AGENTY_PORT` (bukan `PORT`). Endpoint: `/health`, `/ready`, `/metrics`, `/tasks`, `/agent/run`, `/memory`, `/audit`, `/events`.

### Catatan

- `better-sqlite3` adalah modul native. Jika Node di-upgrade dan startup gagal dengan `NODE_MODULE_VERSION` mismatch, jalankan `npm rebuild better-sqlite3`.
- Fallback LLM (`LLM_FALLBACK_URL`) hanya dipakai untuk kegagalan transient (retry habis, timeout, jaringan). Error auth/konfigurasi dan abort tidak memicu fallback.
- CI menjalankan build + tes pada Node 20, 22, dan 24 (`ci.yml`); `build.yml` membangun dexplorer.

## Lisensi

SPDX-License-Identifier: Tom05ivier-commits-1.0 — Copyright (c) 2026 Tomi vier.
