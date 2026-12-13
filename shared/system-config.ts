/**
 * Konfigurasi Sistem Academy — daftar parameter yang boleh diatur Superadmin.
 *
 * Sumber kebenaran daftar parameter ada DI SINI (kode), bukan di database:
 * database hanya menyimpan nilai yang sudah diubah (tabel academy.system_config).
 * Parameter yang tidak ada di daftar ini ditolak server. Secret (password
 * database, JWT_SECRET, SMTP) TIDAK PERNAH masuk ke sini — tetap di .env.
 *
 * Dipakai bersama oleh server (validasi, nilai bawaan) dan client (form, nilai bawaan).
 */

export type ConfigType = "boolean" | "integer" | "text" | "longtext" | "email" | "phone";
export type ConfigGroupId = "umum" | "keamanan" | "pembelajaran" | "pembayaran" | "bagihasil" | "poin" | "studio";

export interface ConfigDefinition {
  key: string;
  group: ConfigGroupId;
  label: string;
  description: string;
  type: ConfigType;
  /** Nilai bawaan (dipakai selama belum pernah diubah). Boolean ditulis "on"/"off". */
  defaultValue: string;
  min?: number;
  max?: number;
  maxLength?: number;
  unit?: string;
  allowEmpty?: boolean;
  /** true = boleh dibaca tanpa login lewat GET /api/config/public. */
  isPublic: boolean;
}

export const CONFIG_GROUPS: { id: ConfigGroupId; label: string; description: string }[] = [
  { id: "umum", label: "Umum & Akses", description: "Identitas situs, kontak bantuan, pengumuman, maintenance, dan pendaftaran." },
  { id: "keamanan", label: "Keamanan Sesi", description: "Masa berlaku login, auto-logout, dan aturan password." },
  { id: "pembelajaran", label: "Pembelajaran", description: "Nilai bawaan ujian dan batas unggah materi." },
  { id: "pembayaran", label: "Pembayaran", description: "Rekening tujuan transfer manual. Tidak ditampilkan ke publik; hanya kepada pemilik order." },
  { id: "bagihasil", label: "Bagi Hasil", description: "Pembagian hasil penjualan kursus antara Creator pemilik kursus, Mentor, dan Lembaga. Berlaku untuk pendaftaran berikutnya." },
  { id: "poin", label: "Poin Reward & Escrow Node", description: "Poin reward ditetapkan Creator per konten dan bisa diubah kapan saja (juga sesudah terbit). Escrow NODE POOL = persentase yang sama dengan poin reward konten saat dibeli (poin 5% → escrow 5% dari uang yang dibayar), diambil lebih dulu; sisanya dibagi seperti biasa. Persentase di sini hanya bawaan untuk konten lama yang belum ditetapkan Creator." },
  { id: "studio", label: "Lapak Content Studio", description: "Sewa Lapak di Content Studio untuk Creator menyusun E-Book dan Kursus Mandiri. Dua cara: bayar dengan Node Cadangan (node berkurang; escrow NODE POOL di baliknya kembali ke Lembaga), atau Sewa Node dengan uang (seluruh uang masuk NODE POOL dan Creator mendapat Node Cadangan)." },
];

