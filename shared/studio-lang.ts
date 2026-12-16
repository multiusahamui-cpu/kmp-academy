// Bahasa edisi E-Book Content Studio. Satu E-Book = satu bahasa; edisi terjemahan adalah proyek (dan kelak kursus) tersendiri
// dengan NTK sendiri yang merujuk ke edisi aslinya. Bahasa berhuruf Latin dasar memakai huruf standar PDF; Arab, Mandarin,
// Jepang, Korea, Thailand, dan Vietnam memakai huruf Noto di server (Arab ditulis kanan-ke-kiri).

export const STUDIO_LANGS = ["id", "en", "ms", "es", "ar", "zh", "ja", "ko", "th", "vi"] as const;
export type StudioLang = (typeof STUDIO_LANGS)[number];
export const isStudioLang = (v: unknown): v is StudioLang => typeof v === "string" && (STUDIO_LANGS as readonly string[]).includes(v);

export interface LangInfo {
  /** Nama bahasa dalam Bahasa Indonesia (untuk Creator). */
  name: string;
  /** Nama bahasa dalam bahasanya sendiri (untuk pembaca). */
  native: string;
  /** Nama bahasa dalam Bahasa Inggris (untuk perintah AI). */
  english: string;
  /** Sudah bisa dipilih sebagai bahasa terjemahan (server juga memeriksa huruf PDF-nya terpasang). */
  ready: boolean;
  /** Ditulis kanan-ke-kiri. */
  rtl?: boolean;
}

export const LANGS: Record<StudioLang, LangInfo> = {
  id: { name: "Indonesia", native: "Bahasa Indonesia", english: "Indonesian", ready: false },
  en: { name: "Inggris", native: "English", english: "English", ready: true },
  ms: { name: "Melayu", native: "Bahasa Melayu", english: "Malay (Malaysia)", ready: true },
  es: { name: "Spanyol", native: "Español", english: "Spanish", ready: true },
  ar: { name: "Arab", native: "العربية", english: "Modern Standard Arabic", ready: true, rtl: true },
  zh: { name: "Mandarin", native: "中文", english: "Simplified Chinese (Mandarin)", ready: true },
  ja: { name: "Jepang", native: "日本語", english: "Japanese", ready: true },
  ko: { name: "Korea", native: "한국어", english: "Korean", ready: true },
  th: { name: "Thailand", native: "ไทย", english: "Thai", ready: true },
  vi: { name: "Vietnam", native: "Tiếng Việt", english: "Vietnamese", ready: true },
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
  /** Keterangan di bawah blok kode: nama berkas lampiran PDF. */
  codeFile: (name: string) => string;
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
  codeFile: (n) => `Berkas: ${n} (lampiran PDF)`,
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
  codeFile: (n) => `File: ${n} (PDF attachment)`,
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
  codeFile: (n) => `Fail: ${n} (lampiran PDF)`,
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
  codeFile: (n) => `Archivo: ${n} (adjunto del PDF)`,
};

const AR: PdfLabels = {
  chapter: "الفصل", preface: "تمهيد", introduction: "مقدمة", contents: "المحتويات", closing: "خاتمة", references: "المراجع",
  glossary: "مسرد المصطلحات", appendix: "ملحق", aboutAuthor: "عن المؤلف", objectives: "أهداف الفصل", example: "مثال / دراسة حالة",
  caution: "تنبيه", summary: "ملخص", exercises: "تمارين وتأملات", figure: "شكل", audience: "الفئة المستهدفة", level: "المستوى",
  levels: { DASAR: "مبتدئ", MENENGAH: "متوسط", LANJUT: "متقدم" }, copyright: "حقوق النشر", rightsReserved: "جميع الحقوق محفوظة.",
  publishedBy: "نشر بواسطة KMP Academy (academy.digitalcoop.id).", defaultEdition: "الطبعة الأولى",
  ntk: (n) => `رقم النشر KMP (NTK): ${n ?? "يُمنح عند النشر"}`, ntkNote: "رقم NTK هو رقم الفهرسة الداخلي لـ KMP Academy، وليس رقم ISBN.",
  prohibited: "يُحظر نسخ أو توزيع أو بيع أي جزء من هذا الكتاب بأي شكل من الأشكال دون إذن كتابي من المؤلف و KMP Academy.",
  translatedFrom: (t, n) => `مترجم عن: ${t}${n ? ` (NTK ${n})` : ""}`, translatedNote: "تُرجم بمساعدة الذكاء الاصطناعي وراجعه المؤلف.",
  codeFile: (n) => `الملف: ${n} (مرفق في PDF)`,
};

