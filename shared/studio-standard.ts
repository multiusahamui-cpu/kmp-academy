// Pedoman Standar Penulisan KMP Academy: satu sumber untuk halaman pedoman (dibaca Creator), daftar periksa
// Content Studio (shared/studio.ts), dan aturan AI (server/lib/studio-ai.ts). Ubah angka di STD, semuanya ikut.

export const STANDARD_VERSION = "1.0";
export const STANDARD_DATE = "16 Desember 2026";

/** Angka standar. min/max = rentang anjuran; di luar rentang → peringatan (kecuali disebut wajib). */
export const STD = {
  ebook: {
    titleMin: 5,
    prefaceWords: [150, 400],
    chapters: [3, 12],
    chapterWords: [1500, 4000],
    totalWords: [8000, 40000],
    objectives: [2, 5],
    summary: [3, 7],
    exercises: [3, 5],
  },
  mandiri: {
    titleMin: 5,
    titleMax: 70,
    descriptionMinWords: 30,
    descriptionWords: [150, 500],
    outcomes: [3, 8],
    sessions: [4, 60],
    sessionWords: [600, 1500],
    sessionMinutes: [30, 60],
    objectives: [1, 3],
    summary: [3, 5],
    quiz: [5, 10],
    videoMaxMinutes: 10,
    examMin: 3,
    examShown: [20, 50],
    /** Bank soal ujian minimal sekian kali jumlah soal yang tampil. */
    examPoolFactor: 2,
  },
  /** Kecepatan baca untuk perkiraan menit sesi, dan panjang 1 Jam Pelajaran. */
  readWordsPerMinute: 200,
  jpMinutes: 45,
  maxWordsPerSentence: 20,
} as const;

export const range = (r: readonly [number, number]) => `${r[0].toLocaleString("id-ID")}–${r[1].toLocaleString("id-ID")}`;

// ------------------------------------------------------------------ isi halaman pedoman

export type StdBlock =
  | { p: string }
  | { list: string[]; ordered?: boolean }
  | { table: string[][] }
  | { code: string; lang: string; caption?: string }
  | { good: string; bad: string; note?: string }
  | { note: string };

export interface StdSection { id: string; title: string; blocks: StdBlock[] }

const E = STD.ebook;
const K = STD.mandiri;

