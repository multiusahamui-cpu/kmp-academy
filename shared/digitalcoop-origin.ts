// Alamat digitalcoop.id pasangan Academy yang sedang dibuka.
// Produksi: academy.digitalcoop.id     → https://digitalcoop.id
// UAT     : academy.uat.digitalcoop.id → https://uat.digitalcoop.id
// Dulu ditulis mati ke produksi, sehingga penguji di UAT terlempar ke digitalcoop.id produksi saat
// "Masuk lewat digitalcoop.id" atau saat tiket SSO kedaluwarsa.
export const DIGITALCOOP_PRODUKSI = "https://digitalcoop.id";

export const digitalcoopOriginUntuk = (hostname: string | null | undefined): string => {
  const h = (hostname ?? "").toLowerCase().replace(/\.$/, "");
  if (h.startsWith("academy.") && h.endsWith("digitalcoop.id")) return `https://${h.slice("academy.".length)}`;
  return DIGITALCOOP_PRODUKSI;
};

/** Untuk browser: berdasarkan domain halaman saat ini. */
export const digitalcoopOrigin = (): string =>
  digitalcoopOriginUntuk(typeof window !== "undefined" ? window.location.hostname : null);
