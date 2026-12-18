<!-- SPDX-License-Identifier: Tom05ivier-commits-1.0 -->
<!-- Copyright (c) 2026 Tomi vier -->

# ai-sol-opencode-god

Durable AI agent runtime: antrean SQLite, agent loop dengan tool guardrail, worker pool, scheduler, audit hash chain, dan HTTP API. Modul EVM (ethers/solc) tersedia lewat tool registry.

## Jalankan

Butuh Node.js >= 20.

```bash
npm ci
cp .env.example .env      # isi LLM_URL, LLM_KEY, LLM_MODEL
npm run dev               # atau: npm run build && npm start
npm test
```

Layanan memakai `AGENTY_PORT` (bukan `PORT`). Endpoint: `/health`, `/ready`, `/metrics`, `/tasks`, `/agent/run`, `/memory`, `/audit`, `/events`.

## Catatan

- `better-sqlite3` adalah modul native. Jika Node di-upgrade dan startup gagal dengan `NODE_MODULE_VERSION` mismatch, jalankan `npm rebuild better-sqlite3`.
- Fallback LLM (`LLM_FALLBACK_URL`) hanya dipakai untuk kegagalan transient (retry habis, timeout, jaringan). Error auth/konfigurasi dan abort tidak memicu fallback.
- CI menjalankan build + tes pada Node 20, 22, dan 24.

## Lisensi

SPDX-License-Identifier: Tom05ivier-commits-1.0 — Copyright (c) 2026 Tomi vier.