export const CONFIG_DEFINITIONS: ConfigDefinition[] = [
  // ── Umum & Akses ──
  {
    key: "site_name", group: "umum", type: "text", isPublic: true,
    label: "Nama situs",
    description: "Ditampilkan di kepala halaman dan sidebar.",
    defaultValue: "KMP - ADNG ACADEMY", maxLength: 60,
  },
  {
    key: "support_email", group: "umum", type: "email", isPublic: true,
    label: "Email bantuan",
    description: "Alamat email yang ditampilkan kepada pengguna untuk bantuan.",
    defaultValue: "support.academy@digitalcoop.id", maxLength: 120,
  },
  {
    key: "support_whatsapp", group: "umum", type: "phone", isPublic: true,
    label: "WhatsApp bantuan",
    description: "Nomor WhatsApp bantuan, format internasional (contoh +62812...).",
    defaultValue: "+628128089916", maxLength: 20,
  },
  {
    key: "project_lead", group: "umum", type: "text", isPublic: true,
    label: "Lead Project",
    description: "Nama penanggung jawab proyek yang ditampilkan di footer.",
    defaultValue: "Ulpermadi Ibrahim", maxLength: 80,
  },
  {
    key: "office_address", group: "umum", type: "longtext", isPublic: true,
    label: "Lokasi",
    description: "Alamat domisili yang ditampilkan di footer.",
    defaultValue: "Jl. Talang Betutu No. 7A, Kelurahan Kebon Melati, Kecamatan Tanah Abang, Jakarta Pusat", maxLength: 300,
  },
  {
    key: "announcement_text", group: "umum", type: "longtext", isPublic: true, allowEmpty: true,
    label: "Teks pengumuman",
    description: "Tampil sebagai pita di bagian atas semua halaman. Kosongkan untuk menyembunyikan.",
    defaultValue: "", maxLength: 300,
  },
  {
    key: "maintenance_mode", group: "umum", type: "boolean", isPublic: true,
    label: "Mode maintenance",
    description: "Bila aktif, hanya Superadmin yang bisa login dan memakai aplikasi; pengguna lain melihat pesan maintenance.",
    defaultValue: "off",
  },
  {
    key: "maintenance_message", group: "umum", type: "longtext", isPublic: true,
    label: "Pesan maintenance",
    description: "Pesan yang dilihat pengguna selama mode maintenance aktif.",
    defaultValue: "Sistem sedang dalam pemeliharaan. Silakan coba beberapa saat lagi.", maxLength: 300,
  },
  {
    key: "registration_open", group: "umum", type: "boolean", isPublic: true,
    label: "Pendaftaran publik dibuka",
    description: "Bila dimatikan, form Daftar Baru disembunyikan dan server menolak pendaftaran baru.",
    defaultValue: "on",
  },

  // ── Keamanan Sesi ──
  {
    key: "login_session_hours", group: "keamanan", type: "integer", isPublic: false,
    label: "Masa berlaku login",
    description: "Lama sebuah login berlaku sebelum pengguna harus masuk lagi. Berlaku untuk login berikutnya.",
    defaultValue: "24", min: 1, max: 168, unit: "jam",
  },
  {
    key: "auto_logout_minutes", group: "keamanan", type: "integer", isPublic: true,
    label: "Auto-logout saat diam",
    description: "Pengguna dikeluarkan otomatis setelah tidak ada aktivitas selama waktu ini. Isi 0 untuk menonaktifkan.",
    defaultValue: "0", min: 0, max: 720, unit: "menit",
  },
  {
    key: "password_min_length", group: "keamanan", type: "integer", isPublic: true,
    label: "Panjang minimal password",
    description: "Berlaku untuk pendaftaran akun baru dan ganti password.",
    defaultValue: "8", min: 8, max: 64, unit: "karakter",
  },

  // ── Pembelajaran ──
  {
    key: "default_passing_grade", group: "pembelajaran", type: "integer", isPublic: true,
    label: "Nilai lulus ujian bawaan",
    description: "Nilai awal yang terisi saat Creator membuat ujian baru; Creator tetap bisa mengubahnya per kursus.",
    defaultValue: "70", min: 1, max: 100, unit: "poin",
  },
  {
    key: "max_upload_mb", group: "pembelajaran", type: "integer", isPublic: true,
    label: "Batas ukuran unggah materi",
    description: "Ukuran maksimal satu berkas materi. Batas atas 50 MB mengikuti batas nginx.",
    defaultValue: "50", min: 1, max: 50, unit: "MB",
  },
  // ── Pembayaran ──
  {
    key: "payment_bank_name", group: "pembayaran", type: "text", isPublic: false, allowEmpty: true,
    label: "Bank tujuan transfer manual",
    description: "Nama bank rekening koperasi untuk transfer manual. Kosong = transfer manual dinonaktifkan.",
    defaultValue: "", maxLength: 60,
  },
  {
    key: "payment_bank_account_number", group: "pembayaran", type: "text", isPublic: false, allowEmpty: true,
    label: "Nomor rekening tujuan",
    description: "Nomor rekening (angka, boleh dengan spasi atau tanda hubung).",
    defaultValue: "", maxLength: 40,
  },
  {
    key: "payment_bank_account_name", group: "pembayaran", type: "text", isPublic: false, allowEmpty: true,
    label: "Nama pemilik rekening",
    description: "Nama pemilik rekening sebagaimana tercatat di bank.",
    defaultValue: "", maxLength: 100,
  },

  // ── Bagi Hasil ──
  {
    key: "creator_share_percent", group: "bagihasil", type: "integer", isPublic: false,
    label: "Bagian Creator pemilik kursus",
    description: "Persentase hasil penjualan untuk Creator pemilik kursus. Sisanya untuk Lembaga KMP Academy. Dicatat per pendaftaran saat terjadi; mengubah angka ini tidak mengubah pendaftaran yang sudah ada.",
    defaultValue: "70", min: 0, max: 100, unit: "%",
  },
  {
    key: "workshop_owner_percent", group: "bagihasil", type: "integer", isPublic: false,
    label: "Workshop: bagian pemilik materi",
    description: "Persentase hasil penjualan workshop untuk Creator pemilik materi. Dicatat per pendaftaran saat terjadi.",
    defaultValue: "60", min: 0, max: 100, unit: "%",
  },
  {
    key: "workshop_mentor_percent", group: "bagihasil", type: "integer", isPublic: false,
    label: "Workshop: bagian Mentor",
    description: "Persentase hasil penjualan workshop untuk Mentor pengampu. Sisanya (setelah bagian pemilik materi dan Mentor) untuk Lembaga. Bila jumlah dengan bagian pemilik melebihi 100, bagian Mentor dipangkas.",
    defaultValue: "25", min: 0, max: 100, unit: "%",
  },

  // ── Poin Reward & Escrow Node ──
  {
    key: "mandiri_point_percent", group: "poin", type: "integer", isPublic: false,
    label: "Kursus Mandiri: poin reward bawaan (konten lama)",
    description: "Hanya untuk Kursus Mandiri yang belum menetapkan poin reward sendiri (konten lama); konten lain memakai persentase yang ditetapkan Creator (bisa diubah kapan saja). Persentase dari uang yang dibayar pembeli yang menjadi poin reward (Rp1.000 = 1 poin). Contoh 10%: kursus Rp200.000 memberi 20 poin. Pembelian tanpa bayar memberi 0 poin; 0 = jenis ini tidak memberi poin.",
    defaultValue: "0", min: 0, max: 100, unit: "%",
  },
  {
    key: "mandiri_escrow_percent", group: "poin", type: "integer", isPublic: false,
    label: "Kursus Mandiri: escrow bawaan (konten lama)",
    description: "Hanya untuk Kursus Mandiri yang belum ditetapkan poin reward-nya oleh Creator (konten lama). Konten dengan poin reward dari Creator: escrow = persentase poin reward yang sama. Persentase dari uang yang dibayar yang disisihkan sebagai escrow NODE POOL; sisanya dibagi seperti biasa (Creator, Mentor, Lembaga).",
    defaultValue: "0", min: 0, max: 100, unit: "%",
  },
  {
    key: "workshop_point_percent", group: "poin", type: "integer", isPublic: false,
    label: "Workshop: poin reward bawaan (konten lama)",
    description: "Hanya untuk Workshop yang belum menetapkan poin reward sendiri (konten lama); konten lain memakai persentase yang ditetapkan Creator (bisa diubah kapan saja). Persentase dari uang yang dibayar pembeli yang menjadi poin reward (Rp1.000 = 1 poin). Contoh 10%: workshop Rp500.000 memberi 50 poin. Pembelian tanpa bayar memberi 0 poin; 0 = jenis ini tidak memberi poin.",
    defaultValue: "0", min: 0, max: 100, unit: "%",
  },
  {
    key: "workshop_escrow_percent", group: "poin", type: "integer", isPublic: false,
    label: "Workshop: escrow bawaan (konten lama)",
    description: "Hanya untuk Workshop yang belum ditetapkan poin reward-nya oleh Creator (konten lama). Konten dengan poin reward dari Creator: escrow = persentase poin reward yang sama. Persentase dari uang yang dibayar yang disisihkan sebagai escrow NODE POOL; sisanya dibagi seperti biasa (Creator, Mentor, Lembaga).",
    defaultValue: "0", min: 0, max: 100, unit: "%",
  },
  {
    key: "ebook_point_percent", group: "poin", type: "integer", isPublic: false,
    label: "E-Book: poin reward bawaan (konten lama)",
    description: "Hanya untuk E-Book yang belum menetapkan poin reward sendiri (konten lama); konten lain memakai persentase yang ditetapkan Creator (bisa diubah kapan saja). Persentase dari uang yang dibayar pembeli yang menjadi poin reward (Rp1.000 = 1 poin). Contoh 50%: E-Book Rp200.000 memberi 100 poin. Pembelian tanpa bayar memberi 0 poin; 0 = jenis ini tidak memberi poin.",
    defaultValue: "50", min: 0, max: 100, unit: "%",
  },
  {
    key: "ebook_escrow_percent", group: "poin", type: "integer", isPublic: false,
    label: "E-Book: escrow bawaan (konten lama)",
    description: "Hanya untuk E-Book yang belum ditetapkan poin reward-nya oleh Creator (konten lama). Konten dengan poin reward dari Creator: escrow = persentase poin reward yang sama. Persentase dari uang yang dibayar yang disisihkan sebagai escrow NODE POOL; sisanya dibagi seperti biasa (Creator, Mentor, Lembaga).",
    defaultValue: "65", min: 0, max: 100, unit: "%",
  },
  {
    key: "node_points_per_node", group: "poin", type: "integer", isPublic: false,
    label: "Poin untuk 1 node",
    description: "Jumlah poin reward yang ditukar menjadi 1 Node Cadangan.",
    defaultValue: "50", min: 1, max: 100000, unit: "poin",
  },

  // ── Lapak Content Studio ──
  {
    key: "studio_lapak_price", group: "studio", type: "integer", isPublic: false,
    label: "Harga Sewa Node per Lapak",
    description: "Harga Sewa Node: biaya 1 Lapak Content Studio bila dibayar dengan uang (dompet digitalcoop.id, dompet Academy, Virtual Account, atau transfer manual). Seluruh uang masuk NODE POOL (dompet digitalcoop.id langsung ke dompet NODE POOL; cara lain menjadi escrow yang disetor Admin), dan Creator mendapat Node Cadangan.",
    defaultValue: "50000", min: 1000, max: 10000000, unit: "Rp",
  },
  {
    key: "studio_lapak_nodes_per_month", group: "studio", type: "integer", isPublic: false,
    label: "Node Cadangan per Lapak",
    description: "Jumlah Node Cadangan per 1 Lapak. Bayar dengan node: sejumlah ini dipakai (hangus, tidak dipasang di jaringan; escrow NODE POOL di baliknya kembali ke Lembaga). Sewa Node dengan uang: sejumlah ini diberikan kepada Creator.",
    defaultValue: "1", min: 1, max: 100, unit: "node",
  },
  {
    key: "studio_lapak_quota_mb", group: "studio", type: "integer", isPublic: false,
    label: "Kapasitas penyimpanan per Lapak",
    description: "Kapasitas berkas yang ditambahkan setiap 1 Lapak, digabung dengan kapasitas sebelumnya. Unggahan baru ditolak bila kapasitas penuh. Berlaku untuk sewa berikutnya.",
    defaultValue: "50", min: 1, max: 10000, unit: "MB",
  },
  {
    key: "studio_lapak_grace_days", group: "studio", type: "integer", isPublic: false,
    label: "Masa tenggang setelah sewa habis",
    description: "Masa aktif Lapak = tanggal sewa terakhir + 1 bulan. Selama masa tenggang Lapak masih bisa dipakai. Setelah lewat, Lapak terkunci (tidak bisa mengunggah atau membuat baru); materi yang sudah terbit di KMP Academy tetap tayang.",
    defaultValue: "7", min: 0, max: 60, unit: "hari",
  },
  {
    key: "studio_ai_budget_rp", group: "studio", type: "integer", isPublic: false,
    label: "Saldo AI teks & gambar per Lapak",
    description: "Saldo yang ditambahkan setiap 1 Lapak (1 Node atau Sewa Node) untuk tulisan dan infografis (Claude Sonnet 5.5 / Haiku 5.5) serta ilustrasi (fal). Saldo digabung dengan sisa sebelumnya dan tidak di-reset bulanan; bila habis, Creator menambah Node. Biaya tiap permintaan dihitung dari token atau jumlah gambar yang benar-benar dipakai. Berlaku untuk sewa berikutnya.",
    defaultValue: "35000", min: 0, max: 10000000, unit: "rupiah",
  },
  {
    key: "studio_video_seconds_per_month", group: "studio", type: "integer", isPublic: false,
    label: "Saldo klip video AI per Lapak",
    description: "Detik klip video (fal, 720p tanpa suara, 4–12 detik per klip) yang ditambahkan setiap 1 Lapak, digabung dengan sisa sebelumnya. Video tidak dihitung ke kapasitas MB. Berlaku untuk sewa berikutnya.",
    defaultValue: "30", min: 0, max: 3600, unit: "detik",
  },
  {
    key: "studio_usd_idr_rate", group: "studio", type: "integer", isPublic: false,
    label: "Kurs USD untuk biaya AI",
    description: "Kurs yang dipakai untuk mengubah tagihan Anthropic dan fal (dalam dolar AS) menjadi rupiah saat menghitung kuota AI.",
    defaultValue: "16500", min: 1000, max: 100000, unit: "rupiah/USD",
  },
  {
    key: "studio_fal_image_milli_usd", group: "studio", type: "integer", isPublic: false,
    label: "Harga ilustrasi fal per gambar",
    description: "Harga satu gambar di fal dalam mili-dolar (1/1000 USD). Seedream 4.5 = 40 (US$0,04).",
    defaultValue: "40", min: 0, max: 10000, unit: "mili-USD",
  },
  {
    key: "studio_fal_video_milli_usd_per_second", group: "studio", type: "integer", isPublic: false,
    label: "Harga klip video fal per detik",
    description: "Harga satu detik klip video di fal dalam mili-dolar (1/1000 USD). Seedance 1.5 Pro 720p tanpa suara ≈ 26 (US$0,026).",
    defaultValue: "26", min: 0, max: 10000, unit: "mili-USD",
  },
];

