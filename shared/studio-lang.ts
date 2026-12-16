// Bahasa edisi E-Book Content Studio. Satu E-Book = satu bahasa; edisi terjemahan adalah proyek (dan kelak kursus) tersendiri
// dengan NTK sendiri yang merujuk ke edisi aslinya. Tahap A membuka bahasa berhuruf Latin (PDF memakai font standar);
// Arab, Mandarin, Jepang, dan Korea menunggu dukungan font dan tulisan kanan-ke-kiri di PDF (Tahap B).

export const STUDIO_LANGS = ["id", "en", "ms", "es", "ar", "zh", "ja", "ko"] as const;
export type StudioLang = (typeof STUDIO_LANGS)[number];
export const isStudioLang = (v: unknown): v is StudioLang => typeof v === "string" && (STUDIO_LANGS as readonly string[]).includes(v);

export interface LangInfo {
  /** Nama bahasa dalam Bahasa Indonesia (untuk Creator). */
  name: string;
  /** Nama bahasa dalam bahasanya sendiri (untuk pembaca). */
  native: string;
  /** Nama bahasa dalam Bahasa Inggris (untuk perintah AI). */
  english: string;
  /** Sudah bisa dipilih sebagai bahasa terjemahan. */
  ready: boolean;
}

export const LANGS: Record<StudioLang, LangInfo> = {
  id: { name: "Indonesia", native: "Bahasa Indonesia", english: "Indonesian", ready: false },
  en: { name: "Inggris", native: "English", english: "English", ready: true },
  ms: { name: "Melayu", native: "Bahasa Melayu", english: "Malay (Malaysia)", ready: true },
  es: { name: "Spanyol", native: "Español", english: "Spanish", ready: true },
  ar: { name: "Arab", native: "العربية", english: "Arabic", ready: false },
  zh: { name: "Mandarin", native: "中文", english: "Simplified Chinese (Mandarin)", ready: false },
  ja: { name: "Jepang", native: "日本語", english: "Japanese", ready: false },
  ko: { name: "Korea", native: "한국어", english: "Korean", ready: false },
};

/** Bahasa tujuan yang bisa dipilih Creator sekarang. */
export const TRANSLATE_TARGETS: StudioLang[] = STUDIO_LANGS.filter((l) => LANGS[l].ready);

/** Status pekerjaan terjemahan yang disimpan di proyek hasil terjemahan. */
export interface TranslationState {
  status: "RUNNING" | "PAUSED" | "DONE";
  quality: "BEST" | "SAVER";
  /** Jumlah bagian (bagian depan & belakang + tiap bab) dan yang sudah selesai. */
  total: number;
  done: number;
  costRp: number;
  /** Alasan berhenti (PAUSED): koneksi putus, saldo token habis, server dimulai ulang, dll. */
  error?: string;
  startedAt: string;
  finishedAt?: string;
}

/** Label tetap di PDF E-Book per bahasa. */
export interface PdfLabels {
  chapter: string; preface: string; introduction: string; contents: string; closing: string; references: string; glossary: string;
  appendix: string; aboutAuthor: string; objectives: string; example: string; caution: string; summary: string; exercises: string;
  figure: string; audience: string; level: string; levels: Record<string, string>; copyright: string; rightsReserved: string;
  publishedBy: string; defaultEdition: string; ntk: (n: string | null) => string; ntkNote: string; prohibited: string;
  translatedFrom: (title: string, ntk: string | null) => string; translatedNote: string;
}

const ID: PdfLabels = {
  chapter: "Bab", preface: "Kata Pengantar", introduction: "Pendahuluan", contents: "Daftar Isi", closing: "Penutup", references: "Daftar Pustaka",
  glossary: "Glosarium", appendix: "Lampiran", aboutAuthor: "Tentang Penulis", objectives: "Tujuan bab", example: "Contoh / Studi Kasus",
  caution: "Perhatian", summary: "Rangkuman", exercises: "Latihan dan Refleksi", figure: "Gambar", audience: "Sasaran pembaca", level: "Tingkat",
  levels: { DASAR: "Dasar", MENENGAH: "Menengah", LANJUT: "Lanjut" }, copyright: "Hak cipta", rightsReserved: "Hak cipta dilindungi undang-undang.",
  publishedBy: "Diterbitkan oleh KMP Academy (academy.digitalcoop.id).", defaultEdition: "Edisi 1",
  ntk: (n) => `Nomor Terbitan KMP (NTK): ${n ?? "diberikan saat terbit"}`, ntkNote: "NTK adalah nomor katalog internal KMP Academy, bukan ISBN.",
  prohibited: "Dilarang memperbanyak, mengedarkan, atau menjual sebagian atau seluruh isi buku ini dalam bentuk apa pun tanpa izin tertulis dari penulis dan KMP Academy.",
  translatedFrom: (t, n) => `Terjemahan dari: ${t}${n ? ` (NTK ${n})` : ""}`, translatedNote: "Diterjemahkan dengan bantuan AI dan diperiksa oleh penulis.",
};

