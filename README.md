# KMP - ADNG Academy

[English](#english) · [Bahasa Indonesia](#bahasa-indonesia)

---

## English

KMP - ADNG Academy (academy.digitalcoop.id) is the learning platform of the digitalcoop.id ecosystem. It covers courses, classes, reviews, revenue sharing, the wallet and administration, plus the **Program Node** — a binary sales network powered by **KMP Vouchers** earned from product sales. Payments and wallets are bridged to digitalcoop.id.

### Technology stack

- **Frontend:** React 18, Vite, TypeScript, React Router, Axios, Recharts, Tailwind CSS
- **Backend:** Node.js 24, Express 4, TypeScript, Drizzle ORM, PostgreSQL
- **Sessions:** httpOnly cookie stored in Redis
- **Storage:** local disk or Cloudflare R2
- **Tooling:** pnpm 10, tsx, esbuild, Vitest, ESLint, Husky

### Project structure

| Path | Contents |
|---|---|
| `client/` | React frontend (Vite) |
| `server/` | Express API: `controllers/`, `routes/`, `lib/` (business logic and jobs), `schema/` (Drizzle), `middleware/` |
| `shared/` | Code shared by client and server (`@shared/*`) |
| `drizzle/` | SQL migrations |
| `tests/` | Vitest tests |
| `scripts/` | Maintenance scripts (seed, R2 CORS) |
| `docs/` | Specifications, runbooks and plans |

### Quick start

Requirements: Node.js 24, pnpm 10, PostgreSQL, Redis.

1. `pnpm install`
2. Copy `.env.example` to `.env` and fill in at least `DATABASE_URL`, `SESSION_SECRET` and `REDIS_URL`.
3. `pnpm db:migrate`, then optionally `pnpm db:seed` and `pnpm db:seed-node`.
4. Run the API with `pnpm dev` (port 5100) and the frontend with `pnpm dev:client`. Vite proxies `/api` and `/cdn` to port 5100.

### Environment variables

| Group | Variables |
|---|---|
| Core | `DATABASE_URL`, `PORT` (default 5100), `HOST`, `NODE_ENV`, `ALLOWED_ORIGINS` |
| Session | `SESSION_SECRET`, `SESSION_PREFIX`, `REDIS_URL` |
| digitalcoop.id bridge | `DIGITALCOOP_BRIDGE_URL`, `DIGITALCOOP_BRIDGE_KEY` |
| KYC | `KYC_ENCRYPTION_KEY` |
| Payments | `MIDTRANS_SERVER_KEY`, `MIDTRANS_IS_PRODUCTION` |
| Storage | `STORAGE_DRIVER`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_PUBLIC`, `R2_BUCKET_PRIVATE`, `R2_PUBLIC_URL_BASE`, `R2_PREFIX_KEY` |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_FROM_NAME` |
| Other | `SOFFICE_BIN` (LibreOffice for document conversion) |
| Frontend | `VITE_API_URL` (default `/api`), `VITE_SHOW_ROLE_SWITCHER` (local development only) |

Never commit `.env`.

### Scripts

| Command | Purpose |
|---|---|
| `pnpm dev` / `pnpm dev:client` | API with hot reload / Vite frontend |
| `pnpm build` / `pnpm start` | Production build to `dist/` / run `dist/server.mjs` |
| `pnpm check` · `pnpm lint` · `pnpm test` | Type check · lint (zero warnings) · tests |
| `pnpm verify` | All of the above plus build, run before committing |
| `pnpm db:generate` / `pnpm db:migrate` | Create a migration from the schema / apply migrations |

### Program Node (KMP Vouchers)

- **KMP Vouchers, not node purchases.** Academy has three product types: self-paced Courses, mentor-led Workshops, and E-Books (read in the Learning Room only — no exam, no certificate). The sales network runs on **KMP Vouchers** (1 voucher = Rp50,000 = 1 node).
  - **Earn.** A **paid** purchase grants reward points by content type (E-Book: 50% of the amount paid, at Rp1,000 = 1 point — e.g. a Rp200,000 E-Book → 100 points; Courses and Workshops default to 0, configurable). Free, 100%-promo or admin-granted purchases give 0 points, and an author buying their own E-Book earns none. **50 points convert to 1 KMP Voucher.**
  - **Buy.** Members can also buy KMP Vouchers from the *Atur Node* menu, paid from the Voluntary Savings (Simpanan Sukarela) wallet on digitalcoop.id. The money goes to the institution first; NODE POOL escrow is set aside only when a bought voucher is used for Join Node.
  - **Use.** 1 voucher = one Join Node in the sales network; or pay for courses/E-Books (1 voucher = Rp50,000, in multiples, remainder paid normally); or rent a Studio stall (vouchers only). The voucher-paid part of a course earns no reward points.
- **Join Node.** From *Atur Node*, members place vouchers into the network via **Join Node**. The first Join Node sets the sponsor from a referral code (empty → root). Join Node is for members linked to digitalcoop.id (SSO), because bonuses are paid to the digitalcoop.id wallet.
- **Binary matrix.** The root is a Superadmin, set once from the *Matriks Binary Node* menu and permanent. New nodes are placed automatically into the sponsor's smaller leg (left on a tie), at the outermost empty slot.
- **Bonuses.**
  - Sponsor 20% and Rank 1% for up to 10 ranks, both credited instantly, on a base value of Rp50,000 per node. Rank bonus goes only to sponsors with active nodes.
  - Pairing is closed daily (WIB) with carry-forward of the strong leg.
  - BANNED accounts receive no bonus; SUSPENDED accounts still do.
- **Escrow.** A share of the money paid for Courses, Workshops and E-Books is recorded as NODE POOL escrow (E-Book: 65% by default, per content type, configurable); the remainder is split between the Creator and the institution. The institution deposits escrow into the NODE POOL wallet manually, and the Superadmin records each deposit in *Analisa Jaringan*. All percentages are set in *Konfigurasi Sistem → Bagi Hasil*.
- **Funds.** Bonus withdrawals are paid from the **NODE POOL** wallet on digitalcoop.id.
- **Superadmin settings** are in *Aturan Program Node*:
  - **Bonus withdrawal method**, for all members:
    - **Automatic (EOD):** the whole bonus balance is posted to members' wallets after the day changes. Join Node is closed daily 00.00–01.00 WIB so the posting covers earnings up to the previous day only.
    - **Manual:** members withdraw any amount up to their balance, and Join Node is open 24 hours.
  - **Pairing bonus calculation:** interval 1–240 minutes, default 30. Keep it at 60 minutes or less when the method is Automatic.
- **Reference numbers.** Wallet transactions use the digitalcoop.id standard `{CODE}-{YY}-{SEQ8}`: `ACA` for course payments, `NOD` for bonus payouts.

### Background jobs

A 60-second scheduler runs inside the API process (single pm2 fork). It handles order expiry, debit/VA reconciliation, monthly revenue-sharing posting, the node Sponsor/Level sweep, daily pairing, EOD auto-posting, bonus withdrawal reconciliation and notification emails. Superadmins can view and trigger jobs from the admin panel.

### Deployment

Production runs on academy.digitalcoop.id: code at `/var/www/garuda-academy`, frontend at `/var/www/academy-portal`, pm2 process `garuda-academy` on `127.0.0.1:5100`.

```bash
cd /var/www/garuda-academy && ./deploy-production.sh
```

The script backs up, pulls `origin/main`, installs, builds, restarts pm2, health-checks and publishes the frontend, with rollback on failure. **Migrations are not run automatically.** Review them, then run `pnpm db:migrate`.

### Further documentation

- Wallet bridge: [docs/SPEC-BRIDGE-DOMPET-DIGITALCOOP.md](docs/SPEC-BRIDGE-DOMPET-DIGITALCOOP.md)
- KYC bridge: [docs/SPEC-BRIDGE-KYC-DIGITALCOOP.md](docs/SPEC-BRIDGE-KYC-DIGITALCOOP.md)
- Revenue-sharing payout runbook: [docs/payout-runbook.md](docs/payout-runbook.md)
- Timezone audit: [docs/AUDIT-TIMEZONE.md](docs/AUDIT-TIMEZONE.md)
- Production readiness: [docs/production-readiness-todos.md](docs/production-readiness-todos.md)

---

## Bahasa Indonesia

KMP - ADNG Academy (academy.digitalcoop.id) adalah platform pembelajaran ekosistem digitalcoop.id. Cakupannya kursus, kelas, review, bagi hasil, dompet dan administrasi, ditambah **Program Node** — jaringan penjualan matriks biner yang digerakkan oleh **Voucher KMP** dari hasil penjualan produk. Pembayaran dan dompet terhubung lewat bridge ke digitalcoop.id.

### Teknologi

- **Frontend:** React 18, Vite, TypeScript, React Router, Axios, Recharts, Tailwind CSS
- **Backend:** Node.js 24, Express 4, TypeScript, Drizzle ORM, PostgreSQL
- **Sesi login:** cookie httpOnly yang disimpan di Redis
- **Penyimpanan berkas:** disk lokal atau Cloudflare R2
- **Tooling:** pnpm 10, tsx, esbuild, Vitest, ESLint, Husky

### Struktur proyek

| Lokasi | Isi |
|---|---|
| `client/` | Frontend React (Vite) |
| `server/` | API Express: `controllers/`, `routes/`, `lib/` (logika bisnis dan job), `schema/` (Drizzle), `middleware/` |
| `shared/` | Kode bersama client dan server (`@shared/*`) |
| `drizzle/` | Migration SQL |
| `tests/` | Test Vitest |
| `scripts/` | Skrip pemeliharaan (seed, CORS R2) |
| `docs/` | Spesifikasi, runbook dan rencana |

### Memulai

Kebutuhan: Node.js 24, pnpm 10, PostgreSQL, Redis.

1. `pnpm install`
2. Salin `.env.example` menjadi `.env`, lalu isi minimal `DATABASE_URL`, `SESSION_SECRET` dan `REDIS_URL`.
3. `pnpm db:migrate`, lalu bila perlu `pnpm db:seed` dan `pnpm db:seed-node`.
4. Jalankan API dengan `pnpm dev` (port 5100) dan frontend dengan `pnpm dev:client`. Vite meneruskan `/api` dan `/cdn` ke port 5100.

### Variabel lingkungan

| Kelompok | Variabel |
|---|---|
| Inti | `DATABASE_URL`, `PORT` (bawaan 5100), `HOST`, `NODE_ENV`, `ALLOWED_ORIGINS` |
| Sesi | `SESSION_SECRET`, `SESSION_PREFIX`, `REDIS_URL` |
| Bridge digitalcoop.id | `DIGITALCOOP_BRIDGE_URL`, `DIGITALCOOP_BRIDGE_KEY` |
| KYC | `KYC_ENCRYPTION_KEY` |
| Pembayaran | `MIDTRANS_SERVER_KEY`, `MIDTRANS_IS_PRODUCTION` |
| Penyimpanan | `STORAGE_DRIVER`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET_PUBLIC`, `R2_BUCKET_PRIVATE`, `R2_PUBLIC_URL_BASE`, `R2_PREFIX_KEY` |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_FROM_NAME` |
| Lainnya | `SOFFICE_BIN` (LibreOffice untuk konversi dokumen) |
| Frontend | `VITE_API_URL` (bawaan `/api`), `VITE_SHOW_ROLE_SWITCHER` (khusus pengembangan lokal) |

Jangan pernah meng-commit `.env`.

### Perintah

| Perintah | Kegunaan |
|---|---|
| `pnpm dev` / `pnpm dev:client` | API dengan hot reload / frontend Vite |
| `pnpm build` / `pnpm start` | Build produksi ke `dist/` / menjalankan `dist/server.mjs` |
| `pnpm check` · `pnpm lint` · `pnpm test` | Cek tipe · lint (nol peringatan) · test |
| `pnpm verify` | Semua di atas ditambah build, jalankan sebelum commit |
| `pnpm db:generate` / `pnpm db:migrate` | Membuat migration dari skema / menerapkan migration |

### Program Node (Voucher KMP)

- **Voucher KMP, bukan beli node.** Produk Academy terbagi tiga: Kursus Mandiri, Workshop (didampingi Mentor), dan E-Book (hanya dibaca di Ruang Belajar, tanpa ujian dan sertifikat). Jaringan penjualan digerakkan oleh **Voucher KMP** (1 voucher = Rp50.000 = 1 node).
  - **Dapat.** Pembelian yang **dibayar** memberi poin reward sesuai jenis konten (E-Book: 50% dari uang yang dibayar, Rp1.000 = 1 poin — contoh E-Book Rp200.000 memberi 100 poin; Kursus Mandiri dan Workshop bawaan 0, bisa diatur). Pembelian tanpa bayar (gratis, promo 100%, akses dari admin) memberi 0 poin, dan penulis yang membeli E-Book-nya sendiri tidak mendapat poin. **50 poin ditukar menjadi 1 Voucher KMP.**
  - **Beli.** Anggota juga dapat membeli Voucher KMP dari menu **Atur Node**, dibayar dari dompet Simpanan Sukarela (digitalcoop.id). Uangnya masuk ke Lembaga lebih dulu; escrow NODE POOL baru disisihkan ketika voucher beli dipakai untuk Join Node.
  - **Pakai.** 1 voucher = satu Join Node di jaringan; atau membayar kursus/E-Book (1 voucher = Rp50.000, kelipatan, sisanya dibayar cara biasa); atau menyewa Lapak Studio (hanya dengan voucher). Bagian kursus yang dibayar voucher tidak memberi poin reward.
- **Join Node.** Di menu **Atur Node**, anggota memasang voucher ke jaringan lewat **Join Node**. Join pertama menetapkan sponsor dari kode referral (bila kosong, sponsornya root). Join Node khusus anggota tertaut digitalcoop.id (SSO), karena bonus dibayar ke dompet digitalcoop.id.
- **Matriks biner.** Root adalah Superadmin, ditetapkan sekali dari menu *Matriks Binary Node* dan permanen. Node baru ditempatkan otomatis ke kaki sponsor yang lebih kecil (kiri bila sama), di slot kosong terluar.
- **Bonus.**
  - Sponsor 20% dan Pangkat 1% hingga 10 pangkat, keduanya dikreditkan seketika, atas nilai dasar Rp50.000 per node. Bonus Pangkat hanya untuk sponsor yang punya node aktif.
  - Pairing ditutup harian (WIB), dengan sisa kaki kuat dibawa ke hari berikutnya.
  - Akun BANNED tidak menerima bonus; akun SUSPENDED tetap menerima.
- **Escrow.** Sebagian uang yang dibayar untuk Kursus Mandiri, Workshop dan E-Book dicatat sebagai escrow NODE POOL (E-Book bawaan 65%, per jenis konten, bisa diatur). Sisanya dibagi Creator dan Lembaga. Lembaga menyetor escrow ke dompet NODE POOL secara manual, lalu Superadmin mencatat tiap setoran di *Analisa Jaringan*. Semua persentase diatur di *Konfigurasi Sistem → Bagi Hasil*.
- **Dana.** Pencairan bonus dibayar dari dompet **NODE POOL** di digitalcoop.id.
- **Pengaturan Superadmin** ada di *Aturan Program Node*:
  - **Cara pencairan bonus**, berlaku untuk semua anggota:
    - **Otomatis (EOD):** seluruh saldo bonus diposting ke dompet anggota setelah pergantian hari. Join Node ditutup setiap hari pukul 00.00–01.00 WIB, supaya yang diposting hanya penghasilan sampai hari kemarin.
    - **Manual:** anggota mencairkan sendiri nominal berapa pun hingga sebesar saldonya, dan Join Node terbuka 24 jam.
  - **Perhitungan Bonus Pairing:** interval 1–240 menit, bawaan 30. Bila cara pencairannya Otomatis, pertahankan paling lama 60 menit.
- **Nomor referensi.** Transaksi dompet memakai standar digitalcoop.id `{KODE}-{YY}-{URUT8}`: `ACA` untuk pembayaran kursus, `NOD` untuk pencairan bonus.

### Job latar belakang

Penjadwal 60 detik berjalan di dalam proses API (satu fork pm2). Tugasnya: kedaluwarsa pesanan, rekonsiliasi debit/VA, posting bagi hasil bulanan, penyapuan bonus Sponsor/Level node, pairing harian, posting otomatis EOD, rekonsiliasi pencairan bonus dan email notifikasi. Superadmin dapat melihat dan menjalankan job dari panel admin.

### Deploy

Produksi berjalan di academy.digitalcoop.id: kode di `/var/www/garuda-academy`, frontend di `/var/www/academy-portal`, proses pm2 `garuda-academy` di `127.0.0.1:5100`.

```bash
cd /var/www/garuda-academy && ./deploy-production.sh
```

Skrip ini membuat backup, menarik `origin/main`, meng-install, build, me-restart pm2, cek kesehatan dan menerbitkan frontend, dengan rollback bila gagal. **Migration tidak dijalankan otomatis.** Tinjau dulu, lalu jalankan `pnpm db:migrate`.

### Dokumentasi lanjutan

- Bridge dompet: [docs/SPEC-BRIDGE-DOMPET-DIGITALCOOP.md](docs/SPEC-BRIDGE-DOMPET-DIGITALCOOP.md)
- Bridge KYC: [docs/SPEC-BRIDGE-KYC-DIGITALCOOP.md](docs/SPEC-BRIDGE-KYC-DIGITALCOOP.md)
- Runbook pencairan bagi hasil: [docs/payout-runbook.md](docs/payout-runbook.md)
- Audit zona waktu: [docs/AUDIT-TIMEZONE.md](docs/AUDIT-TIMEZONE.md)
- Kesiapan produksi: [docs/production-readiness-todos.md](docs/production-readiness-todos.md)
