import React, { createContext, useContext, useRef, useState } from 'react';
import { Code2, ImagePlus, Loader2, Save, UserRound } from 'lucide-react';
import { useT } from '../i18n';
import { apiMessage } from '../services/payments';
import { toast } from '../services/toast';
import { assetUrl, studioApi, type StudioAsset } from '../services/studio';
import { imageCode, insertImageLine } from '@shared/studio';
import { CODE_LANGS, codeSkeleton } from '@shared/studio-code';

const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white';

/** Gambar proyek yang bisa disisipkan ke kolom teks, dan jalan pintas ke tab Gambar & video bila belum ada gambar. */
export const StudioImagesContext = createContext<{ images: StudioAsset[]; onNoImages: () => void; disabled?: boolean } | null>(null);

/**
 * Tombol "Kode" dengan pilihan bahasa: kerangka blok kode disisipkan setelah baris kursor, kursor diletakkan di dalam blok.
 * Dipakai di kolom naskah Content Studio dan di modul Teks pada Buat Materi.
 */
export const CodeInsertButton: React.FC<{
  value: string; onChange: (v: string) => void; area: React.RefObject<HTMLTextAreaElement | null>; caret?: React.RefObject<number | null>;
  disabled?: boolean; open?: boolean; onOpenChange?: (v: boolean) => void;
}> = ({ value, onChange, area, caret, disabled, open: openProp, onOpenChange }) => {
  const t = useT();
  const [openState, setOpenState] = useState(false);
  const open = openProp ?? openState;
  const setOpen = (v: boolean) => { setOpenState(v); onOpenChange?.(v); };
  const insert = (lang: string) => {
    const el = area.current;
    const pos = caret?.current ?? el?.selectionStart ?? value.length;
    const sk = codeSkeleton(lang);
    const r = insertImageLine(value, pos, sk.text);
    const at = r.caret - sk.text.length + sk.caretOffset;
    onChange(r.value);
    setOpen(false);
    window.setTimeout(() => { if (!el) return; el.focus(); el.setSelectionRange(at, at); }, 0);
  };
  return (
    <span className="relative inline-block">
      <button type="button" disabled={disabled} title={t('studio.codeHint')}
        className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-2 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        onClick={() => setOpen(!open)}>
        <Code2 size={12} /> {t('studio.codeInsert')}
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-64 rounded-xl border border-gray-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
          <div className="mb-1 px-1 text-[11px] text-gray-500">{t('studio.codePick')}</div>
          <div className="grid grid-cols-2 gap-1">
            {CODE_LANGS.map((l) => (
              <button key={l.id} type="button" onClick={() => insert(l.id)} className="rounded-md border border-gray-200 px-2 py-1 text-left text-xs hover:border-digitalcoop-500 dark:border-slate-700 dark:text-slate-200">{l.label}</button>
            ))}
          </div>
          <button type="button" className="mt-2 w-full rounded-md px-2 py-1 text-[11px] text-gray-500 hover:bg-gray-50 dark:hover:bg-slate-800" onClick={() => setOpen(false)}>{t('studio.close')}</button>
        </div>
      )}
    </span>
  );
};

/**
 * Kolom teks naskah dengan tombol "Sisipkan gambar": gambar dipilih dari gambar proyek, lalu kodenya
 * ditaruh pada baris sendiri setelah baris tempat kursor berada (paragraf tidak terbelah).
 */
