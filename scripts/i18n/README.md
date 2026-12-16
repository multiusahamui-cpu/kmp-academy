# Bahasa tampilan tambahan (ms, th, vi, zh, ar)

Indonesia dan Inggris selalu lengkap (`client/src/i18n/translations.ts`, `server/i18n/messages-en.ts`).
Bahasa lain disamakan berkala, misalnya akhir bulan. Sampai disamakan, teks baru atau yang berubah tampil dalam Bahasa Inggris.

Berkas yang dihasilkan (jangan disunting manual):

- `client/src/i18n/locales/<lang>.ts`: menu, tombol, dan label.
- `server/i18n/messages-<lang>.ts`: pesan respons server, notifikasi, dan email.
- `scripts/i18n/state/<lang>.json`: terjemahan beserta sidik teks sumbernya.

## Penyamaan berkala

1. `pnpm i18n:export ms > kerja-ms.tsv`
   Isinya teks yang belum ada atau yang sumbernya berubah, dengan kolom: nomor, jenis, teks Indonesia, teks Inggris.
2. Terjemahkan. Tulis berkas dengan format `nomor<TAB>terjemahan` per baris.
   - Pertahankan placeholder persis seperti sumbernya: `{{n}}` dan `{name}`.
   - Untuk jenis `pat`, pakai `{0}`, `{1}` seperti pada teks Inggris. Urutannya boleh berubah.
3. `pnpm i18n:import ms kerja-ms.tsv`
   Baris yang placeholder-nya tidak cocok akan ditolak.
4. Jalankan `npx vitest run tests/ui-locales.test.ts`.

Saat kunci dihapus atau placeholder sumber berubah, jalankan `pnpm i18n:import <lang>` tanpa berkas.
Perintah ini membuang terjemahan yang sudah tidak cocok, sehingga teks itu jatuh ke Bahasa Inggris.
Tes `ui-locales` gagal sampai langkah ini dijalankan.

Bahasa baru tampil di pemilih bahasa setelah ditambahkan ke `READY` di `client/src/components/LanguageSwitcher.tsx`.
