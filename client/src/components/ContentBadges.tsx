import React from 'react';
import { Award, BookOpen, Gift, Globe2, PlayCircle, Users } from 'lucide-react';
import { langNative } from '@shared/content-lang';
import { useT } from '../i18n';

// Lencana seragam untuk jenis konten dan poin reward, dipakai di Etalase (Student) dan Kursus Saya (Creator).

const TYPE_STYLE: Record<string, { cls: string; icon: React.ReactNode }> = {
  EBOOK: { cls: 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-300', icon: <BookOpen size={12} /> },
  MANDIRI: { cls: 'bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300', icon: <PlayCircle size={12} /> },
  WORKSHOP: { cls: 'bg-violet-100 text-violet-800 dark:bg-violet-900/30 dark:text-violet-300', icon: <Users size={12} /> },
  CERTIFICATION: { cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300', icon: <Award size={12} /> },
};

/** Lencana jenis konten: E-Book, Kursus Mandiri, Workshop (dibimbing Mentor), Sertifikasi. */
export const ContentTypeBadge: React.FC<{ type: string; className?: string }> = ({ type, className = '' }) => {
  const t = useT();
  const s = TYPE_STYLE[type] ?? TYPE_STYLE.MANDIRI;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${s.cls} ${className}`}>
      {s.icon} {t(`badge.type_${type}`)}
    </span>
  );
};

/** Bahasa isi konten (mis. "ไทย"); dipakai bila katalog memuat lebih dari satu bahasa. */
export const LangBadge: React.FC<{ code?: string; className?: string }> = ({ code = 'id', className = '' }) => (
  <span title={langNative(code)} className={`inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-bold text-sky-800 dark:bg-sky-900/40 dark:text-sky-200 ${className}`}>
    <Globe2 size={11} /> {langNative(code)}
  </span>
);

/** Poin reward pembelian: persen poin reward dan poin yang didapat dari harga yang dibayar (Rp1.000 = 1 poin). */
export const rewardPointsFor = (price: number, percent: number): number =>
  price > 0 && percent > 0 ? Math.floor((price * percent) / 100 / 1000) : 0;

/** Lencana poin reward; tidak tampil bila konten tidak memberi poin. `unset` = Creator belum menetapkan (khusus Creator). */
export const RewardBadge: React.FC<{ percent: number | null | undefined; price: number; unset?: boolean; className?: string }> = ({ percent, price, unset, className = '' }) => {
  const t = useT();
  if (unset) {
    return <span className={`inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-gray-600 dark:bg-slate-800 dark:text-slate-300 ${className}`}><Gift size={12} /> {t('badge.rewardUnset')}</span>;
  }
  const pct = percent ?? 0;
  if (pct <= 0) return null;
  const pts = rewardPointsFor(price, pct);
  return (
    <span className={`inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-900/30 dark:text-amber-300 ${className}`}>
      <Gift size={12} /> {pts > 0 ? t('badge.reward', { pct, pts: pts.toLocaleString('id-ID') }) : t('badge.rewardPct', { pct })}
    </span>
  );
};