const ZH: PdfLabels = {
  chapter: "第", preface: "前言", introduction: "导论", contents: "目录", closing: "结语", references: "参考文献",
  glossary: "术语表", appendix: "附录", aboutAuthor: "关于作者", objectives: "本章目标", example: "示例 / 案例研究",
  caution: "注意", summary: "本章小结", exercises: "练习与思考", figure: "图", audience: "目标读者", level: "难度",
  levels: { DASAR: "初级", MENENGAH: "中级", LANJUT: "高级" }, copyright: "版权所有", rightsReserved: "保留所有权利。",
  publishedBy: "由 KMP Academy（academy.digitalcoop.id）出版。", defaultEdition: "第一版",
  ntk: (n) => `KMP 出版编号（NTK）：${n ?? "出版时分配"}`, ntkNote: "NTK 是 KMP Academy 的内部目录编号，不是 ISBN。",
  prohibited: "未经作者和 KMP Academy 书面许可，不得以任何形式复制、传播或出售本书的部分或全部内容。",
  translatedFrom: (t, n) => `译自：${t}${n ? `（NTK ${n}）` : ""}`, translatedNote: "本书借助人工智能翻译，并经作者审阅。",
  codeFile: (n) => `文件：${n}（PDF 附件）`,
};

const JA: PdfLabels = {
  chapter: "第", preface: "はじめに", introduction: "序論", contents: "目次", closing: "おわりに", references: "参考文献",
  glossary: "用語集", appendix: "付録", aboutAuthor: "著者について", objectives: "この章の目標", example: "例 / ケーススタディ",
  caution: "注意", summary: "まとめ", exercises: "演習と振り返り", figure: "図", audience: "対象読者", level: "レベル",
  levels: { DASAR: "初級", MENENGAH: "中級", LANJUT: "上級" }, copyright: "著作権", rightsReserved: "無断転載を禁じます。",
  publishedBy: "発行：KMP Academy（academy.digitalcoop.id）", defaultEdition: "初版",
  ntk: (n) => `KMP 発行番号（NTK）：${n ?? "発行時に付与"}`, ntkNote: "NTK は KMP Academy の内部目録番号であり、ISBN ではありません。",
  prohibited: "本書の一部または全部を、著者および KMP Academy の書面による許可なく、いかなる形式でも複製・配布・販売することを禁じます。",
  translatedFrom: (t, n) => `原書：${t}${n ? `（NTK ${n}）` : ""}`, translatedNote: "AI の支援により翻訳し、著者が確認しました。",
  codeFile: (n) => `ファイル：${n}（PDF 添付ファイル）`,
};

const KO: PdfLabels = {
  chapter: "제", preface: "머리말", introduction: "서론", contents: "목차", closing: "맺음말", references: "참고 문헌",
  glossary: "용어 해설", appendix: "부록", aboutAuthor: "저자 소개", objectives: "학습 목표", example: "예시 / 사례 연구",
  caution: "주의", summary: "요약", exercises: "연습 및 성찰", figure: "그림", audience: "대상 독자", level: "수준",
  levels: { DASAR: "초급", MENENGAH: "중급", LANJUT: "고급" }, copyright: "저작권", rightsReserved: "모든 권리 보유.",
  publishedBy: "발행: KMP Academy (academy.digitalcoop.id)", defaultEdition: "초판",
  ntk: (n) => `KMP 발행 번호(NTK): ${n ?? "발행 시 부여"}`, ntkNote: "NTK는 KMP Academy의 내부 목록 번호이며 ISBN이 아닙니다.",
  prohibited: "저자와 KMP Academy의 서면 허가 없이 이 책의 일부 또는 전부를 어떠한 형태로든 복제, 배포 또는 판매할 수 없습니다.",
  translatedFrom: (t, n) => `원서: ${t}${n ? ` (NTK ${n})` : ""}`, translatedNote: "AI의 도움으로 번역하고 저자가 검토했습니다.",
  codeFile: (n) => `파일: ${n} (PDF 첨부 파일)`,
};

