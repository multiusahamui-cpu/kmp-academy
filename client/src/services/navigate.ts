/** Pindah ke halaman lain dari komponen yang tidak memegang navigasi App (mis. modal atau tab bersarang). */
const EVENT = 'kmp:navigate';

export const navigateTo = (view: string) => window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: view }));

export const onNavigate = (fn: (view: string) => void): (() => void) => {
  const h = (e: Event) => fn((e as CustomEvent<string>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
};

const NEXT = 'kmp:next-view';
/** Halaman yang dibuka sesudah masuk (mis. dari halaman publik talenta ke Mitra HR). */
export const setNextView = (view: string) => { try { sessionStorage.setItem(NEXT, view); } catch { /* mode privat */ } };
export const takeNextView = (): string | null => {
  try { const v = sessionStorage.getItem(NEXT); sessionStorage.removeItem(NEXT); return v; } catch { return null; }
};