const DEFINITION_BY_KEY = new Map(CONFIG_DEFINITIONS.map((d) => [d.key, d]));

export function getConfigDefinition(key: string): ConfigDefinition | undefined {
  return DEFINITION_BY_KEY.get(key);
}

export type ConfigValidation = { ok: true; value: string } | { ok: false; message: string };

/** Memvalidasi dan menormalkan nilai yang akan disimpan. */
export function validateConfigValue(def: ConfigDefinition, raw: unknown): ConfigValidation {
  let text: string;
  if (typeof raw === "boolean") text = raw ? "on" : "off";
  else if (typeof raw === "number" && Number.isFinite(raw)) text = String(raw);
  else if (typeof raw === "string") text = raw.trim();
  else return { ok: false, message: `${def.label}: nilai tidak valid.` };

  switch (def.type) {
    case "boolean": {
      const v = text.toLowerCase();
      if (v === "on" || v === "true") return { ok: true, value: "on" };
      if (v === "off" || v === "false") return { ok: true, value: "off" };
      return { ok: false, message: `${def.label}: pilih aktif atau nonaktif.` };
    }
    case "integer": {
      if (!/^\d+$/.test(text)) return { ok: false, message: `${def.label}: harus berupa bilangan bulat.` };
      const n = Number(text);
      if (def.min !== undefined && n < def.min) return { ok: false, message: `${def.label}: minimal ${def.min}${def.unit ? " " + def.unit : ""}.` };
      if (def.max !== undefined && n > def.max) return { ok: false, message: `${def.label}: maksimal ${def.max}${def.unit ? " " + def.unit : ""}.` };
      return { ok: true, value: String(n) };
    }
    default: {
      if (!text) {
        return def.allowEmpty ? { ok: true, value: "" } : { ok: false, message: `${def.label}: tidak boleh kosong.` };
      }
      if (def.maxLength !== undefined && text.length > def.maxLength) {
        return { ok: false, message: `${def.label}: maksimal ${def.maxLength} karakter.` };
      }
      if (def.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
        return { ok: false, message: `${def.label}: format email tidak valid.` };
      }
      if (def.type === "phone" && !/^\+?\d{8,15}$/.test(text)) {
        return { ok: false, message: `${def.label}: hanya angka, boleh diawali +, 8-15 digit.` };
      }
      return { ok: true, value: text };
    }
  }
}