const EN: PdfLabels = {
  chapter: "Chapter", preface: "Preface", introduction: "Introduction", contents: "Contents", closing: "Closing", references: "References",
  glossary: "Glossary", appendix: "Appendix", aboutAuthor: "About the Author", objectives: "Chapter objectives", example: "Example / Case Study",
  caution: "Caution", summary: "Summary", exercises: "Exercises and Reflection", figure: "Figure", audience: "Intended readers", level: "Level",
  levels: { DASAR: "Basic", MENENGAH: "Intermediate", LANJUT: "Advanced" }, copyright: "Copyright", rightsReserved: "All rights reserved.",
  publishedBy: "Published by KMP Academy (academy.digitalcoop.id).", defaultEdition: "First edition",
  ntk: (n) => `KMP Publication Number (NTK): ${n ?? "assigned on publication"}`, ntkNote: "The NTK is KMP Academy's internal catalogue number, not an ISBN.",
  prohibited: "No part of this book may be reproduced, distributed, or sold in any form without written permission from the author and KMP Academy.",
  translatedFrom: (t, n) => `Translated from: ${t}${n ? ` (NTK ${n})` : ""}`, translatedNote: "Translated with AI assistance and reviewed by the author.",
};

const MS: PdfLabels = {
  chapter: "Bab", preface: "Prakata", introduction: "Pengenalan", contents: "Kandungan", closing: "Penutup", references: "Rujukan",
  glossary: "Glosari", appendix: "Lampiran", aboutAuthor: "Tentang Penulis", objectives: "Objektif bab", example: "Contoh / Kajian Kes",
  caution: "Perhatian", summary: "Rumusan", exercises: "Latihan dan Refleksi", figure: "Rajah", audience: "Sasaran pembaca", level: "Tahap",
  levels: { DASAR: "Asas", MENENGAH: "Pertengahan", LANJUT: "Lanjutan" }, copyright: "Hak cipta", rightsReserved: "Hak cipta terpelihara.",
  publishedBy: "Diterbitkan oleh KMP Academy (academy.digitalcoop.id).", defaultEdition: "Edisi pertama",
  ntk: (n) => `Nombor Terbitan KMP (NTK): ${n ?? "diberikan semasa diterbitkan"}`, ntkNote: "NTK ialah nombor katalog dalaman KMP Academy, bukan ISBN.",
  prohibited: "Tidak dibenarkan mengeluar ulang, mengedar, atau menjual mana-mana bahagian buku ini dalam apa jua bentuk tanpa izin bertulis daripada penulis dan KMP Academy.",
  translatedFrom: (t, n) => `Terjemahan daripada: ${t}${n ? ` (NTK ${n})` : ""}`, translatedNote: "Diterjemahkan dengan bantuan AI dan disemak oleh penulis.",
};

const ES: PdfLabels = {
  chapter: "Capítulo", preface: "Prólogo", introduction: "Introducción", contents: "Índice", closing: "Conclusión", references: "Referencias",
  glossary: "Glosario", appendix: "Anexo", aboutAuthor: "Sobre el autor", objectives: "Objetivos del capítulo", example: "Ejemplo / Estudio de caso",
  caution: "Atención", summary: "Resumen", exercises: "Ejercicios y reflexión", figure: "Figura", audience: "Público lector", level: "Nivel",
  levels: { DASAR: "Básico", MENENGAH: "Intermedio", LANJUT: "Avanzado" }, copyright: "Copyright", rightsReserved: "Todos los derechos reservados.",
  publishedBy: "Publicado por KMP Academy (academy.digitalcoop.id).", defaultEdition: "Primera edición",
  ntk: (n) => `Número de Publicación KMP (NTK): ${n ?? "se asigna al publicar"}`, ntkNote: "El NTK es el número de catálogo interno de KMP Academy, no un ISBN.",
  prohibited: "Queda prohibida la reproducción, distribución o venta total o parcial de este libro en cualquier forma sin permiso escrito del autor y de KMP Academy.",
  translatedFrom: (t, n) => `Traducido de: ${t}${n ? ` (NTK ${n})` : ""}`, translatedNote: "Traducido con ayuda de IA y revisado por el autor.",
};

/** Label PDF untuk bahasa edisi; bahasa yang belum punya label memakai Bahasa Inggris. */
export const pdfLabels = (lang: string): PdfLabels => (lang === "id" ? ID : lang === "ms" ? MS : lang === "es" ? ES : EN);
