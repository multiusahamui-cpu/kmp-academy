import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useT } from '../i18n';

export interface LightboxImage {
  src: string;
  caption?: string | null;
  info?: string;
}

/**
 * Pop-up gambar diperbesar. Tutup dengan Esc, tombol X atau klik di luar gambar;
 * pindah gambar dengan panah kiri/kanan (tombol atau keyboard).
 */
export const ImageLightbox: React.FC<{
  images: LightboxImage[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}> = ({ images, index, onIndex, onClose }) => {
  const t = useT();
  const n = images.length;
  const cur = images[index];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' && n > 1) onIndex((index + 1) % n);
      else if (e.key === 'ArrowLeft' && n > 1) onIndex((index - 1 + n) % n);
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [index, n, onClose, onIndex]);

  if (!cur) return null;
  const nav = 'absolute top-1/2 -translate-y-1/2 rounded-full bg-black/50 p-2 text-white hover:bg-black/70';

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={t('studio.zoomTitle')}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-black/85 p-4"
      onClick={onClose}>
      <button type="button" aria-label={t('studio.zoomClose')} title={t('studio.zoomClose')}
        className="absolute right-3 top-3 rounded-full bg-black/50 p-2 text-white hover:bg-black/70"
        onClick={(e) => { e.stopPropagation(); onClose(); }}>
        <X size={22} />
      </button>
      {n > 1 && (
        <>
          <button type="button" aria-label={t('studio.zoomPrev')} className={`${nav} left-3`}
            onClick={(e) => { e.stopPropagation(); onIndex((index - 1 + n) % n); }}>
            <ChevronLeft size={26} />
          </button>
          <button type="button" aria-label={t('studio.zoomNext')} className={`${nav} right-3`}
            onClick={(e) => { e.stopPropagation(); onIndex((index + 1) % n); }}>
            <ChevronRight size={26} />
          </button>
        </>
      )}
      <img src={cur.src} alt={cur.caption ?? ''} onClick={(e) => e.stopPropagation()}
        className="max-h-[82vh] max-w-[92vw] rounded bg-white object-contain shadow-2xl" />
      <div className="mt-3 max-w-[92vw] text-center text-sm text-white" onClick={(e) => e.stopPropagation()}>
        <div className="font-semibold">{cur.caption || '—'}</div>
        <div className="text-xs text-gray-300">
          {cur.info}{cur.info && n > 1 ? ' · ' : ''}{n > 1 ? `${index + 1} / ${n}` : ''}
        </div>
      </div>
    </div>,
    document.body,
  );
};
