/**
 * Menuju sebuah kolom isian dan teks di dalamnya: kolom panjang (mis. "Isi bab") digulir di dalamnya sampai baris
 * yang dimaksud terlihat, halaman digulir agar baris itu di tengah layar, lalu teksnya diseleksi dan kolomnya disorot.
 */

type TextField = HTMLTextAreaElement | HTMLInputElement;

const MIRROR_PROPS = [
  'boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderRightWidth',
  'borderBottomWidth', 'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight',
  'textTransform', 'wordSpacing', 'textIndent', 'tabSize',
] as const;

/** Jarak (px) dari tepi atas isi textarea ke baris tempat posisi `at` berada, dengan salinan tak terlihat yang bergaya sama. */
export const caretTop = (el: HTMLTextAreaElement, at: number): number => {
  const cs = window.getComputedStyle(el);
  const div = document.createElement('div');
  for (const k of MIRROR_PROPS) div.style[k] = cs[k];
  Object.assign(div.style, { position: 'absolute', visibility: 'hidden', top: '0', left: '-9999px', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', height: 'auto' });
  div.textContent = el.value.slice(0, at);
  const mark = document.createElement('span');
  mark.textContent = el.value.slice(at, at + 1) || '.';
  div.appendChild(mark);
  document.body.appendChild(div);
  const top = mark.offsetTop;
  div.remove();
  return top;
};

/** Sorot kolom sebentar agar mata langsung menemukannya. */
const flash = (el: HTMLElement) => {
  const cls = ['ring-4', 'ring-amber-400', 'ring-offset-2', 'transition-shadow'];
  el.classList.add(...cls);
  window.setTimeout(() => el.classList.remove(...cls), 2600);
};

/** Wadah gulir terdekat (panel isi aplikasi), atau halaman itu sendiri. */
const scrollerOf = (el: HTMLElement): HTMLElement => {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = window.getComputedStyle(p).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
};

/** Gulir wadahnya agar titik `offsetY` px di bawah tepi atas `anchor` berada di tengah layar. */
const centerAt = (anchor: HTMLElement, offsetY: number) => {
  const sc = scrollerOf(anchor);
  const isPage = sc === document.scrollingElement || sc === document.documentElement;
  const view = isPage ? { top: 0, height: window.innerHeight } : { top: sc.getBoundingClientRect().top, height: sc.clientHeight };
  const y = anchor.getBoundingClientRect().top + offsetY;
  sc.scrollBy({ top: y - (view.top + view.height / 2), behavior: 'smooth' });
};

/** Menuju kolom; bila `start` diberikan, teks [start, end) diseleksi dan barisnya dibawa ke tengah layar. */
export const revealField = (el: TextField, start?: number, end?: number) => {
  el.focus({ preventScroll: true });
  if (start === undefined || start < 0) {
    centerAt(el, Math.min(el.offsetHeight / 2, 120));
    flash(el);
    return;
  }
  el.setSelectionRange(start, end ?? start);
  let offsetY = el.offsetHeight / 2;
  if (el instanceof HTMLTextAreaElement) {
    const line = caretTop(el, start);
    // Baris yang dituju sekitar sepertiga dari atas kotak, lalu kotak itu sendiri dibawa ke tengah layar pada baris tersebut.
    el.scrollTop = Math.max(0, line - el.clientHeight / 3);
    offsetY = Math.min(el.offsetHeight, Math.max(0, line - el.scrollTop + 12));
  }
  centerAt(el, offsetY);
  flash(el);
};

/** Tunggu sampai elemen muncul (setelah pindah tab/bab), paling lama `ms`. */
export const waitFor = <T>(find: () => T | null | undefined, ms = 2000): Promise<T | null> =>
  new Promise((resolve) => {
    const t0 = Date.now();
    const tick = () => {
      const v = find();
      if (v) return resolve(v);
      if (Date.now() - t0 > ms) return resolve(null);
      window.requestAnimationFrame(tick);
    };
    tick();
  });
