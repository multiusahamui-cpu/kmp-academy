/** Pindah ke halaman lain dari komponen yang tidak memegang navigasi App (mis. modal atau tab bersarang). */
const EVENT = 'kmp:navigate';

export const navigateTo = (view: string) => window.dispatchEvent(new CustomEvent<string>(EVENT, { detail: view }));

export const onNavigate = (fn: (view: string) => void): (() => void) => {
  const h = (e: Event) => fn((e as CustomEvent<string>).detail);
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
};
