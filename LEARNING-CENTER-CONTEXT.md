# Learning Center (academy.digitalcoop.id) — Latar Belakang & Deskripsi

Dokumen konteks untuk pengembangan integrasi KMP-ADNG Academy dengan aplikasi induk digitalcoop.id.
Disusun 16 Nov 2026, diperbarui 30 Nov 2026. Rencana kerja rinci: `docs/learning-center-plan.md`.
Panduan teknis (setup, perintah, deploy): `README.md`.

## 1. Latar belakang

- **digitalcoop.id** (repo `D:\app\garuda-superapp`) adalah super app koperasi digital KMP-ADNG: keanggotaan,
  KYC, Dompet, jurnal GL otomatis, dan role "5 Pihak" (Konsumen, Pekerja, IT Provider, Pengusaha, Investor)
  beserta role turunannya (mis. `content_creator` turunan Pihak Pekerja).
- Aplikasi induk sudah memiliki 8 domain/portal: digitalcoop.id, admin, pengurus, personalia, keuangan,
  operasional, loker, finance (semuanya `*.digitalcoop.id`, sertifikat Let's Encrypt per subdomain).
- Portal Loker dan Portal Finance memakai pola **dua arah**: login langsung di portal, atau masuk otomatis (SSO)
  dari menu di aplikasi induk dengan **tiket sekali pakai 60 detik** (`POST /api/auth/portal/sso/tiket`,
  hanya hash SHA-256 tiket yang disimpan, tiket dikirim lewat fragmen URL `#t=`). Kedua portal itu berbagi
  backend & database dengan digitalcoop.id.
- **KMP-ADNG Academy** (repo ini, `D:\app\garuda-academy`) adalah LMS **terpisah**: frontend React 18 + Vite
  (`client/`), backend Express + Drizzle + PostgreSQL (`server/`, skema DB `academy` dan `academy_node`,
  port 5100), sesi login cookie httpOnly di Redis.
  Status 30 Nov 2026: **sudah berjalan di produksi** (academy.digitalcoop.id, database `garuda_academy`),
  termasuk SSO, KYC, dompet lewat bridge, dan Program Node (bagian 9).

## 2. Tujuan

Menjadikan Academy sebagai **Learning Center** anggota KMP-ADNG — upskilling, pelatihan, kursus online, dan
belajar mandiri — khususnya untuk **Pihak Pekerja** dan turunannya **Content Creator**, di subdomain
`academy.digitalcoop.id`, dengan repo, backend, frontend, dan database tersendiri. Dari digitalcoop.id Academy
hanya meminjam **nama subdomain** dan **identitas anggota** (bukan database, bukan cookie sesi).

## 3. Deskripsi alur (keputusan pemilik)

1. **Pintu masuk.** Anggota dengan role Pihak Pekerja (termasuk Content Creator) melihat menu
   **"Learning Center"** di sidebar digitalcoop.id. Klik → tiket sekali pakai → `academy.digitalcoop.id/sso#t=…`.
   Backend Academy menukar tiket ke API digitalcoop.id secara **server-ke-server** (kunci antar-aplikasi di
   `.env` kedua sisi) dan menerima identitas anggota. Browser tidak membawa data pribadi.
2. **Kunjungan pertama — salin identitas dengan persetujuan.** Layar persetujuan (UU PDP) menampilkan data yang
   disalin: nama, nomor anggota/KTA, email, No HP, status KYC, wilayah, role. **Tidak** disalin: NIK utuh,
   foto KTP, saldo, hash password. Setuju → dibuat akun di `academy.users`, ditautkan lewat
   `digitalcoop_user_id`; waktu & versi persetujuan dicatat. Menolak → tidak ada data disimpan.
3. **Pilihan peran.** Sistem bertanya: **"Anda ingin Belajar atau menjadi Creator Konten?"**
   - Belajar → role `STUDENT`.
   - Creator Konten → role `CREATOR`, **hanya** bila anggota memegang role `content_creator` di digitalcoop.id
     (sumber kebenaran role); bila belum, diarahkan mengajukan role itu di digitalcoop.id.
   - MENTOR, ADMIN_SYSTEM, SUPERADMIN, DIRECTOR adalah peran internal Academy, diberikan di dalam Academy.
4. **Pilihan password** (kunjungan pertama): "Samakan dengan password digitalcoop.id" (anggota mengetik password
   digitalcoop sekali, Academy memverifikasinya ke API digitalcoop lalu menyimpan hash bcrypt **miliknya
   sendiri**) atau "Buat password baru". Setelah itu kedua password berdiri sendiri.
5. **Login langsung (opsional, kapan saja)** di academy.digitalcoop.id: email/No HP + password Academy, atau
   tombol **"Masuk dengan akun digitalcoop.id"**.
6. **ID & kartu identitas** mengikuti aturan Academy (`components/IdentityCard.tsx`):
   `PREFIX.YY.MM.NNNNNN` — prefix A (SUPERADMIN/ADMIN_SYSTEM/DIRECTOR), C (CREATOR), M (MENTOR), S (STUDENT);
   YY.MM = bulan bergabung; NNNNNN = `member_sequence` (identity, satu counter untuk semua role).
   ID Academy **berbeda** dari ID/nomor anggota digitalcoop (nomor anggota hanya disimpan sebagai rujukan).
7. **Sinkronisasi.** digitalcoop.id = sumber kebenaran identitas & role. Setiap login: profil disegarkan dan
   status dicek. Role Pekerja/`content_creator` dicabut/dibekukan, akun diblokir, atau anggota keluar → akses
   ditutup/dibekukan sesuai peran; riwayat belajar, nomor kartu, dan sertifikat tetap tersimpan.

## 4. Prinsip & batasan

- Sistem keuangan-adjacent: auditabilitas dan keamanan identitas di atas kecepatan.
- Jangan pernah menyalin hash password digitalcoop; jangan berbagi database atau cookie.
- Cookie sesi digitalcoop.id dibuat **tanpa** atribut `domain` (host-only) — jangan diubah menjadi
  `.digitalcoop.id`, agar cookie anggota tidak terkirim ke subdomain repo lain.
- Kunci antar-aplikasi dan secret hanya di `.env`, tidak pernah di repo atau chat.

## 5. Temuan awal di kode Academy (status per 30 Nov 2026: semua sudah dibereskan)

1. `authController.register` menerima `role` dari body → siapa pun bisa mendaftar sebagai ADMIN/MENTOR.
2. `JWT_SECRET` jatuh ke `"default_secret"` bila `.env` kosong → token bisa dipalsukan.
3. `users.email` wajib & unik, padahal sebagian anggota tidak punya email → login juga harus bisa via No HP.
4. Format nomor kartu di `views/admin/UserManagement.tsx` (`PREFIX.YY.NNNNNN`, tahun berjalan) berbeda dari
   `IdentityCard.tsx` (`PREFIX.YY.MM.NNNNNN`, tanggal bergabung); nomor dihitung ulang setiap tampil sehingga
   berubah bila role berubah → bekukan di kolom `card_number` saat terbit.
5. Port bawaan backend 3000 — ganti ke port khusus Academy (lihat bagian 7) agar tidak bentrok di server yang sama.

Penyelesaian: (1) pendaftaran publik selalu `STUDENT`, `role` dari body diabaikan; (2) JWT diganti sesi Redis
dengan `SESSION_SECRET` wajib; (3) login bisa dengan email atau No HP; (4) nomor kartu dibekukan di kolom
`card_number` saat terbit; (5) port 5100.

## 6. Keputusan terbuka

Semua sudah diputuskan:
- **Lebih dari satu role:** boleh. Role utama di `users.role` (menentukan kartu), role tambahan yang disetujui
  di `users.extra_roles`; izin = role + role tambahan.
- **Port dan runtime:** backend 5100 (127.0.0.1), Node.js 24, pnpm 10.
- **Model sesi:** session + Redis seperti digitalcoop.id (cookie httpOnly).

## 7. Lingkungan berjalan: berdampingan dengan digitalcoop.id

- Academy dijalankan **di server yang sama** dengan digitalcoop.id (VPS produksi), tetapi terpisah penuh:
  - **port backend sendiri** (bukan port backend digitalcoop.id maupun port dev portal 5174–5180); usul `5100`,
    final ditetapkan setelah cek `ss -ltnp` di server;
  - proses **pm2 sendiri** (`garuda-academy`), folder sendiri (mis. `/var/www/garuda-academy`), build frontend
    di `/var/www/academy-portal`;
  - **database & user PostgreSQL sendiri** pada instance PostgreSQL yang sama, skema `academy`;
  - Redis boleh instance yang sama tetapi **prefix key / nomor DB berbeda**;
  - nginx: server block `academy.digitalcoop.id` (disalin dari konfigurasi portal yang sudah stabil, lalu
    `location /api` diarahkan ke port Academy), sertifikat Let's Encrypt sendiri.
- Deploy memakai skrip sendiri (pola `deploy-production.sh` digitalcoop.id: build, health check, rollback),
  **bukan** skrip digitalcoop.id.

## 8. Standar dari digitalcoop.id yang diadopsi

### 8.1 Tech stack disamakan dengan digitalcoop.id (per 16 Nov 2026)

| Komponen | digitalcoop.id | Academy (30 Nov 2026) |
|---|---|---|
| Node.js | versi server produksi | 24 (`engines`) |
| Package manager | pnpm (`--frozen-lockfile`) | pnpm 10 |
| PostgreSQL | instance server produksi | instance yang sama, database `garuda_academy` |
| React / React DOM | ^18.3.1 | ^18.3.1 |
| Vite / @vitejs/plugin-react | ^6.4.2 / ^4.7.0 | ^6.4.2 / ^4.7.0 |
| TypeScript | 5.6.3 | 5.6.3 |
| Express | ^4.21.2 | ^4.21.2 |
| Drizzle ORM / drizzle-kit | ^0.45.2 / ^0.31.10 | ^0.45.2 / ^0.31.10 |
| pg | ^8.23.0 | ^8.23.0 |
| Tailwind CSS | ^3.4.17 | ^3.4.17 |
| Vitest / ESLint | ^4.1.0 / ^9.39.4 | ^4.1.0 / ^9.39.4 |
| Zod | ^3.24.2 | ^3.24.2 |
| bcryptjs | ^3.0.3 | ^3.0.3 |
| multer | ^2.5.0 | ^2.5.0 |
| Data fetching / routing | @tanstack/react-query ^5, wouter ^3 | axios + react-router-dom ^6 (dipertahankan) |
| Sesi | express-session + connect-redis ^9 + redis ^5 | sama |
| Build backend | esbuild bundle ESM (`"type": "module"`) | sama (`dist/server.mjs`) |

Catatan: penyamaan versi sudah selesai. Routing dan data fetching tetap axios + react-router-dom karena
memindahkannya hanya menambah risiko tanpa manfaat berarti.

### 8.2 `.env` standar (salin **nama dan pola**, isi nilai baru)

Disalin dari pola `.env.example` digitalcoop.id: `NODE_ENV`, `PORT`, `LOG_LEVEL`, `DATABASE_URL`,
`REDIS_URL`, `SESSION_SECRET` (atau `JWT_SECRET`), `ALLOWED_ORIGINS`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`,
`SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_SECURE`, `BACKUP_ENCRYPTION_KEY`, kredensial penyimpanan berkas (R2), plus
khusus Academy: `DIGITALCOOP_BRIDGE_URL`, `DIGITALCOOP_BRIDGE_KEY`.
Aturan: **semua secret dibuat baru untuk Academy** (tidak memakai ulang secret digitalcoop.id), SMTP boleh
akun yang sama, `.env` tidak pernah di-commit; yang di-commit hanya `.env.example` tanpa nilai.

### 8.3 Core engine yang diadopsi dari digitalcoop.id (sudah teruji di produksi)

Disalin lalu disesuaikan (bukan di-import lintas repo), dengan tes ikut dipindahkan:
- **Keamanan akun:** atur & ganti password, lupa password, OTP email (`server/lib/email-otp.ts`), throttle login
  (`server/lib/auth-throttle.ts`), pengenalan perangkat + OTP perangkat baru / >3 bulan
  (`server/member-security.ts`, `shared/device-otp.ts`), PIN bila nanti ada transaksi.
- **Notifikasi:** notifikasi in-app realtime + email (`server/security-notify.ts`, template `server/lib/email`),
  WebSocket untuk notifikasi realtime.
- **Superadmin:** broadcast pengumuman ke pengguna, **backup & restore terenkripsi**
  (`server/backup-system-service.ts`, `server/backup-encryption.ts`, `server/routes/backup-system.ts`,
  `scripts/backup-pg-encrypted.sh`, runbook `docs/BACKUP_RESTORE_RUNBOOK.md`), konfigurasi sistem
  (`server/routes/system-config.ts`), log audit.
- **Infrastruktur:** guard rute (`server/lib/route-guards.ts`), graceful shutdown, timeout fetch default,
  pagination, sanitasi dokumen HTML (`server/lib/html-document.ts`).

## 9. Program Node (per 30 Nov 2026; Voucher KMP per 16 Des 2026)

Program bonus berbasis node, skema DB `academy_node`. Logika: `server/lib/node-*.ts`,
`server/lib/voucher.ts`, `shared/node-program.ts`, `shared/voucher.ts`.

- **Node dari Voucher KMP (per 7 Des 2026; Voucher KMP per 16 Des 2026).** Node tidak dibeli langsung (`POST /node-program/topups` → 410). Node diperoleh dari **Voucher KMP** (1 voucher = Rp50.000 = 1 node), yang didapat dari poin reward atau dibeli.
  - Tipe kursus `EBOOK`: hanya modul PDF, tanpa ujian dan sertifikat (`shared/course.ts`, `shared/learning.ts`).
  - Pemenuhan pendaftaran E-Book (`server/lib/enrollment.ts`) mencatat dua hal di `server/lib/node-reward.ts`:
    - poin reward = floor(dibayar × `ebook_point_percent` / 100 / 1000), di `academy_node.reward_ledger` kind EBOOK;
    - escrow = dibayar × `ebook_escrow_percent`, di `academy_node.escrow_ledger` kind ACCRUE.
  - Sisa sesudah escrow dibagi Creator (`creator_share_percent`) dan Lembaga; `enrollments.escrow_share` menyimpan bagian escrow.
  - Tidak membayar → 0 poin dan 0 escrow. Penulis yang membeli bukunya sendiri → 0 poin.
  - Tukar poin: `node_points_per_node` poin = 1 Voucher KMP (kind REDEEM).
  - Beli Voucher KMP: order checkout `kind: VOUCHER` (`server/controllers/paymentController.ts`), nominal = jumlah × nilai voucher, dibayar dari Simpanan Sukarela (digitalcoop.id), uang masuk ke Lembaga. Saat order lunas, voucher ditambah (kind BELI di `server/lib/voucher.ts`); escrow NODE POOL belum dicatat. Satu order beli terbuka per anggota, dibatasi `VOUCHER_MAX_BUY`.
  - Join Node: `POST /node-program/join` membuat `node_lots` dengan source JOIN dan `topup_order_id` null (kind JOIN).
    Voucher dari poin dipakai lebih dulu; voucher hasil beli mencatat escrow NODE POOL terutang senilai voucher saat Join (`accrueBoughtJoin`).
    Join pertama memakai `resolveSponsor` dan `placeMemberInTree`, lalu bonus dikreditkan seperti lot biasa dengan
    nilai lot = node × `node_price` aturan aktif.
  - Voucher KMP juga dipakai di luar jaringan: membayar kursus/E-Book (1 voucher = Rp50.000, kelipatan) dan menyewa Lapak Studio (1 voucher = 1 Lapak); voucher hasil beli dipakai lebih dulu (`takeVouchers`).
  - Saldo poin dan voucher = jumlah delta. Kunci advisory per anggota mencegah saldo dipakai dua kali.
  - Escrow disetor manual ke NODE POOL; Superadmin mencatatnya (kind DEPOSIT) lewat `POST /superadmin/node-escrow/deposits`.

- **Matriks biner.** Root = Superadmin, ditetapkan sekali lewat menu *Matriks Binary Node*; permanen kecuali
  lewat sistem reset di masa depan (dijaga trigger `binary_tree_guard`). Anggota baru ditempatkan otomatis ke
  kaki sponsor yang lebih kecil (kiri bila sama), di slot kosong terluar.
- **Sponsor.** Dari perujuk saat pendaftaran digitalcoop.id (`referred_by`); bila kosong, kode referral
  Program Node (`KMP…`) diisi pada Join Node pertama (kosong → root). Halaman Atur Node menampilkan link referral ke
  pendaftaran digitalcoop.id dan kode Program Node (kartu "Ajak tim penjualan Anda").
- **Bonus.** Sponsor 20% dan Pangkat 1% hingga 10 pangkat (hanya sponsor yang punya node aktif), dikreditkan
  seketika. Pairing ditutup per hari bisnis WIB dengan carry-forward kaki kuat. Akun BANNED tidak menerima
  bonus; SUSPENDED tetap menerima.
- **Dana.** Escrow (Kursus Mandiri, Workshop, E-Book) disetor manual ke dompet **NODE POOL** di digitalcoop.id;
  pencairan bonus dibayar dari NODE POOL ke dompet anggota. Pembelian *node* langsung sudah ditutup; yang dibeli
  dari Simpanan Sukarela sekarang adalah **Voucher KMP** (uang ke Lembaga; riwayat beli node lama tetap ada). Nomor
  referensi mengikuti standar digitalcoop.id `{KODE}-{YY}-{URUT8}`: `ACA` pembayaran kursus, `NOD` pencairan bonus.
- **Pengaturan Superadmin** (*Aturan Program Node*, tabel `academy_node.settings`):
  - *Cara pencairan bonus* (berlaku semua anggota, anggota tidak memilih sendiri):
    **Otomatis (EOD)**: seluruh saldo bonus diposting setelah pergantian hari, Join Node ditutup setiap
    hari 00.00–01.00 WIB agar yang diposting hanya penghasilan sampai kemarin; layar pencairan anggota tetap
    tampil tetapi nonaktif, dengan notice kapital. **Manual**: anggota mencairkan nominal ≤ saldo bonus,
    Join Node terbuka 24 jam.
  - *Perhitungan Bonus Pairing*: interval job 1–240 menit (bawaan 30); untuk mode Otomatis sebaiknya ≤ 60.
- **Layar anggota:** Atur Node (poin, Tukar Poin, Beli Voucher KMP, Join Node), Bonus Harian Saya (kredit hari berjalan), Jaringan Saya (pohon pairing
  dan bonus hari ini), Cairkan Bonus. **Layar Superadmin:** Aturan Program Node, Matriks Binary Node,
  Analisa Jaringan (termasuk kartu Escrow konten untuk NODE POOL).
- **Manajemen akun & persetujuan:** Suspend / Blokir tetap / Aktifkan dengan alasan tercatat
  (`user_status_events`); persetujuan KYC dan role menampilkan hasil pemeriksaan, dengan pilihan
  Tolak-dan-ajukan-ulang atau Setujui-paksa dengan alasan.