export const STANDARD_SECTIONS: StdSection[] = [
  {
    id: "lingkup",
    title: "1. Ruang lingkup dan cara memakai pedoman",
    blocks: [
      { p: "Pedoman ini berlaku untuk semua materi di KMP Academy: E-Book dan Kursus Mandiri yang disusun di Content Studio, serta modul Teks yang ditulis langsung di menu Buat Materi. Tujuannya agar setiap materi mudah dipelajari, akurat, dan seragam mutunya." },
      { list: [
        "Daftar periksa Content Studio menjalankan pedoman ini secara otomatis. Butir merah (Wajib) harus beres sebelum naskah bisa dikirim ke Academy; butir kuning (Disarankan) sebaiknya diperbaiki.",
        "AI di Content Studio (menulis, Rapikan otomatis, Tanya AI, Terapkan usulan, terjemahan) diperintahkan mengikuti pedoman yang sama.",
        "Tim kurasi Lembaga memakai pedoman ini saat meninjau materi sebelum terbit dan sebelum Nomor Terbitan KMP (NTK) diberikan.",
      ] },
      { note: "Contoh di pedoman ini memakai judul \"Fullstack Developer untuk Pemula\": materi teknis yang memadukan paragraf penjelasan, langkah, dan blok kode." },
    ],
  },
  {
    id: "bahasa",
    title: "2. Bahasa dan gaya",
    blocks: [
      { list: [
        "Bahasa Indonesia baku sesuai KBBI dan EYD V. Untuk edisi terjemahan, bahasa baku negara tujuan.",
        `Kalimat aktif dan lugas, rata-rata paling banyak ${STD.maxWordsPerSentence} kata per kalimat. Satu gagasan per paragraf.`,
        "Sapa pembaca dengan \"Anda\" secara konsisten.",
        "Singkatan ditulis lengkap saat pertama muncul, mis. Application Programming Interface (API).",
        "Istilah asing dicetak miring hanya bila belum ada padanannya yang lazim. Istilah teknis yang sudah umum (server, database, framework) boleh ditulis biasa; pakai bentuk yang sama di seluruh naskah.",
        "Contoh memakai konteks koperasi dan UMKM Indonesia, dengan nama dan angka rekaan yang wajar.",
      ] },
      { good: "Jalankan server dengan perintah di bawah, lalu buka alamat http://localhost:3000 di browser Anda.", bad: "Server kemudian dapat dijalankan oleh pengguna dengan menggunakan perintah yang tertera di bawah ini, dan setelah itu alamat localhost dapat dibuka di browser untuk melihat hasilnya." },
    ],
  },
  {
    id: "format",
    title: "3. Format teks naskah",
    blocks: [
      { p: "Naskah ditulis sebagai teks dengan tanda format sederhana. Jangan memakai HTML. Format yang sama berlaku di Content Studio dan modul Teks Buat Materi." },
      { table: [
        ["Tulis", "Hasil"],
        ["Baris kosong", "Paragraf baru"],
        ["## Judul", "Subbab (hanya di isi bab/sesi)"],
        ["### Judul", "Sub-subbab"],
        ["- teks", "Butir"],
        ["1. teks", "Langkah bernomor"],
        ["**teks**", "Tebal, seperlunya untuk istilah kunci"],
        ["| a | b |", "Baris tabel"],
        ["```bahasa … ```", "Blok kode (lihat bagian 4)"],
        ["![keterangan](asset:…)", "Gambar dari tab Gambar & video (pakai tombol Sisipkan gambar)"],
      ] },
      { list: [
        "Setiap bab E-Book punya 2 subbab atau lebih; subbab tunggal tidak dianjurkan.",
        "Langkah kerja ditulis sebagai daftar bernomor, satu tindakan per langkah.",
        "Jangan memakai tebal untuk seluruh kalimat atau paragraf.",
      ] },
    ],
  },
  {
    id: "kode",
    title: "4. Blok kode",
    blocks: [
      { p: "Perintah terminal, potongan program, konfigurasi, dan data (Bash, PowerShell, JSON, JavaScript, TypeScript, SQL, YAML, HTML, CSS, dan lainnya) WAJIB ditulis di blok kode, bukan di paragraf. Blok kode tampil dengan latar khusus dan huruf lebar tetap; di ruang belajar ada tombol Salin, dan di PDF E-Book setiap blok ikut dilampirkan sebagai berkas yang bisa disalin." },
      { list: [
        "Pakai tombol Kode di editor, atau tulis baris ```bahasa, isi kode, lalu baris ``` sebagai penutup.",
        "Tulis nama bahasa setelah pagar pembuka (bash, powershell, json, javascript, sql, …) agar label dan lampiran berkasnya benar.",
        "Isi kode harus benar dan bisa dijalankan apa adanya. Uji dulu sebelum dikirim.",
        "Komentar di dalam kode singkat; penjelasan panjang ditulis di paragraf sebelum atau sesudah blok.",
        "Jangan memakai blok kode untuk teks biasa, dan jangan menaruh **tebal** atau ## di dalamnya (akan tampil apa adanya).",
        "Jangan menulis kata sandi, token, atau kunci API sungguhan. Pakai contoh seperti RAHASIA_ANDA.",
        "Satu blok sebaiknya paling banyak sekitar 25 baris agar tidak terpotong halaman di PDF; pecah program panjang menjadi beberapa blok dengan penjelasan di antaranya.",
      ] },
      { code: "mkdir kasir-koperasi\ncd kasir-koperasi\nnpm init -y\nnpm install express", lang: "bash", caption: "Contoh benar: perintah terminal di blok kode bash." },
      { code: "import express from \"express\";\n\nconst app = express();\napp.get(\"/api/anggota\", (req, res) => {\n  res.json([{ id: 1, nama: \"Sri Wahyuni\" }]);\n});\napp.listen(3000);", lang: "javascript", caption: "Contoh benar: potongan program dengan nama bahasa." },
      { good: "Pasang Express dengan perintah berikut:\n\n```bash\nnpm install express\n```", bad: "Pasang Express dengan mengetik npm install express di terminal.", note: "Daftar periksa memberi peringatan bila ada baris yang tampak seperti perintah atau kode di luar blok kode, dan bila blok kode belum ditutup." },
    ],
  },
  {
    id: "gambar",
    title: "5. Gambar, infografis, dan tabel",
    blocks: [
      { list: [
        "Setiap gambar punya keterangan singkat yang menjelaskan isinya.",
        "Pakai gambar milik sendiri, berlisensi bebas, atau buatan AI Content Studio yang sudah Anda periksa. Jangan memakai gambar orang lain tanpa izin.",
        "Infografis dipakai untuk alur, perbandingan, atau angka; teks di dalamnya sedikit dan mudah dibaca.",
        "Tangkapan layar aplikasi boleh dipakai; samarkan data pribadi (nama, nomor telepon, email, saldo).",
        "Tabel dipakai untuk data yang memang berkolom; jangan untuk tata letak.",
      ] },
    ],
  },
  {
    id: "akurasi",
    title: "6. Akurasi, kutipan, dan sumber",
    blocks: [
      { list: [
        "Jangan mengarang data, angka, nama peraturan, atau kutipan.",
        "Kutipan di teks ditulis (Penulis, Tahun) atau (Penulis, Tahun, hlm. x). Setiap kutipan wajib ada di Daftar Pustaka (format APA edisi 7). Kutipan tanpa Daftar Pustaka memblokir pengajuan E-Book.",
        "Untuk materi teknis, rujuk dokumentasi resmi (mis. dokumentasi Node.js, MDN Web Docs) dan sebutkan versi perangkat lunak yang dipakai.",
        "Penanda [PERLU SUMBER] ditulis AI bila tidak yakin akan suatu fakta. Naskah tidak bisa dikirim selama penanda masih ada. Bereskan dengan menambahkan sumber, menjadikannya pernyataan umum, atau menghapus kalimatnya; tombol \"Bereskan dengan AI\" di Tanya AI membantu sekaligus.",
        "Fakta tentang KMP Academy sendiri (poin, harga, kebijakan) hanya dari sumber resmi Lembaga.",
      ] },
      { good: "Express adalah framework web untuk Node.js yang banyak dipakai untuk membuat API (OpenJS Foundation, 2024).", bad: "Express dipakai oleh 85% perusahaan di Indonesia." },
    ],
  },
  {
    id: "ebook",
    title: "7. Struktur E-Book",
    blocks: [
      { p: "E-Book dibaca sebagai PDF, tanpa video. Satu E-Book = satu bahasa; edisi terjemahan dibuat sebagai proyek tersendiri dengan NTK sendiri." },
      { table: [
        ["Bagian", "Ketentuan"],
        ["Judul", `Wajib, minimal ${E.titleMin} karakter`],
        ["Sasaran pembaca", "Wajib"],
        ["Kata pengantar", `Wajib, ${range(E.prefaceWords)} kata`],
        ["Pendahuluan", "Wajib"],
        ["Bab", `Wajib minimal ${E.chapters[0]}, anjuran paling banyak ${E.chapters[1]}`],
        ["Isi per bab", `${range(E.chapterWords)} kata, 2 subbab atau lebih`],
        ["Total isi", `${range(E.totalWords)} kata`],
        ["Penutup", "Wajib"],
        ["Daftar pustaka", "Wajib bila ada kutipan (APA edisi 7)"],
        ["Glosarium, lampiran", "Bila perlu; setiap istilah glosarium lengkap dengan definisinya"],
        ["Tentang penulis", "Wajib"],
      ] },
      { p: "Setiap bab berisi:" },
      { table: [
        ["Unsur bab", "Ketentuan"],
        ["Tujuan bab", `Wajib minimal ${E.objectives[0]} butir (anjuran ${range(E.objectives)})`],
        ["Pengantar bab", "Singkat, menghubungkan dengan bab sebelumnya"],
        ["Isi", "Wajib; subbab dengan ## "],
        ["Contoh / studi kasus", "Disarankan di setiap bab"],
        ["Perhatian", "Bila ada risiko atau kesalahan umum"],
        ["Rangkuman", `Wajib minimal ${E.summary[0]} butir (anjuran ${range(E.summary)})`],
        ["Latihan / refleksi", `Wajib minimal ${E.exercises[0]} (anjuran ${range(E.exercises)})`],
      ] },
    ],
  },
  {
    id: "mandiri",
    title: "8. Struktur Kursus Mandiri",
    blocks: [
      { p: "Kursus Mandiri dipelajari per sesi di ruang belajar KMP Academy: teks, video pendek opsional, dan kuis, ditutup ujian akhir." },
      { table: [
        ["Bagian", "Ketentuan"],
        ["Judul", `Wajib minimal ${K.titleMin} karakter, anjuran paling banyak ${K.titleMax}`],
        ["Deskripsi", `Wajib minimal ${K.descriptionMinWords} kata, anjuran ${range(K.descriptionWords)} kata`],
        ["Sasaran peserta", "Wajib"],
        ["Capaian pembelajaran", `Wajib minimal ${K.outcomes[0]} butir (anjuran ${range(K.outcomes)}), kata kerja terukur: menjelaskan, menghitung, menyusun, menerapkan`],
        ["Sesi", `Wajib minimal ${K.sessions[0]}, anjuran paling banyak ${K.sessions[1]}; jumlah sesi mengikuti beban belajar`],
        ["Ujian akhir", `Bank soal wajib minimal ${K.examMin}; soal tampil ${range(K.examShown)}; bank soal minimal ${K.examPoolFactor}× soal tampil`],
      ] },
      { p: "Setiap sesi berisi:" },
      { table: [
        ["Unsur sesi", "Ketentuan"],
        ["Tujuan sesi", `Wajib minimal ${K.objectives[0]} butir (anjuran ${range(K.objectives)})`],
        ["Materi teks", `Wajib, ${range(K.sessionWords)} kata`],
        ["Video", `Opsional, paling lama ${K.videoMaxMinutes} menit; tautan diawali https://`],
        ["Contoh / studi kasus", "Disarankan"],
        ["Rangkuman", `Wajib minimal ${K.summary[0]} butir (anjuran ${range(K.summary)})`],
        ["Kuis", `Wajib minimal ${K.quiz[0]} soal (anjuran ${range(K.quiz)})`],
        ["Durasi", `${range(K.sessionMinutes)} menit per sesi`],
      ] },
      { p: `Durasi dihitung otomatis: membaca ${STD.readWordsPerMinute} kata per menit, ditambah panjang video dan 1 menit per soal kuis. Jam Pelajaran (JP) = ${STD.jpMinutes} menit; ujian dihitung 1 menit per soal tampil. Contoh: kursus 40 jam ≈ 40–48 sesi.` },
    ],
  },
  {
    id: "soal",
    title: "9. Soal kuis dan ujian",
    blocks: [
      { list: [
        "Tepat 4 opsi dan tepat 1 kunci jawaban.",
        "Pengecoh masuk akal dan panjang opsi setara; tidak ada dua opsi yang sama.",
        "Dilarang opsi \"semua benar\", \"semua salah\", atau \"tidak ada jawaban yang benar\".",
        "Hindari kalimat negatif ganda.",
        "Setiap soal punya pembahasan singkat: mengapa kunci benar.",
        "Tingkat kesulitan MUDAH / SEDANG / SULIT dengan komposisi sekitar 30 / 50 / 20.",
        "Soal menguji capaian pembelajaran, bukan hafalan kalimat dari materi.",
      ] },
      { code: "Perintah apa yang memasang paket Express ke proyek Node.js?\nA. npm install express   ← kunci\nB. npm start express\nC. node install express\nD. npm init express\nPembahasan: npm install mengunduh paket dan mencatatnya di package.json.", lang: "text", caption: "Contoh soal tingkat MUDAH." },
    ],
  },
  {
    id: "etika",
    title: "10. Netralitas, etika, dan hak cipta",
    blocks: [
      { list: [
        "Tanpa promosi produk atau layanan pihak lain. Menyebut perangkat lunak sebagai alat belajar (Node.js, Visual Studio Code) boleh, tanpa tautan afiliasi.",
        "Tanpa SARA, ujaran kebencian, atau konten yang merendahkan.",
        "Tanpa janji keuntungan, penghasilan, atau kepastian kerja.",
        "Hormati hak cipta: jangan menyalin teks, kode, atau gambar orang lain tanpa izin dan sumber. Kode dari dokumentasi resmi boleh dikutip seperlunya dengan menyebut sumbernya.",
        "Naskah yang dibantu AI tetap tanggung jawab Creator: baca, uji kodenya, dan periksa faktanya sebelum dikirim.",
        "Data pribadi orang nyata tidak boleh muncul di contoh.",
      ] },
    ],
  },
  {
    id: "contoh",
    title: "11. Contoh: satu sesi \"Fullstack Developer untuk Pemula\"",
    blocks: [
      { p: "Contoh berikut menunjukkan susunan satu sesi Kursus Mandiri yang memenuhi pedoman. Isinya dipersingkat." },
      { code: "Sesi 3: Membuat API Pertama dengan Express\n\nTujuan sesi\n- Membuat server Express yang berjalan di komputer sendiri.\n- Membuat endpoint GET yang mengirim data anggota dalam format JSON.\n\nMateri\n## Menyiapkan proyek\nKoperasi Maju Bersama ingin mencatat anggotanya lewat aplikasi web. Langkah pertama: menyiapkan proyek Node.js.\n\n```bash\nmkdir kasir-koperasi\ncd kasir-koperasi\nnpm init -y\nnpm install express\n```\n\n## Endpoint pertama\nBuat berkas index.js berisi kode berikut.\n\n```javascript\nimport express from \"express\";\nconst app = express();\napp.get(\"/api/anggota\", (req, res) => res.json([{ id: 1, nama: \"Sri Wahyuni\" }]));\napp.listen(3000);\n```\n\n1. Jalankan node index.js.\n2. Buka http://localhost:3000/api/anggota di browser.\n3. Pastikan data anggota tampil.\n\nRangkuman\n- npm init menyiapkan package.json.\n- Express membuat server web hanya dengan beberapa baris.\n- res.json mengirim data dalam format JSON.\n\nKuis: 5 soal (lihat contoh di bagian 9).", lang: "text", caption: "Kerangka sesi lengkap; di editor, setiap bagian diisi pada kolomnya sendiri." },
    ],
  },
  {
    id: "alur",
    title: "12. Alur sampai terbit",
    blocks: [
      { list: [
        "Susun naskah di Content Studio (atau modul di Buat Materi).",
        "Periksa dengan Tanya AI bila perlu, lalu bereskan semua butir merah di Daftar periksa.",
        "Kirim ke Academy sebagai draf; atur harga dan poin di Buat Materi, lalu ajukan untuk ditinjau.",
        "Tim kurasi meninjau berdasarkan pedoman ini. Bila disetujui, materi terbit dan mendapat Nomor Terbitan KMP (NTK) yang bisa diverifikasi publik.",
        "Perbaikan sesudah terbit dibuat sebagai edisi baru; edisi terjemahan mendapat NTK sendiri dengan rujukan ke NTK asli.",
      ], ordered: true },
    ],
  },
];