const TH: PdfLabels = {
  chapter: "บทที่", preface: "คำนำ", introduction: "บทนำ", contents: "สารบัญ", closing: "บทส่งท้าย", references: "บรรณานุกรม",
  glossary: "อภิธานศัพท์", appendix: "ภาคผนวก", aboutAuthor: "เกี่ยวกับผู้เขียน", objectives: "วัตถุประสงค์ของบท", example: "ตัวอย่าง / กรณีศึกษา",
  caution: "ข้อควรระวัง", summary: "สรุป", exercises: "แบบฝึกหัดและการทบทวน", figure: "ภาพที่", audience: "กลุ่มผู้อ่าน", level: "ระดับ",
  levels: { DASAR: "พื้นฐาน", MENENGAH: "ปานกลาง", LANJUT: "ขั้นสูง" }, copyright: "ลิขสิทธิ์", rightsReserved: "สงวนลิขสิทธิ์",
  publishedBy: "จัดพิมพ์โดย KMP Academy (academy.digitalcoop.id)", defaultEdition: "พิมพ์ครั้งที่ 1",
  ntk: (n) => `หมายเลขสิ่งพิมพ์ KMP (NTK): ${n ?? "กำหนดเมื่อจัดพิมพ์"}`, ntkNote: "NTK เป็นหมายเลขแค็ตตาล็อกภายในของ KMP Academy ไม่ใช่ ISBN",
  prohibited: "ห้ามทำซ้ำ เผยแพร่ หรือจำหน่ายส่วนใดส่วนหนึ่งหรือทั้งหมดของหนังสือเล่มนี้ในรูปแบบใด ๆ โดยไม่ได้รับอนุญาตเป็นลายลักษณ์อักษรจากผู้เขียนและ KMP Academy",
  translatedFrom: (t, n) => `แปลจาก: ${t}${n ? ` (NTK ${n})` : ""}`, translatedNote: "แปลโดยใช้ AI ช่วยและตรวจทานโดยผู้เขียน",
  codeFile: (n) => `ไฟล์: ${n} (ไฟล์แนบใน PDF)`,
};

const VI: PdfLabels = {
  chapter: "Chương", preface: "Lời nói đầu", introduction: "Giới thiệu", contents: "Mục lục", closing: "Lời kết", references: "Tài liệu tham khảo",
  glossary: "Thuật ngữ", appendix: "Phụ lục", aboutAuthor: "Về tác giả", objectives: "Mục tiêu của chương", example: "Ví dụ / Nghiên cứu tình huống",
  caution: "Lưu ý", summary: "Tóm tắt", exercises: "Bài tập và suy ngẫm", figure: "Hình", audience: "Đối tượng độc giả", level: "Trình độ",
  levels: { DASAR: "Cơ bản", MENENGAH: "Trung cấp", LANJUT: "Nâng cao" }, copyright: "Bản quyền", rightsReserved: "Bảo lưu mọi quyền.",
  publishedBy: "Xuất bản bởi KMP Academy (academy.digitalcoop.id).", defaultEdition: "Ấn bản thứ nhất",
  ntk: (n) => `Số xuất bản KMP (NTK): ${n ?? "được cấp khi xuất bản"}`, ntkNote: "NTK là số danh mục nội bộ của KMP Academy, không phải ISBN.",
  prohibited: "Nghiêm cấm sao chép, phát hành hoặc bán một phần hay toàn bộ nội dung cuốn sách này dưới bất kỳ hình thức nào khi chưa có sự đồng ý bằng văn bản của tác giả và KMP Academy.",
  translatedFrom: (t, n) => `Dịch từ: ${t}${n ? ` (NTK ${n})` : ""}`, translatedNote: "Được dịch với sự hỗ trợ của AI và đã được tác giả kiểm duyệt.",
  codeFile: (n) => `Tệp: ${n} (tệp đính kèm PDF)`,
};

const LABELS: Partial<Record<string, PdfLabels>> = { id: ID, en: EN, ms: MS, es: ES, ar: AR, zh: ZH, ja: JA, ko: KO, th: TH, vi: VI };
/** Label PDF untuk bahasa edisi; bahasa yang belum punya label memakai Bahasa Inggris. */
export const pdfLabels = (lang: string): PdfLabels => LABELS[lang] ?? EN;

/** Judul bab: "Bab 3", "Chapter 3", "第3章", "제3장", "الفصل 3". */
export const chapterLabel = (lang: string, n: number): string =>
  lang === "zh" || lang === "ja" ? `第${n}章` : lang === "ko" ? `제${n}장` : `${pdfLabels(lang).chapter} ${n}`;