/** Nilai efektif sebuah parameter: nilai tersimpan bila valid, selain itu nilai bawaan. */
export function resolveConfigValue(def: ConfigDefinition, stored: string | undefined): string {
  if (stored === undefined) return def.defaultValue;
  const checked = validateConfigValue(def, stored);
  return checked.ok ? checked.value : def.defaultValue;
}

/** Bentuk konfigurasi publik yang dikirim ke browser (tanpa login). */
export interface PublicConfig {
  siteName: string;
  supportEmail: string;
  supportWhatsapp: string;
  projectLead: string;
  officeAddress: string;
  announcementText: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  registrationOpen: boolean;
  autoLogoutMinutes: number;
  passwordMinLength: number;
  defaultPassingGrade: number;
  maxUploadMb: number;
}

/** Menyusun PublicConfig dari fungsi pembaca nilai (key -> nilai efektif). */
export function buildPublicConfig(read: (key: string) => string): PublicConfig {
  return {
    siteName: read("site_name"),
    supportEmail: read("support_email"),
    supportWhatsapp: read("support_whatsapp"),
    projectLead: read("project_lead"),
    officeAddress: read("office_address"),
    announcementText: read("announcement_text"),
    maintenanceMode: read("maintenance_mode") === "on",
    maintenanceMessage: read("maintenance_message"),
    registrationOpen: read("registration_open") === "on",
    autoLogoutMinutes: Number(read("auto_logout_minutes")),
    passwordMinLength: Number(read("password_min_length")),
    defaultPassingGrade: Number(read("default_passing_grade")),
    maxUploadMb: Number(read("max_upload_mb")),
  };
}

export const DEFAULT_PUBLIC_CONFIG: PublicConfig = buildPublicConfig(
  (key) => getConfigDefinition(key)?.defaultValue ?? "",
);