export const RichArea: React.FC<{ value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }> = ({ value, onChange, rows = 4, placeholder }) => {
  const t = useT();
  const ctx = useContext(StudioImagesContext);
  const ref = useRef<HTMLTextAreaElement>(null);
  const caretRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);

  const pick = (a: StudioAsset) => {
    const el = ref.current;
    const pos = caretRef.current ?? el?.selectionStart ?? value.length;
    const r = insertImageLine(value, pos, imageCode(a.id, a.caption));
    onChange(r.value);
    setOpen(false);
    window.setTimeout(() => { if (!el) return; el.focus(); el.setSelectionRange(r.caret, r.caret); }, 0);
    toast.success(t('studio.imgInserted'));
  };

  return (
    <div className="relative">
      <textarea dir="auto" ref={ref} className={`${input} font-[inherit] leading-relaxed`} rows={rows} value={value} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)} onSelect={(e) => { caretRef.current = e.currentTarget.selectionStart; }} />
      <div className="mt-1 flex justify-end gap-1">
        <CodeInsertButton value={value} onChange={onChange} area={ref} caret={caretRef} disabled={ctx?.disabled}
          open={codeOpen} onOpenChange={(v) => { setCodeOpen(v); if (v) setOpen(false); }} />
      {ctx && (
          <button type="button" disabled={ctx.disabled}
            className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-2 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            onClick={() => { setCodeOpen(false); if (!ctx.images.length) { toast.error(t('studio.imgNone')); ctx.onNoImages(); return; } setOpen((v) => !v); }}>
            <ImagePlus size={12} /> {t('studio.imgInsert')}
          </button>
      )}
      </div>
      {open && ctx && (
        <div className="absolute right-0 z-20 mt-1 max-h-80 w-80 overflow-y-auto rounded-xl border border-gray-200 bg-white p-2 shadow-xl dark:border-slate-700 dark:bg-slate-900">
          <div className="mb-1 px-1 text-[11px] text-gray-500">{t('studio.imgInsertHint')}</div>
          <div className="grid grid-cols-2 gap-2">
            {ctx.images.map((a) => (
              <button key={a.id} type="button" onClick={() => pick(a)} className="rounded-lg border border-gray-200 p-1 text-left hover:border-digitalcoop-500 dark:border-slate-700">
                <img src={assetUrl(a.id)} alt={a.caption ?? ''} className="h-20 w-full rounded bg-gray-50 object-contain" loading="lazy" />
                <div className="mt-0.5 truncate text-[10px] text-gray-600 dark:text-slate-300">{a.caption || '—'}</div>
              </button>
            ))}
          </div>
          <button type="button" className="mt-2 w-full rounded-md px-2 py-1 text-[11px] text-gray-500 hover:bg-gray-50 dark:hover:bg-slate-800" onClick={() => setOpen(false)}>{t('studio.close')}</button>
        </div>
      )}
    </div>
  );
};

/** Ketik baris "/penulis" lalu Enter untuk mengisi dari profil penulis. */
const SNIPPET = '/penulis';

/**
 * Kolom "Tentang Penulis" dengan snippet: isi dari profil penulis yang tersimpan di akun (tombol atau ketik /penulis + Enter),
 * dan simpan teks yang sedang ditulis sebagai profil untuk buku berikutnya.
 */
export const AuthorField: React.FC<{ value: string; onChange: (v: string) => void; disabled?: boolean }> = ({ value, onChange, disabled }) => {
  const t = useT();
  const [busy, setBusy] = useState<'' | 'load' | 'save'>('');

  const fetchBio = async (): Promise<string | null> => {
    setBusy('load');
    try {
      const r = await studioApi.authorProfile();
      const bio = String(r.data.data.authorBio ?? '').trim();
      if (!bio) { toast.error(t('studio.authorEmpty')); return null; }
      return bio;
    } catch (err) { toast.error(apiMessage(err, t('studio.authorLoadFail'))); return null; } finally { setBusy(''); }
  };

  const fill = async () => {
    const bio = await fetchBio();
    if (!bio) return;
    if (value.trim() && value.trim() !== bio && !window.confirm(t('studio.authorReplace'))) return;
    onChange(bio);
    toast.success(t('studio.authorFilled'));
  };

  const saveBio = async () => {
    const text = value.trim();
    if (text.length < 20) { toast.error(t('studio.authorShort')); return; }
    setBusy('save');
    try {
      await studioApi.saveAuthorProfile(text);
      toast.success(t('studio.authorSaved'));
    } catch (err) { toast.error(apiMessage(err, t('studio.authorSaveFail'))); } finally { setBusy(''); }
  };

  const onKeyDown = async (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    const el = e.currentTarget;
    const pos = el.selectionStart;
    const lineStart = value.lastIndexOf('\n', pos - 1) + 1;
    if (value.slice(lineStart, pos).trim().toLowerCase() !== SNIPPET) return;
    e.preventDefault();
    const bio = await fetchBio();
    if (!bio) return;
    onChange(`${value.slice(0, lineStart)}${bio}${value.slice(pos)}`);
    toast.success(t('studio.authorFilled'));
  };

  const btn = 'inline-flex items-center gap-1 rounded-md border border-gray-300 px-2 py-1 text-[11px] font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800';
  return (
    <div>
      <textarea className={`${input} font-[inherit] leading-relaxed`} rows={5} value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown}
        placeholder={t('studio.authorPh')} disabled={disabled} />
      <div className="mt-1 flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-gray-500">{t('studio.authorHint')}</span>
        <div className="flex gap-1">
          <button type="button" className={btn} disabled={disabled || !!busy} onClick={fill}>{busy === 'load' ? <Loader2 size={12} className="animate-spin" /> : <UserRound size={12} />} {t('studio.authorFill')}</button>
          <button type="button" className={btn} disabled={disabled || !!busy} onClick={saveBio}>{busy === 'save' ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />} {t('studio.authorSave')}</button>
        </div>
      </div>
    </div>
  );
};
