import React, { useRef, useState } from 'react';
import { Check, ImagePlus, Images, Loader2, X } from 'lucide-react';
import { useT } from '../i18n';
import { assetUrl, type StudioAsset } from '../services/studio';

/**
 * Kotak pilihan gambar halaman penuh (sampul depan / sampul belakang): tampilkan gambar terpilih, lalu pilih langsung
 * dari galeri gambar proyek di tempat, atau unggah gambar baru yang otomatis terpilih. Tidak perlu pindah tab.
 */
export const StudioImageSlot: React.FC<{
  title: string;
  hint: string;
  images: StudioAsset[];
  selectedId: string;
  disabled?: boolean;
  /** Unggah berkas, kembalikan id gambar baru (null bila gagal; pesan ditampilkan pemanggil). */
  onUpload: (file: File) => Promise<string | null>;
  onPick: (assetId: string) => void;
  onClear: () => void;
}> = ({ title, hint, images, selectedId, disabled, onUpload, onPick, onClear }) => {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const chosen = selectedId ? images.find((a) => a.id === selectedId) : undefined;

  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      const id = await onUpload(f);
      if (id) { onPick(id); setOpen(false); }
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  return (
    <div className="rounded-lg border border-gray-200 p-3 dark:border-slate-700">
      <div className="flex flex-wrap items-center gap-4">
        {chosen
          ? <img src={assetUrl(chosen.id)} alt={chosen.caption ?? ''} className="h-28 w-20 rounded bg-gray-50 object-cover shadow-sm" />
          : <div className="flex h-28 w-20 items-center justify-center rounded bg-gray-100 px-1 text-center text-[10px] text-gray-400 dark:bg-slate-800">{t('studio.coverNone')}</div>}
        <div className="min-w-0 flex-1 text-sm">
          <div className="font-semibold dark:text-white">{title}</div>
          <p className="text-xs text-gray-500">{hint}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={disabled || !images.length}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1.5 text-xs font-semibold hover:bg-gray-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              onClick={() => setOpen((v) => !v)}>
              <Images size={14} /> {t('studio.slotFromGallery', { n: images.length })}
            </button>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
            <button type="button" disabled={disabled || busy}
              className="inline-flex items-center gap-1 rounded-lg bg-digitalcoop-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-digitalcoop-700 disabled:opacity-50"
              onClick={() => fileRef.current?.click()}>
              {busy ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} {t('studio.slotUpload')}
            </button>
            {chosen && (
              <button type="button" disabled={disabled} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:hover:bg-red-950/30" onClick={onClear}>
                <X size={14} /> {t('studio.slotRemove')}
              </button>
            )}
          </div>
        </div>
      </div>
      {open && images.length > 0 && (
        <div className="mt-3 border-t border-gray-100 pt-3 dark:border-slate-800">
          <div className="mb-2 text-[11px] text-gray-500">{t('studio.slotPickHint')}</div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6">
            {images.map((a) => {
              const on = a.id === selectedId;
              return (
                <button key={a.id} type="button" disabled={disabled}
                  onClick={() => { onPick(a.id); setOpen(false); }}
                  className={`relative rounded-lg border p-1 text-left transition hover:border-digitalcoop-500 ${on ? 'border-amber-400 ring-2 ring-amber-300' : 'border-gray-200 dark:border-slate-700'}`}>
                  <img src={assetUrl(a.id)} alt={a.caption ?? ''} className="aspect-[1748/2480] w-full rounded bg-gray-50 object-cover" loading="lazy" />
                  <div className="mt-0.5 truncate text-[10px] text-gray-600 dark:text-slate-300">{a.caption || '—'}</div>
                  {on && <span className="absolute right-1 top-1 rounded-full bg-amber-400 p-0.5 text-white"><Check size={10} /></span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
