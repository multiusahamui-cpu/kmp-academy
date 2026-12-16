import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, Archive, ArrowLeft, BookOpen, Calculator, CheckCircle2, Download, FileText, Film, GraduationCap, HardDrive, History, ImagePlus, Images, Loader2, Plus, RefreshCw, Save, Send, Sparkles, Star, Trash2, Undo2, Upload, Wand2, XCircle, ZoomIn,
} from 'lucide-react';
import { useI18n, useT } from '../../i18n';
import StudioGuide from '../../components/StudioGuide';
import StudioAsk from '../../components/StudioAsk';
import { LangBadge, TranslatePanel, TranslationBanner } from '../../components/StudioTranslate';
import { QualityPicker, TokenBalance, useQuality } from '../../components/StudioTokens';
import { AuthorField, RichArea, StudioImagesContext } from '../../components/StudioInsert';
import { revealField, waitFor } from '../../services/reveal-field';
import { StudioImageSlot } from '../../components/StudioImageSlot';
import { ImageLightbox } from '../../components/ImageLightbox';
import { estimateTidyTokens, formatTokens } from '@shared/studio-tokens';
import { stageEditable, type StudioStage } from '@shared/studio-edition';
import { applySuggestion, suggestionApplied } from '@shared/studio-sources';
import { findParagraph, insertAfterParagraph, paragraphsOf, type EditSuggestion, type ImageSuggestion } from '@shared/studio-placement';
import { apiMessage } from '../../services/payments';
import { toast } from '../../services/toast';
import {
  assetUrl, epubUrl, pdfUrl, studioApi, type AiTask, type ImageShape, type StudioMediaJob, type StudioProject, type StudioProjectRow, type StudioSnapshot, type StudioUsage,
} from '../../services/studio';
import {
  checkEbook, checkMandiri, emptyChapter, emptyQuestion, emptySession, imageCode as imageCodeOf, NEED_SOURCE, tidyInput, totalJp,
  type CheckItem, type CheckWhere, type EbookData, type MandiriData, type StudioKind, type StudioQuestion,
} from '@shared/studio';
import { uiLocale } from '@shared/ui-lang';

const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white';
const card = 'rounded-xl border border-gray-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900';
const btn = 'inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50';
const btnPrimary = `${btn} bg-digitalcoop-600 text-white hover:bg-digitalcoop-700`;
const btnGhost = `${btn} border border-gray-300 text-gray-700 hover:bg-gray-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800`;
const label = 'mb-1 block text-xs font-semibold text-gray-600 dark:text-slate-300';

const lines = (v: string[]) => v.join('\n');
const toLines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean);
const mb = (b: number) => (b / 1048576).toFixed(1);

// ---------------------------------------------------------------------------------- bagian kecil

/** spot = kunci isian (mis. "content") agar tombol "Buka" di Daftar periksa bisa langsung menuju kolomnya. */
const Field: React.FC<{ title: string; hint?: string; spot?: string; children: React.ReactNode }> = ({ title, hint, spot, children }) => (
  <div data-spot={spot}>
    <label className={label}>{title}</label>
    {children}
    {hint && <p className="mt-1 text-[11px] text-gray-500 dark:text-slate-400">{hint}</p>}
  </div>
);

const Area: React.FC<{ value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }> = ({ value, onChange, rows = 4, placeholder }) => (
  <textarea dir="auto" className={`${input} font-[inherit] leading-relaxed`} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
);

/** Daftar butir: satu butir per baris. Teks mentah disimpan lokal agar baris kosong saat mengetik tidak hilang. */
const LinesArea: React.FC<{ value: string[]; onChange: (v: string[]) => void; rows?: number; placeholder?: string }> = ({ value, onChange, rows = 4, placeholder }) => {
  const [raw, setRaw] = useState(lines(value));
  const last = useRef(value);
  useEffect(() => { if (value !== last.current) { last.current = value; setRaw(lines(value)); } }, [value]);
  return <Area rows={rows} value={raw} placeholder={placeholder} onChange={(v) => { setRaw(v); const arr = toLines(v); last.current = arr; onChange(arr); }} />;
};

const QuestionEditor: React.FC<{ q: StudioQuestion; n: number; onChange: (q: StudioQuestion) => void; onRemove: () => void }> = ({ q, n, onChange, onRemove }) => {
  const t = useT();
  return (
    <div className="rounded-lg border border-gray-200 p-3 dark:border-slate-700">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-xs font-bold text-gray-500">{t('studio.question')} {n}</span>
        <div className="flex items-center gap-2">
          <select className="rounded border border-gray-300 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900" value={q.level} onChange={(e) => onChange({ ...q, level: e.target.value as StudioQuestion['level'] })}>
            <option value="MUDAH">{t('studio.lvEasy')}</option><option value="SEDANG">{t('studio.lvMid')}</option><option value="SULIT">{t('studio.lvHard')}</option>
          </select>
          <button type="button" onClick={onRemove} className="text-red-600 hover:text-red-700" aria-label={t('studio.remove')}><Trash2 size={14} /></button>
        </div>
      </div>
      <Area rows={2} value={q.question} onChange={(v) => onChange({ ...q, question: v })} placeholder={t('studio.questionPh')} />
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {q.options.map((o, i) => (
          <label key={i} className="flex items-center gap-2">
            <input type="radio" checked={q.correctIndex === i} onChange={() => onChange({ ...q, correctIndex: i })} />
            <span className="w-4 text-xs font-bold">{'ABCD'[i]}</span>
            <input dir="auto" className={input} value={o} onChange={(e) => { const options = [...q.options]; options[i] = e.target.value; onChange({ ...q, options }); }} />
          </label>
        ))}
      </div>
      <div className="mt-2"><Area rows={2} value={q.explanation} onChange={(v) => onChange({ ...q, explanation: v })} placeholder={t('studio.explanationPh')} /></div>
    </div>
  );
};

const QuestionList: React.FC<{ items: StudioQuestion[]; onChange: (v: StudioQuestion[]) => void }> = ({ items, onChange }) => {
  const t = useT();
  return (
    <div className="space-y-3">
      {items.map((q, i) => (
        <QuestionEditor key={i} q={q} n={i + 1} onChange={(nq) => onChange(items.map((x, j) => (j === i ? nq : x)))} onRemove={() => onChange(items.filter((_, j) => j !== i))} />
      ))}
      <button type="button" className={btnGhost} onClick={() => onChange([...items, emptyQuestion()])}><Plus size={14} /> {t('studio.addQuestion')}</button>
    </div>
  );
};

const UsageBar: React.FC<{ usage: StudioUsage; onAdd?: () => void }> = ({ usage, onAdd }) => {
  const t = useT();
  const pct = Math.min(100, Math.round((usage.usedBytes / Math.max(1, usage.quotaBytes)) * 100));
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <div className={card}>
        <div className="flex items-center gap-2 text-xs font-semibold text-gray-500"><HardDrive size={14} /> {t('studio.storage')}</div>
        <div className="mt-1 text-lg font-bold dark:text-white">{mb(usage.usedBytes)} / {mb(usage.quotaBytes)} MB</div>
        <div className="mt-2 h-2 rounded bg-gray-100 dark:bg-slate-800"><div className={`h-2 rounded ${pct > 90 ? 'bg-red-500' : 'bg-digitalcoop-600'}`} style={{ width: `${pct}%` }} /></div>
      </div>
      <div className="sm:col-span-2"><TokenBalance usage={usage} onAdd={onAdd} /></div>
    </div>
  );
};

const STAGE_CLS: Record<StudioStage, string> = {
  DRAFT: 'bg-gray-100 text-gray-700 dark:bg-slate-800 dark:text-slate-300',
  REVIEW: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
  LIVE: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300',
  NEXT: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300',
  REVISION: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300',
};
/** Lencana tahap proyek: edisi yang tayang (LIVE) atau yang sedang disusun/direview (NEXT/REVISION). */
const StageBadge: React.FC<{ stage: StudioStage; live: number; next: number }> = ({ stage, live, next }) => {
  const t = useT();
  return <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${STAGE_CLS[stage]}`}>{t(`studio.stage${stage}`, { n: stage === 'LIVE' ? live : next })}</span>;
};

// ---------------------------------------------------------------------------------- halaman utama

const Studio: React.FC<{ onOpenLapak?: () => void; onOpenCourses?: () => void }> = ({ onOpenLapak, onOpenCourses }) => {
  const t = useT();
  const { lang } = useI18n();
  const [rows, setRows] = useState<StudioProjectRow[] | null>(null);
  const [usage, setUsage] = useState<StudioUsage | null>(null);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [kind, setKind] = useState<StudioKind>('EBOOK');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);

  const [guide, setGuide] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const load = useCallback(async () => {
    try {
      const res = await studioApi.list();
      setRows(res.data.data.projects);
      setUsage(res.data.data.usage);
      setError('');
    } catch (err) { setError(apiMessage(err, t('studio.loadFail'))); }
  }, [t]);
  useEffect(() => { if (!openId) void load(); }, [load, openId]);

  if (openId) return <Editor key={openId} id={openId} onBack={() => setOpenId(null)} onOpenCourses={onOpenCourses} onOpenLapak={onOpenLapak} onOpenProject={setOpenId} />;
  if (error) return <div className="rounded-xl bg-red-50 p-4 text-sm text-red-700 dark:bg-red-900/20 dark:text-red-300">{error}</div>;
  if (!rows || !usage) return <div className="flex justify-center p-10"><Loader2 className="animate-spin text-digitalcoop-600" /></div>;

  const create = async () => {
    setBusy(true);
    try {
      const res = await studioApi.create(kind, title);
      setTitle('');
      setOpenId(res.data.data.id);
    } catch (err) { toast.error(apiMessage(err, t('studio.createFail'))); } finally { setBusy(false); }
  };
  const remove = async (r: StudioProjectRow) => {
    if (!window.confirm(t('studio.confirmDelete').replace('{title}', r.title))) return;
    try { await studioApi.remove(r.id); toast.success(t('studio.deleted')); void load(); } catch (err) { toast.error(apiMessage(err, t('studio.deleteFail'))); }
  };
  const date = (v: string) => new Date(v).toLocaleString(uiLocale(lang), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold dark:text-white">{t('nav.studio')}</h1>
          <p className="text-sm text-gray-500 dark:text-slate-400">{t('studio.intro')}</p>
        </div>
        <button type="button" className={btnPrimary} onClick={() => setGuide(true)}><Calculator size={16} /> {t('studio.gButton')}</button>
      </div>
      {guide && <StudioGuide usage={usage} onClose={() => setGuide(false)} onOpenLapak={onOpenLapak ? () => { setGuide(false); onOpenLapak(); } : undefined} />}

      {!usage.lapak.usable && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
          <span className="flex items-center gap-2"><AlertTriangle size={16} /> {usage.lapak.status === 'NONE' ? t('studio.needLapak') : t('studio.lapakExpired')}</span>
          {onOpenLapak && <button type="button" className={btnPrimary} onClick={onOpenLapak}>{t('studio.openLapak')}</button>}
        </div>
      )}
      {usage.lapak.status === 'GRACE' && <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">{t('studio.inGrace')}</div>}

      <UsageBar usage={usage} onAdd={onOpenLapak} />

      <div className={card}>
        <h2 className="mb-3 font-bold dark:text-white">{t('studio.newProject')}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {(['EBOOK', 'MANDIRI'] as StudioKind[]).map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)}
              className={`rounded-xl border-2 p-4 text-start transition ${kind === k ? 'border-digitalcoop-600 bg-digitalcoop-50 dark:bg-digitalcoop-900/20' : 'border-gray-200 hover:border-gray-300 dark:border-slate-700'}`}>
              <div className="flex items-center gap-2 font-bold dark:text-white">{k === 'EBOOK' ? <BookOpen size={18} /> : <GraduationCap size={18} />} {k === 'EBOOK' ? 'E-Book' : t('studio.mandiri')}</div>
              <p className="mt-1 text-xs text-gray-600 dark:text-slate-400">{k === 'EBOOK' ? t('studio.ebookDesc') : t('studio.mandiriDesc')}</p>
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input dir="auto" className={input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('studio.titlePh')} maxLength={150} />
          <button type="button" className={btnPrimary} disabled={busy || title.trim().length < 5 || !usage.lapak.usable} onClick={create}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} {t('studio.create')}
          </button>
        </div>
      </div>

      <div className={card}>
        <h2 className="mb-3 font-bold dark:text-white">{t('studio.myProjects')}</h2>
        {rows.length === 0 ? <p className="text-sm text-gray-500">{t('studio.empty')}</p> : (
          <div className="divide-y divide-gray-100 dark:divide-slate-800">
            {rows.filter((r) => !r.archivedAt || showArchived).sort((a, b) => Number(!!a.archivedAt) - Number(!!b.archivedAt)).map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <button type="button" className="text-start" onClick={() => setOpenId(r.id)}>
                  <div className="flex items-center gap-2 font-semibold text-gray-900 hover:text-digitalcoop-700 dark:text-white">
                    {r.kind === 'EBOOK' ? <BookOpen size={15} /> : <GraduationCap size={15} />} {r.title}
                    {r.courseId && <StageBadge stage={r.stage} live={r.courseEdition ?? 1} next={r.edition} />}
                    <LangBadge lang={r.language} />
                    {r.translation?.status === 'RUNNING' && <Loader2 size={13} className="animate-spin text-sky-600" />}
                    {r.archivedAt && <span className="rounded bg-gray-200 px-2 py-0.5 text-[10px] font-bold text-gray-600 dark:bg-slate-700 dark:text-slate-300">{t('studio.archived')}</span>}
                  </div>
                  <div className="text-xs text-gray-500">
                    {r.kind === 'EBOOK' ? 'E-Book' : t('studio.mandiri')} · {t('studio.updated')} {date(r.updatedAt)}
                  </div>
                </button>
                <div className="flex gap-2">
                  <button type="button" className={btnGhost} onClick={() => setOpenId(r.id)}>{t('studio.open')}</button>
                  <button type="button" className={`${btn} text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20`} onClick={() => remove(r)} aria-label={t('studio.remove')}><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
        {rows.some((r) => r.archivedAt) && (
          <div className="mt-3 border-t border-gray-100 pt-3 dark:border-slate-800">
            <button type="button" className="text-sm font-semibold text-digitalcoop-700 hover:underline dark:text-digitalcoop-300" onClick={() => setShowArchived((v) => !v)}>
              <Archive size={14} className="me-1 inline" />{showArchived ? t('studio.hideArchived') : t('studio.showArchived', { n: rows.filter((r) => r.archivedAt).length })}
            </button>
            {showArchived && <p className="mt-1 text-xs text-gray-500">{t('studio.archivedHint')}</p>}
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------------- editor

type Tab = 'ai' | 'front' | 'items' | 'back' | 'exam' | 'images' | 'ask' | 'check';

const Editor: React.FC<{ id: string; onBack: () => void; onOpenCourses?: () => void; onOpenLapak?: () => void; onOpenProject: (id: string) => void }> = ({ id, onBack, onOpenCourses, onOpenLapak, onOpenProject }) => {
  const t = useT();
  const [quality, setQuality] = useQuality();
  const [p, setP] = useState<StudioProject | null>(null);
  const [title, setTitle] = useState('');
  const [data, setData] = useState<EbookData | MandiriData | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<Tab>('ai');
  const [idx, setIdx] = useState(0);
  const [topic, setTopic] = useState('');
  const [aiBusy, setAiBusy] = useState('');
  const [error, setError] = useState('');
  const [sendProblems, setSendProblems] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [upCaption, setUpCaption] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [infoBrief, setInfoBrief] = useState('');
  const [illusPrompt, setIllusPrompt] = useState('');
  const [illusShape, setIllusShape] = useState<ImageShape>('LANDSCAPE');
  const [mediaBusy, setMediaBusy] = useState('');
  const [zoomAt, setZoomAt] = useState<number | null>(null);
  const [videoPrompt, setVideoPrompt] = useState('');
  const [videoSeconds, setVideoSeconds] = useState(6);
  const [videoAspect, setVideoAspect] = useState<'16:9' | '9:16' | '1:1'>('16:9');
  const [videoSession, setVideoSession] = useState(-1);
  const [jobs, setJobs] = useState<StudioMediaJob[]>([]);
  // Rapikan otomatis: bab/sesi yang sedang dirapikan, kemajuan "Rapikan semua", dan hasil terakhir (untuk Batalkan).
  const [tidyBusy, setTidyBusy] = useState(-1);
  const [tidyAll, setTidyAll] = useState<{ at: number; total: number } | null>(null);
  const [lastTidy, setLastTidy] = useState<{ snapshotId: string; text: string; remaining: CheckItem[] } | null>(null);
  const [snaps, setSnaps] = useState<StudioSnapshot[] | null>(null);
  const [showSnaps, setShowSnaps] = useState(false);
  const [vidCaption, setVidCaption] = useState('');
  const [vidSession, setVidSession] = useState(-1);
  const [vidProgress, setVidProgress] = useState<number | null>(null);
  const vidRef = useRef<HTMLInputElement>(null);
  // Naskah terbaru untuk pekerjaan AI yang selesai belakangan (sisip gambar tidak boleh menimpa suntingan selama AI bekerja).
  const dataRef = useRef<EbookData | MandiriData | null>(null);
  const titleRef = useRef('');
  dataRef.current = data;
  titleRef.current = title;
  // "Sisipkan ke" pada formulir infografis/ilustrasi: index -1 = galeri saja.
  const [infoPlace, setInfoPlace] = useState<{ index: number; para: number }>({ index: -1, para: 0 });
  const [illusPlace, setIllusPlace] = useState<{ index: number; para: number }>({ index: -1, para: 0 });

  const load = useCallback(async () => {
    try {
      const res = await studioApi.get(id);
      const proj = res.data.data as StudioProject;
      setP(proj); setTitle(proj.title); setData(proj.data); setDirty(false); setError('');
    } catch (err) { setError(apiMessage(err, t('studio.loadFail'))); }
  }, [id, t]);
  useEffect(() => { void load(); }, [load]);
  // Edisi terjemahan yang sedang diterjemahkan: muat ulang tiap 8 detik untuk menampilkan kemajuan dan hasilnya.
  const translating = p?.translation?.status === 'RUNNING';
  useEffect(() => {
    if (!translating) return;
    const h = setInterval(() => { void load(); }, 8000);
    return () => clearInterval(h);
  }, [translating, load]);

  // Antrean klip video: dimuat saat proyek dibuka, lalu diperiksa tiap 20 detik selama masih ada yang dibuat.
  const refreshJobs = useCallback(async (announce = false) => {
    try {
      const res = await studioApi.mediaJobs(id);
      const next = res.data.data.jobs as StudioMediaJob[];
      setJobs((prev) => {
        if (announce || prev.some((j) => j.status === 'PENDING' && next.find((n) => n.id === j.id)?.status === 'DONE')) {
          void studioApi.get(id).then((r) => setP((cur) => (cur ? { ...cur, assets: r.data.data.assets, usage: r.data.data.usage } : cur)));
        }
        return next;
      });
    } catch { /* diam: dicoba lagi pada putaran berikut */ }
  }, [id]);
  useEffect(() => { void refreshJobs(); }, [refreshJobs]);
  const pendingJobs = jobs.some((j) => j.status === 'PENDING');
  // Klip yang baru selesai ditempel otomatis ke sesi yang dipilih saat memintanya (bila sesi itu belum punya klip).
  const seenDone = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!jobs.length && seenDone.current === null) return;
    if (seenDone.current === null) { seenDone.current = new Set(jobs.filter((j) => j.status !== 'PENDING').map((j) => j.id)); return; }
    const fresh = jobs.filter((j) => j.status === 'DONE' && j.assetId && !seenDone.current!.has(j.id));
    if (!fresh.length) return;
    for (const j of fresh) seenDone.current.add(j.id);
    setData((cur) => {
      if (!cur || !('sessions' in cur)) return cur;
      let changed = false;
      const sessions = cur.sessions.map((x, i) => {
        const j = fresh.find((f) => f.sessionIndex === i);
        if (!j || x.videoAssetId) return x;
        changed = true;
        return { ...x, videoAssetId: j.assetId! };
      });
      if (changed) setDirty(true);
      return changed ? { ...cur, sessions } : cur;
    });
    toast.success(t('studio.videoReady'));
  }, [jobs, t]);
  useEffect(() => {
    if (!pendingJobs) return;
    const h = window.setInterval(() => { void refreshJobs(); }, 20_000);
    return () => window.clearInterval(h);
  }, [pendingJobs, refreshJobs]);

  // Peringatan bila meninggalkan halaman dengan perubahan belum tersimpan.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const checks = useMemo(() => (p && data ? (p.kind === 'EBOOK' ? checkEbook(title, data as EbookData) : checkMandiri(title, data as MandiriData)) : []), [p, data, title]);

  if (error) return <div className="space-y-3"><button type="button" className={btnGhost} onClick={onBack}><ArrowLeft size={14} /> {t('studio.back')}</button><div className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</div></div>;
  if (!p || !data) return <div className="flex justify-center p-10"><Loader2 className="animate-spin text-digitalcoop-600" /></div>;

  const isEbook = p.kind === 'EBOOK';
  const eb = data as EbookData;
  const md = data as MandiriData;
  const update = (patch: Partial<EbookData> | Partial<MandiriData>) => { setData({ ...data, ...patch } as EbookData | MandiriData); setDirty(true); };
  const locked = !stageEditable(p.stage) || translating;
  const canWrite = p.usage.lapak.usable;

  const liveEdition = p.course?.edition ?? 1;
  const archiveToggle = async () => {
    try {
      const res = await studioApi.archive(p.id, !p.archivedAt);
      toast.success(res.data.message);
      await load();
    } catch (err) { toast.error(apiMessage(err, t('studio.saveFail'))); }
  };
  const nextEdition = async () => {
    if (!window.confirm(t('studio.edNextConfirm', { n: liveEdition + 1, cur: liveEdition }))) return;
    try {
      const res = await studioApi.nextEdition(p.id);
      toast.success(res.data.message);
      await load();
    } catch (err) { toast.error(apiMessage(err, t('studio.saveFail'))); }
  };

  const save = async (): Promise<boolean> => {
    setSaving(true);
    try {
      await studioApi.save(p.id, title, data);
      setDirty(false);
      toast.success(t('studio.saved'));
      return true;
    } catch (err) { toast.error(apiMessage(err, t('studio.saveFail'))); return false; } finally { setSaving(false); }
  };

  const ai = async (task: AiTask, extra: { index?: number; count?: number } = {}) => {
    if (task === 'OUTLINE' && topic.trim().length < 10) { toast.error(t('studio.topicShort')); return; }
    if (task === 'OUTLINE' && (isEbook ? eb.chapters.some((c) => c.content.trim()) : md.sessions.some((s) => s.content.trim())) && !window.confirm(t('studio.confirmOutline'))) return;
    setAiBusy(`${task}:${extra.index ?? ''}`);
    try {
      const res = await studioApi.ai(p.id, { task, title, topic, data, quality, ...extra });
      const r = res.data.data;
      const i = r.index as number;
      if (task === 'OUTLINE') { setData(r.result); setTab('items'); setIdx(0); }
      else if (task === 'CHAPTER') {
        const { references, ...ch } = r.result;
        const chapters = eb.chapters.map((c, j) => (j === i ? { ...c, ...ch, title: c.title || ch.title } : c));
        const refs = [...eb.references];
        for (const x of references as string[]) if (!refs.includes(x)) refs.push(x);
        setData({ ...eb, chapters, references: refs });
      } else if (task === 'SESSION') {
        setData({ ...md, sessions: md.sessions.map((s, j) => (j === i ? { ...s, ...r.result, title: s.title || r.result.title, videoUrl: s.videoUrl, videoMinutes: s.videoMinutes } : s)) });
      } else if (task === 'QUIZ') {
        setData({ ...md, sessions: md.sessions.map((s, j) => (j === i ? { ...s, quiz: r.result.questions } : s)) });
      } else if (task === 'EXAM') setData({ ...md, exam: [...md.exam, ...r.result.questions] });
      setDirty(true);
      setP({ ...p, usage: r.usage });
      toast.success(res.data.message);
    } catch (err) { toast.error(apiMessage(err, t('studio.aiFail'))); } finally { setAiBusy(''); }
  };

  /** Ubah naskah lalu langsung simpan (dipakai untuk sampul dan video agar pilihan Creator tidak hilang). */
  const commit = async (patch: Partial<EbookData> | Partial<MandiriData>, okMsg?: string) => {
    const next = { ...data, ...patch } as EbookData | MandiriData;
    setData(next);
    try {
      await studioApi.save(p.id, title, next);
      setDirty(false);
      if (okMsg) toast.success(okMsg);
    } catch (err) { setDirty(true); toast.error(apiMessage(err, t('studio.saveFail'))); }
  };

  const tidyNeed = (i: number) => estimateTidyTokens(JSON.stringify(tidyInput(p.kind, data, i)).length, quality, p.usage.usdIdr);
  const tidyable = (i: number) => tidyInput(p.kind, data, i).content.trim().length >= 200;
  const unitName = (i: number) => `${isEbook ? 'Bab' : 'Sesi'} ${i + 1}`;

  /** Rapikan satu bab/sesi. Mengembalikan naskah baru (untuk Rapikan semua) atau null bila gagal. */
  const tidyOne = async (i: number, cur: EbookData | MandiriData, curTitle: string): Promise<{ data: EbookData | MandiriData; snapshotId: string; remaining: CheckItem[] } | null> => {
    setTidyBusy(i);
    try {
      const res = await studioApi.tidy(p.id, { index: i, title: curTitle, quality, data: cur });
      const r = res.data.data;
      setData(r.data); setTitle(r.title); setDirty(false);
      setP((c) => (c ? { ...c, usage: r.usage } : c));
      return { data: r.data, snapshotId: r.snapshot.id, remaining: r.remaining };
    } catch (err) { toast.error(apiMessage(err, t('studio.tidyFail'))); return null; } finally { setTidyBusy(-1); }
  };

  const tidy = async (i: number) => {
    const n = tidyNeed(i);
    if (!window.confirm(t('studio.tidyConfirm', { u: unitName(i), n: formatTokens(n) }))) return;
    const r = await tidyOne(i, data, title);
    if (!r) return;
    const blocksLeft = r.remaining.filter((c) => c.level === 'BLOCK').length;
    setLastTidy({ snapshotId: r.snapshotId, text: t('studio.tidyDone', { u: unitName(i) }), remaining: r.remaining });
    toast.success(blocksLeft ? t('studio.tidyDoneLeft', { u: unitName(i), n: blocksLeft }) : t('studio.tidyDone', { u: unitName(i) }));
  };

  const tidyEverything = async () => {
    const idxs = list.map((_, i) => i).filter(tidyable);
    if (!idxs.length) { toast.error(t('studio.tidyNothing')); return; }
    const total = idxs.reduce((a, i) => a + tidyNeed(i), 0);
    if (total > left) { toast.error(t('studio.tokNotEnough', { n: formatTokens(total) })); return; }
    if (!window.confirm(t('studio.tidyAllConfirm', { n: idxs.length, t: formatTokens(total) }))) return;
    let cur = data;
    let first: string | null = null;
    let done = 0;
    for (const [k, i] of idxs.entries()) {
      setTidyAll({ at: k + 1, total: idxs.length });
      const r = await tidyOne(i, cur, title);
      if (!r) break;
      cur = r.data;
      first ??= r.snapshotId;
      done++;
    }
    setTidyAll(null);
    if (first) {
      setLastTidy({ snapshotId: first, text: t('studio.tidyAllDone', { n: done, total: idxs.length }), remaining: [] });
      toast.success(t('studio.tidyAllDone', { n: done, total: idxs.length }));
    }
  };

  const restore = async (snapshotId: string, label?: string) => {
    if (dirty && !window.confirm(t('studio.restoreDirty'))) return;
    if (label && !window.confirm(t('studio.restoreConfirm', { v: label }))) return;
    try {
      const res = await studioApi.restore(p.id, snapshotId);
      setData(res.data.data.data); setTitle(res.data.data.title); setDirty(false);
      setLastTidy(null); setShowSnaps(false); setSnaps(null);
      toast.success(res.data.message);
    } catch (err) { toast.error(apiMessage(err, t('studio.restoreFail'))); }
  };

  const openSnaps = async () => {
    setShowSnaps((v) => !v);
    try { const r = await studioApi.snapshots(p.id); setSnaps(r.data.data); } catch { setSnaps([]); }
  };

  const uploadVid = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > p.usage.videoUploadMb * 1024 * 1024) { toast.error(t('studio.vidTooBig', { n: p.usage.videoUploadMb })); if (vidRef.current) vidRef.current.value = ''; return; }
    setVidProgress(0);
    try {
      const res = await studioApi.uploadVideo(p.id, f, vidCaption || f.name.replace(/\.[^.]+$/, ''), setVidProgress);
      const assetId = res.data.data.id as string;
      setVidCaption('');
      await reloadAssets();
      if (vidSession >= 0 && !isEbook) await commit({ sessions: md.sessions.map((x, j) => (j === vidSession ? { ...x, videoAssetId: assetId } : x)) }, t('studio.vidAttached', { n: vidSession + 1 }));
      else toast.success(t('studio.vidUploaded'));
    } catch (err) { toast.error(apiMessage(err, t('studio.uploadFail'))); } finally { setVidProgress(null); if (vidRef.current) vidRef.current.value = ''; }
  };

  const send = async () => {
    if (dirty && !(await save())) return;
    if (!window.confirm(p.stage === 'NEXT' ? t('studio.confirmSendEdition', { n: p.edition, cur: liveEdition }) : t('studio.confirmSend'))) return;
    setSending(true); setSendProblems([]);
    try {
      const res = await studioApi.send(p.id);
      toast.success(res.data.message);
      await load();
    } catch (err: any) {
      setSendProblems(err?.response?.data?.problems ?? []);
      toast.error(apiMessage(err, t('studio.sendFail')));
    } finally { setSending(false); }
  };

  const upload = async (f: File | undefined) => {
    if (!f) return;
    setUploading(true);
    try {
      await studioApi.upload(p.id, f, upCaption);
      setUpCaption('');
      toast.success(t('studio.uploaded'));
      const res = await studioApi.get(id);
      setP({ ...p, assets: res.data.data.assets, usage: res.data.data.usage });
    } catch (err) { toast.error(apiMessage(err, t('studio.uploadFail'))); } finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };
  /** Unggah dari kotak sampul: gambar baru langsung masuk galeri dan dikembalikan id-nya untuk dipilih. */
  const uploadForSlot = async (f: File): Promise<string | null> => {
    try {
      const r = await studioApi.upload(p.id, f, '');
      const res = await studioApi.get(id);
      setP((cur) => (cur ? { ...cur, assets: res.data.data.assets, usage: res.data.data.usage } : cur));
      toast.success(t('studio.uploaded'));
      return (r.data.data as { id: string }).id;
    } catch (err) { toast.error(apiMessage(err, t('studio.uploadFail'))); return null; }
  };
  const reloadAssets = async () => {
    const res = await studioApi.get(id);
    setP((cur) => (cur ? { ...cur, assets: res.data.data.assets, usage: res.data.data.usage } : cur));
  };

  type Place = { index: number; para: number; anchor?: string };
  /** Sisipkan gambar setelah paragraf tujuan pada naskah terbaru, lalu langsung simpan dengan cadangan di Riwayat. */
  const placeImage = async (assetId: string, caption: string | null, place: Place): Promise<boolean> => {
    const curData = dataRef.current;
    if (!curData) return false;
    const ebook = 'chapters' in curData;
    const items: { content: string }[] = ebook ? (curData as EbookData).chapters : (curData as MandiriData).sessions;
    const item = items[place.index];
    const spot = item ? findParagraph(item.content, place.para, place.anchor) : null;
    const nextContent = item ? insertAfterParagraph(item.content, place.para, imageCodeOf(assetId, caption), place.anchor) : null;
    if (!spot || nextContent === null) { toast.error(t('studio.placeMissing')); return false; }
    const nextItems = items.map((x, i) => (i === place.index ? { ...x, content: nextContent } : x));
    const next = (ebook ? { ...curData, chapters: nextItems } : { ...curData, sessions: nextItems }) as EbookData | MandiriData;
    const u = ebook ? 'Bab' : 'Sesi';
    dataRef.current = next;
    setData(next);
    try {
      await studioApi.save(p.id, titleRef.current, next, t('studio.placeBackup', { u, i: place.index + 1 }));
      setDirty(false);
      toast.success(t('studio.placed', { u, i: place.index + 1, n: spot.para }));
      return true;
    } catch (err) { setDirty(true); toast.error(apiMessage(err, t('studio.saveFail'))); return false; }
  };
  /** Terapkan usulan: ganti paragraf yang isinya belum berubah, lalu simpan sekali dengan cadangan di Riwayat. */
  const applyEdits = async (edits: EditSuggestion[]): Promise<number> => {
    const curData = dataRef.current;
    if (!curData) return 0;
    let work: EbookData | MandiriData = curData;
    let ok = 0;
    let missing = 0;
    for (const e of edits) {
      const next = applySuggestion(work, e);
      if (next === null) { missing++; continue; }
      work = next;
      ok++;
    }
    if (missing) toast.error(t('studio.editMissing', { n: missing }));
    if (!ok) return 0;
    const next = work;
    dataRef.current = next;
    setData(next);
    try {
      await studioApi.save(p.id, titleRef.current, next, t('studio.editBackup', { n: ok }));
      setDirty(false);
      toast.success(t('studio.editApplied', { n: ok }));
      return ok;
    } catch (err) { setDirty(true); toast.error(apiMessage(err, t('studio.saveFail'))); return 0; }
  };
  const placeOf = (v: { index: number; para: number }): Place | null => (v.index >= 0 && v.para > 0 ? { index: v.index, para: v.para } : null);

  /** Infografis dari formulir, atau dari kartu Usulan gambar (s) yang langsung disisipkan ke paragrafnya. */
  const makeInfographic = async (s?: ImageSuggestion): Promise<boolean> => {
    const brief = s ? `${s.caption}. ${s.brief}` : infoBrief;
    const place = s ? { index: s.index, para: s.para, anchor: s.anchor } : placeOf(infoPlace);
    if (brief.trim().length < 10) { toast.error(t('studio.topicShort')); return false; }
    setMediaBusy('info');
    try {
      const res = await studioApi.ai(p.id, { task: 'INFOGRAPHIC', title: titleRef.current, brief, data: dataRef.current ?? data, quality });
      setP((c) => (c ? { ...c, usage: res.data.data.usage } : c));
      if (!s) setInfoBrief('');
      await reloadAssets();
      const made = res.data.data.result as { asset: { id: string; caption: string | null }; caption?: string };
      if (place) return await placeImage(made.asset.id, made.caption ?? made.asset.caption, place);
      toast.success(res.data.message);
      return true;
    } catch (err) { toast.error(apiMessage(err, t('studio.aiFail'))); return false; } finally { setMediaBusy(''); }
  };

  const makeIllustration = async (s?: ImageSuggestion): Promise<boolean> => {
    const prompt = s ? s.brief : illusPrompt;
    const place = s ? { index: s.index, para: s.para, anchor: s.anchor } : placeOf(illusPlace);
    if (prompt.trim().length < 10) { toast.error(t('studio.topicShort')); return false; }
    setMediaBusy('illus');
    try {
      const res = await studioApi.image(p.id, { prompt, shape: s ? 'LANDSCAPE' : illusShape, ...(s ? { caption: s.caption } : {}) });
      if (!s) setIllusPrompt('');
      await reloadAssets();
      const asset = res.data.data.asset as { id: string; caption: string | null };
      if (place) return await placeImage(asset.id, asset.caption, place);
      toast.success(res.data.message);
      return true;
    } catch (err) { toast.error(apiMessage(err, t('studio.aiFail'))); return false; } finally { setMediaBusy(''); }
  };

  /** Pilihan "Sisipkan ke": bab/sesi lalu paragraf (setelahnya gambar diletakkan). */
  const placeSelect = (v: { index: number; para: number }, set: (v: { index: number; para: number }) => void) => {
    const spotsOf = (i: number) => (i >= 0 ? paragraphsOf(list[i]?.content ?? '') : []);
    const spots = spotsOf(v.index);
    return (
      <div className="space-y-1">
        <div className="text-xs font-semibold text-gray-600 dark:text-slate-300">{t('studio.placeTo')}</div>
        <select className={input} value={v.index} onChange={(e) => { const i = Number(e.target.value); set({ index: i, para: spotsOf(i)[0]?.para ?? 0 }); }}>
          <option value={-1}>{t('studio.placeGallery')}</option>
          {list.map((x, i) => <option key={i} value={i}>{`${isEbook ? 'Bab' : 'Sesi'} ${i + 1}: ${x.title || '…'}`.slice(0, 70)}</option>)}
        </select>
        {v.index >= 0 && (spots.length
          ? (
            <select className={input} value={v.para} onChange={(e) => set({ ...v, para: Number(e.target.value) })}>
              {spots.map((x) => <option key={x.para} value={x.para}>{t('studio.placeAfter', { n: x.para, x: `${x.heading ? `[${x.heading}] ` : ''}${x.excerpt}`.slice(0, 90) })}</option>)}
            </select>
          )
          : <p className="text-[11px] text-red-600">{t('studio.placeNoPara', { u: `${isEbook ? 'Bab' : 'Sesi'} ${v.index + 1}` })}</p>)}
      </div>
    );
  };
  const placeBad = (v: { index: number; para: number }) => v.index >= 0 && v.para <= 0;

  const makeVideo = async () => {
    if (videoPrompt.trim().length < 10) { toast.error(t('studio.topicShort')); return; }
    setMediaBusy('video');
    try {
      const res = await studioApi.video(p.id, { prompt: videoPrompt, seconds: videoSeconds, aspect: videoAspect, ...(videoSession >= 0 ? { sessionIndex: videoSession } : {}) });
      setVideoPrompt('');
      setP({ ...p, usage: res.data.data.usage });
      setJobs((j) => [res.data.data.job, ...j]);
      toast.success(t('studio.videoRequested'));
    } catch (err) { toast.error(apiMessage(err, t('studio.aiFail'))); } finally { setMediaBusy(''); }
  };

  const removeAsset = async (assetId: string) => {
    if (!window.confirm(t('studio.confirmDeleteImg'))) return;
    try {
      await studioApi.removeAsset(assetId);
      const res = await studioApi.get(id);
      setP({ ...p, assets: res.data.data.assets, usage: res.data.data.usage });
      // Lepas sampul atau video sesi yang memakai berkas yang dihapus.
      const patch: Partial<EbookData> & Partial<MandiriData> = {};
      if (data.coverAssetId === assetId) patch.coverAssetId = '';
      if (isEbook && eb.backCoverAssetId === assetId) patch.backCoverAssetId = '';
      if (!isEbook && md.sessions.some((x) => x.videoAssetId === assetId)) patch.sessions = md.sessions.map((x) => (x.videoAssetId === assetId ? { ...x, videoAssetId: '' } : x));
      if (Object.keys(patch).length) await commit(patch);
    } catch (err) { toast.error(apiMessage(err, t('studio.deleteFail'))); }
  };

  const tabs: { id: Tab; label: string }[] = isEbook
    ? [{ id: 'ai', label: t('studio.tabAi') }, { id: 'front', label: t('studio.tabFront') }, { id: 'items', label: t('studio.tabChapters') }, { id: 'back', label: t('studio.tabBack') }, { id: 'images', label: t('studio.tabMedia') }, { id: 'ask', label: t('studio.tabAsk') }, { id: 'check', label: t('studio.tabCheck') }]
    : [{ id: 'ai', label: t('studio.tabAi') }, { id: 'front', label: t('studio.tabInfo') }, { id: 'items', label: t('studio.tabSessions') }, { id: 'exam', label: t('studio.tabExam') }, { id: 'images', label: t('studio.tabMedia') }, { id: 'ask', label: t('studio.tabAsk') }, { id: 'check', label: t('studio.tabCheck') }];
  const blocks = checks.filter((c) => c.level === 'BLOCK');
  /**
   * Tombol "Buka" di Daftar periksa: pindah ke tab dan bab/sesi yang dimaksud, lalu langsung menuju kolomnya.
   * Bila ada penanda [PERLU SUMBER], kolom panjang digulir sampai baris penanda itu, teksnya diseleksi dan disorot.
   */
  const openSpot = (w: CheckWhere) => {
    setTab(w.tab);
    if (w.index !== undefined) setIdx(w.index);
    const fieldsIn = (box: ParentNode) => Array.from(box.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('textarea, input[type="text"], input:not([type])'));
    const box = () => (w.key ? document.querySelector<HTMLElement>(`[data-spot="${w.key}"]`) : null);
    const norm = (x: string) => x.replace(/\s+/g, ' ').trim();
    if (w.snippet && !w.snippet.includes(NEED_SOURCE)) {
      // Baris yang tampak seperti kode: seleksi baris itu agar mudah dibungkus blok kode.
      const line = w.snippet;
      void waitFor(() => fieldsIn(box() ?? document).find((x) => x.value.includes(line)) ?? null)
        .then((el) => { if (el) { const at = el.value.indexOf(line); revealField(el, at, at + line.length); } });
      return;
    }
    if (w.snippet) {
      // Cocokkan teks sebelum penanda agar penanda yang tepat yang dituju (bab bisa memuat beberapa penanda).
      const before = norm(w.before ?? '').slice(-30);
      void waitFor(() => {
        const spots = fieldsIn(box() ?? document).flatMap((x) => {
          const r: { el: typeof x; at: number }[] = [];
          for (let k = x.value.indexOf(NEED_SOURCE); k >= 0; k = x.value.indexOf(NEED_SOURCE, k + 1)) r.push({ el: x, at: k });
          return r;
        });
        return spots.find((h) => norm(h.el.value.slice(Math.max(0, h.at - 120), h.at)).endsWith(before)) ?? null;
      }).then((hit) => { if (hit) revealField(hit.el, hit.at, hit.at + NEED_SOURCE.length); });
      return;
    }
    void waitFor<HTMLElement>(() => { const b = box(); return b ? fieldsIn(b)[0] ?? b : null; }, 1200).then((el) => {
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) revealField(el);
      else if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };
  // Perkiraan token sebelum meminta; tombol nonaktif bila saldo tidak cukup.
  const left = p.usage.aiLeftRp;
  const need = (n: number) => <span className={`text-[11px] font-normal ${n > left ? 'text-red-600' : 'text-gray-500'}`}>· {t('studio.tokNeed', { n: formatTokens(n) })}</span>;
  const shortTip = (n: number) => (n > left ? t('studio.tokNotEnough', { n: formatTokens(n) }) : undefined);
  const aiBtn = (task: AiTask, text: string, extra: { index?: number; count?: number } = {}) => {
    const n = p.usage.estimates[task][quality];
    return (
      <button type="button" className={btnGhost} title={shortTip(n)} disabled={!!aiBusy || !p.usage.aiReady || !canWrite || locked || n > left} onClick={() => ai(task, extra)}>
        {aiBusy === `${task}:${extra.index ?? ''}` ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {text} {need(n)}
      </button>
    );
  };
  const infoNeed = p.usage.estimates.INFOGRAPHIC[quality];
  const videoNeed = videoSeconds * p.usage.videoRpPerSecond;

  const list = isEbook ? eb.chapters : md.sessions;
  const videos = p.assets.filter((a) => a.mime.startsWith('video/'));
  const images = p.assets.filter((a) => !a.mime.startsWith('video/'));
  const mediaOff = !!mediaBusy || !canWrite || locked;
  const cur = Math.min(idx, Math.max(0, list.length - 1));

  const tidyOff = tidyBusy >= 0 || !!tidyAll || !p.usage.aiReady || !canWrite || locked;
  const tidyBtn = (i: number) => {
    const n = tidyNeed(i);
    const ok = tidyable(i);
    return (
      <button type="button" className={btnGhost} title={!ok ? t('studio.tidyTooShort') : shortTip(n) ?? t('studio.tidyHint')} disabled={tidyOff || !ok || n > left} onClick={() => tidy(i)}>
        {tidyBusy === i ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />} {t('studio.tidy')} {ok && need(n)}
      </button>
    );
  };

  return (
    <StudioImagesContext.Provider value={{ images, onNoImages: () => setTab('images'), disabled: !canWrite || locked }}>
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" className={btnGhost} onClick={() => { if (!dirty || window.confirm(t('studio.confirmLeave'))) onBack(); }}><ArrowLeft size={14} /> {t('studio.back')}</button>
        <div className="relative flex items-center gap-2">
          {dirty && <span className="text-xs text-amber-600">{t('studio.unsaved')}</span>}
          <button type="button" className={btnGhost} onClick={openSnaps}><History size={14} /> {t('studio.versions')}</button>
          {showSnaps && (
            <div className="absolute end-0 top-11 z-30 w-80 rounded-xl border border-gray-200 bg-white p-3 shadow-xl dark:border-slate-700 dark:bg-slate-900">
              <div className="mb-1 text-sm font-bold dark:text-white">{t('studio.versions')}</div>
              <p className="mb-2 text-[11px] text-gray-500">{t('studio.versionsHint')}</p>
              {snaps === null ? <Loader2 size={14} className="animate-spin" /> : snaps.length === 0 ? <p className="text-xs text-gray-500">{t('studio.versionsNone')}</p> : (
                <ul className="max-h-72 space-y-1 overflow-y-auto">
                  {snaps.map((v) => (
                    <li key={v.id} className="flex items-center justify-between gap-2 rounded border border-gray-200 px-2 py-1 text-xs dark:border-slate-700">
                      <span className="min-w-0"><span className="block truncate font-semibold">{v.label}</span><span className="text-gray-500">{new Date(v.createdAt).toLocaleString()}</span></span>
                      <button type="button" className="shrink-0 rounded px-2 py-0.5 text-digitalcoop-700 hover:bg-gray-50 disabled:opacity-50 dark:hover:bg-slate-800" disabled={!canWrite || locked} onClick={() => restore(v.id, v.label)}>{t('studio.restore')}</button>
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" className="mt-2 w-full rounded-md px-2 py-1 text-[11px] text-gray-500 hover:bg-gray-50 dark:hover:bg-slate-800" onClick={() => setShowSnaps(false)}>{t('studio.close')}</button>
            </div>
          )}
          <button type="button" className={btnPrimary} disabled={saving || !dirty || !canWrite || locked} onClick={save}>{saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} {t('studio.save')}</button>
        </div>
      </div>

      <div className={card}>
        <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-digitalcoop-700">{isEbook ? <BookOpen size={14} /> : <GraduationCap size={14} />} {isEbook ? 'E-Book' : t('studio.mandiri')} <LangBadge lang={p.language} /></div>
        <input dir="auto" className={`${input} text-lg font-bold`} value={title} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} maxLength={150} />
        {p.stage === 'REVIEW' && <p className="mt-2 text-xs text-amber-700">{t('studio.locked')}</p>}
        {!canWrite && <p className="mt-2 text-xs text-amber-700">{t('studio.readOnly')}</p>}
      </div>

      {p.sourceProjectId && <TranslationBanner p={p} onOpen={onOpenProject} onChanged={() => void load()} />}
      {isEbook && !p.sourceProjectId && <TranslatePanel p={p} disabled={!canWrite || dirty} onOpen={onOpenProject} />}

      {p.stage === 'LIVE' && (
        <div className="rounded-xl border border-green-200 bg-green-50 p-4 dark:border-green-900/50 dark:bg-green-900/10">
          <div className="flex items-center gap-2 font-bold text-green-800 dark:text-green-300"><CheckCircle2 size={16} /> {t('studio.edLiveTitle')}</div>
          <p className="mt-1 text-sm text-green-900 dark:text-green-200">{t('studio.edLiveBody', { n: liveEdition, ntk: p.course?.ntk ? ` · NTK ${p.course.ntk}` : '' })}</p>
          {p.archivedAt && <p className="mt-1 text-xs font-semibold text-gray-600 dark:text-slate-400">{t('studio.edArchivedNote')}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={!canWrite} onClick={nextEdition}><Plus size={14} /> {t('studio.edNext')}</button>
            <button type="button" className={btnGhost} onClick={archiveToggle}><Archive size={14} /> {p.archivedAt ? t('studio.edUnarchive') : t('studio.edArchive')}</button>
          </div>
        </div>
      )}
      {p.stage === 'NEXT' && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-900/50 dark:bg-blue-900/10">
          <div className="font-bold text-blue-800 dark:text-blue-300">{t('studio.edNextTitle', { n: p.edition })}</div>
          <p className="mt-1 text-sm text-blue-900 dark:text-blue-200">{t('studio.edNextBody', { n: p.edition, cur: liveEdition })}</p>
          {p.revision?.status === 'REJECTED' && p.revision.edition === p.edition && <p className="mt-2 rounded bg-white/70 p-2 text-sm text-red-700 dark:bg-slate-900/50">{t('studio.edRejected', { n: p.revision.edition, note: p.revision.reviewNote ?? '-' })}</p>}
        </div>
      )}
      {p.stage === 'REVISION' && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-900/50 dark:bg-amber-900/10">
          <div className="font-bold text-amber-800 dark:text-amber-300">{t('studio.edRevTitle', { n: p.edition })}</div>
          <p className="mt-1 text-sm text-amber-900 dark:text-amber-200">{t('studio.edRevBody', { n: p.edition, cur: liveEdition })}</p>
        </div>
      )}

      {tab !== 'check' && (
        <div className="grid gap-3 md:grid-cols-[1fr_1.4fr]">
          <TokenBalance usage={p.usage} onAdd={onOpenLapak} compact />
          <QualityPicker value={quality} onChange={setQuality} usage={p.usage} />
        </div>
      )}

      <div className="flex flex-wrap gap-1 border-b border-gray-200 dark:border-slate-800">
        {tabs.map((x) => (
          <button key={x.id} type="button" onClick={() => setTab(x.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold ${tab === x.id ? 'border-digitalcoop-600 text-digitalcoop-700 dark:text-digitalcoop-400' : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-slate-200'}`}>
            {x.label}{x.id === 'check' && blocks.length > 0 && <span className="ms-1 rounded-full bg-red-100 px-1.5 text-[10px] text-red-700">{blocks.length}</span>}
          </button>
        ))}
      </div>

      {tidyAll && (
        <div className="flex items-center gap-2 rounded-xl border border-digitalcoop-200 bg-digitalcoop-50 p-3 text-sm text-digitalcoop-800 dark:border-digitalcoop-900 dark:bg-digitalcoop-900/20 dark:text-digitalcoop-300">
          <Loader2 size={14} className="animate-spin" /> {t('studio.tidyAllProgress', { at: tidyAll.at, total: tidyAll.total })}
        </div>
      )}
      {lastTidy && !tidyAll && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800 dark:border-green-900 dark:bg-green-900/20 dark:text-green-300">
          <span className="flex items-center gap-2"><CheckCircle2 size={14} /> {lastTidy.text}
            {lastTidy.remaining.some((c) => c.level === 'BLOCK') && <> · {t('studio.tidyLeft', { n: lastTidy.remaining.filter((c) => c.level === 'BLOCK').length })} <button type="button" className="underline" onClick={() => setTab('check')}>{t('studio.tabCheck')}</button></>}
          </span>
          <span className="flex gap-2">
            <button type="button" className={btnGhost} disabled={!canWrite || locked} onClick={() => restore(lastTidy.snapshotId)}><Undo2 size={14} /> {t('studio.tidyUndo')}</button>
            <button type="button" className="text-xs text-gray-500" onClick={() => setLastTidy(null)}>{t('studio.close')}</button>
          </span>
        </div>
      )}

      {tab === 'ai' && (
        <div className={`${card} space-y-4`}>
          <p className="text-sm text-gray-600 dark:text-slate-300">{isEbook ? t('studio.aiIntroEbook') : t('studio.aiIntroMandiri')}</p>
          <Field title={t('studio.topic')} hint={t('studio.topicHint')}><Area rows={6} value={topic} onChange={setTopic} placeholder={t('studio.topicPh')} /></Field>
          <div className="flex flex-wrap gap-2">{aiBtn('OUTLINE', isEbook ? t('studio.aiOutlineEbook') : t('studio.aiOutlineMandiri'))}</div>
          {!p.usage.aiReady && <p className="text-xs text-gray-500">{t('studio.aiOffHint')}</p>}
          <div className="rounded-lg bg-gray-50 p-3 text-xs text-gray-600 dark:bg-slate-800 dark:text-slate-300">
            <div className="mb-1 font-semibold">{t('studio.flowTitle')}</div>
            <ol className="list-decimal space-y-0.5 ps-4">
              {(isEbook ? [t('studio.flowE1'), t('studio.flowE2'), t('studio.flowE3'), t('studio.flowE4')] : [t('studio.flowM1'), t('studio.flowM2'), t('studio.flowM3'), t('studio.flowM4')]).map((s) => <li key={s}>{s}</li>)}
            </ol>
          </div>
          <p className="text-[11px] text-gray-500">{t('studio.formatHint')}</p>
        </div>
      )}

      {tab === 'front' && isEbook && (
        <div className={`${card} grid gap-4`}>
          <StudioImageSlot title={t('studio.cover')} hint={isEbook ? t('studio.coverHintEbook') : t('studio.coverHintMandiri')} images={images}
            selectedId={data.coverAssetId} disabled={!canWrite || locked} onUpload={uploadForSlot}
            onPick={(id) => commit({ coverAssetId: id }, t('studio.coverSet'))} onClear={() => commit({ coverAssetId: '' }, t('studio.coverRemoved'))} />
          <Field spot="subtitle" title={t('studio.subtitle')}><input dir="auto" className={input} value={eb.subtitle} onChange={(e) => update({ subtitle: e.target.value })} /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field spot="audience" title={t('studio.audience')}><input dir="auto" className={input} value={eb.audience} onChange={(e) => update({ audience: e.target.value })} /></Field>
            <Field title={t('studio.level')}>
              <select className={input} value={eb.level} onChange={(e) => update({ level: e.target.value as EbookData['level'] })}>
                <option value="DASAR">{t('studio.lvBasic')}</option><option value="MENENGAH">{t('studio.lvInter')}</option><option value="LANJUT">{t('studio.lvAdv')}</option>
              </select>
            </Field>
            <Field spot="edition" title={t('studio.edition')}><input dir="auto" className={input} value={eb.edition} onChange={(e) => update({ edition: e.target.value })} /></Field>
          </div>
          <Field spot="preface" title={t('studio.preface')} hint="150–400 kata"><RichArea rows={6} value={eb.preface} onChange={(v) => update({ preface: v })} /></Field>
          <Field spot="introduction" title={t('studio.introduction')}><RichArea rows={10} value={eb.introduction} onChange={(v) => update({ introduction: v })} /></Field>
        </div>
      )}

      {tab === 'front' && !isEbook && (
        <div className={`${card} grid gap-4`}>
          <StudioImageSlot title={t('studio.cover')} hint={isEbook ? t('studio.coverHintEbook') : t('studio.coverHintMandiri')} images={images}
            selectedId={data.coverAssetId} disabled={!canWrite || locked} onUpload={uploadForSlot}
            onPick={(id) => commit({ coverAssetId: id }, t('studio.coverSet'))} onClear={() => commit({ coverAssetId: '' }, t('studio.coverRemoved'))} />
          <Field spot="subtitle" title={t('studio.subtitle')}><input dir="auto" className={input} value={md.subtitle} onChange={(e) => update({ subtitle: e.target.value })} /></Field>
          <Field spot="description" title={t('studio.description')} hint="150–500 kata"><Area rows={6} value={md.description} onChange={(v) => update({ description: v })} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field spot="audience" title={t('studio.audience')}><input dir="auto" className={input} value={md.audience} onChange={(e) => update({ audience: e.target.value })} /></Field>
            <Field title={t('studio.level')}>
              <select className={input} value={md.level} onChange={(e) => update({ level: e.target.value as MandiriData['level'] })}>
                <option value="DASAR">{t('studio.lvBasic')}</option><option value="MENENGAH">{t('studio.lvInter')}</option><option value="LANJUT">{t('studio.lvAdv')}</option>
              </select>
            </Field>
          </div>
          <Field spot="outcomes" title={t('studio.outcomes')} hint={t('studio.linesHint')}><LinesArea rows={5} value={md.outcomes} onChange={(v) => update({ outcomes: v })} /></Field>
          <Field spot="prerequisites" title={t('studio.prerequisites')}><input dir="auto" className={input} value={md.prerequisites} onChange={(e) => update({ prerequisites: e.target.value })} /></Field>
        </div>
      )}

      {tab === 'items' && (
        <div className="grid gap-4 md:grid-cols-[220px_1fr]">
          <div className={`${card} space-y-1 p-3`}>
            {list.map((x, i) => (
              <button key={i} type="button" onClick={() => setIdx(i)}
                className={`block w-full truncate rounded px-2 py-1.5 text-start text-sm ${i === cur ? 'bg-digitalcoop-50 font-semibold text-digitalcoop-800 dark:bg-digitalcoop-900/30 dark:text-digitalcoop-300' : 'hover:bg-gray-50 dark:hover:bg-slate-800'}`}>
                {isEbook ? `Bab ${i + 1}` : `Sesi ${i + 1}`}: {x.title || '…'}
              </button>
            ))}
            <button type="button" className="mt-2 flex w-full items-center gap-1 rounded px-2 py-1.5 text-sm text-digitalcoop-700 hover:bg-gray-50 dark:hover:bg-slate-800"
              onClick={() => { if (isEbook) update({ chapters: [...eb.chapters, emptyChapter()] }); else update({ sessions: [...md.sessions, emptySession()] }); setIdx(list.length); }}>
              <Plus size={14} /> {isEbook ? t('studio.addChapter') : t('studio.addSession')}
            </button>
            <button type="button" title={t('studio.tidyAllHint')} disabled={tidyOff}
              className="flex w-full items-center gap-1 rounded px-2 py-1.5 text-sm text-digitalcoop-700 hover:bg-gray-50 disabled:opacity-50 dark:hover:bg-slate-800" onClick={tidyEverything}>
              <Wand2 size={14} /> {isEbook ? t('studio.tidyAllChapters') : t('studio.tidyAllSessions')}
            </button>
          </div>

          {list.length > 0 && isEbook && (() => {
            const c = eb.chapters[cur];
            const set = (patch: Partial<typeof c>) => update({ chapters: eb.chapters.map((x, j) => (j === cur ? { ...x, ...patch } : x)) });
            return (
              <div className={`${card} grid gap-4`}>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex-1"><Field spot="title" title={`${t('studio.chapterTitle')} ${cur + 1}`}><input dir="auto" className={input} value={c.title} onChange={(e) => set({ title: e.target.value })} /></Field></div>
                  {aiBtn('CHAPTER', t('studio.aiChapter'), { index: cur })}
                  {tidyBtn(cur)}
                  <button type="button" className={`${btn} text-red-600`} disabled={eb.chapters.length <= 1} onClick={() => { if (window.confirm(t('studio.confirmRemoveItem'))) { update({ chapters: eb.chapters.filter((_, j) => j !== cur) }); setIdx(Math.max(0, cur - 1)); } }}><Trash2 size={14} /></button>
                </div>
                <Field spot="objectives" title={t('studio.objectives')} hint={t('studio.linesHint')}><LinesArea rows={3} value={c.objectives} onChange={(v) => set({ objectives: v })} /></Field>
                <Field spot="intro" title={t('studio.chapterIntro')}><RichArea rows={3} value={c.intro} onChange={(v) => set({ intro: v })} /></Field>
                <Field spot="content" title={t('studio.content')} hint={t('studio.formatHint')}><RichArea rows={22} value={c.content} onChange={(v) => set({ content: v })} /></Field>
                <Field spot="example" title={t('studio.example')}><RichArea rows={4} value={c.example} onChange={(v) => set({ example: v })} /></Field>
                <Field spot="caution" title={t('studio.caution')}><Area rows={2} value={c.caution} onChange={(v) => set({ caution: v })} /></Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field spot="summary" title={t('studio.summary')} hint={t('studio.linesHint')}><LinesArea rows={5} value={c.summary} onChange={(v) => set({ summary: v })} /></Field>
                  <Field spot="exercises" title={t('studio.exercises')} hint={t('studio.linesHint')}><LinesArea rows={5} value={c.exercises} onChange={(v) => set({ exercises: v })} /></Field>
                </div>
              </div>
            );
          })()}

          {list.length > 0 && !isEbook && (() => {
            const s = md.sessions[cur];
            const set = (patch: Partial<typeof s>) => update({ sessions: md.sessions.map((x, j) => (j === cur ? { ...x, ...patch } : x)) });
            return (
              <div className={`${card} grid gap-4`}>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex-1"><Field spot="title" title={`${t('studio.sessionTitle')} ${cur + 1}`}><input dir="auto" className={input} value={s.title} onChange={(e) => set({ title: e.target.value })} /></Field></div>
                  {aiBtn('SESSION', t('studio.aiSession'), { index: cur })}
                  {tidyBtn(cur)}
                  <button type="button" className={`${btn} text-red-600`} disabled={md.sessions.length <= 1} onClick={() => { if (window.confirm(t('studio.confirmRemoveItem'))) { update({ sessions: md.sessions.filter((_, j) => j !== cur) }); setIdx(Math.max(0, cur - 1)); } }}><Trash2 size={14} /></button>
                </div>
                <Field spot="objectives" title={t('studio.objectives')} hint={t('studio.linesHint')}><LinesArea rows={2} value={s.objectives} onChange={(v) => set({ objectives: v })} /></Field>
                <Field spot="content" title={t('studio.content')} hint={t('studio.formatHintText')}><RichArea rows={18} value={s.content} onChange={(v) => set({ content: v })} /></Field>
                <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
                  <Field spot="videoUrl" title={t('studio.videoUrl')} hint={t('studio.videoHint')}><input dir="auto" className={input} value={s.videoUrl} onChange={(e) => set({ videoUrl: e.target.value })} placeholder="https://" /></Field>
                  <Field spot="videoMinutes" title={t('studio.videoMinutes')}><input type="number" min={0} max={120} className={input} value={s.videoMinutes} onChange={(e) => set({ videoMinutes: Math.max(0, Math.min(120, Number(e.target.value) || 0)) })} /></Field>
                </div>
                {videos.length > 0 && (
                  <Field title={t('studio.sessionVideo')} hint={t('studio.aiVideoHint')}>
                    <select className={input} value={s.videoAssetId} onChange={(e) => set({ videoAssetId: e.target.value })}>
                      <option value="">{t('studio.videoNone')}</option>
                      {videos.map((v) => <option key={v.id} value={v.id}>{v.source === 'UPLOAD' ? `⬆ ${t('studio.srcUpload')}` : `✦ ${t('studio.aiVideo')}`} · {(v.caption ?? '').slice(0, 70) || v.id.slice(0, 8)}</option>)}
                    </select>
                  </Field>
                )}
                <Field spot="example" title={t('studio.example')}><RichArea rows={4} value={s.example} onChange={(v) => set({ example: v })} /></Field>
                <Field spot="summary" title={t('studio.summary')} hint={t('studio.linesHint')}><LinesArea rows={4} value={s.summary} onChange={(v) => set({ summary: v })} /></Field>
                <div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <span className={label}>{t('studio.quiz')} ({s.quiz.length})</span>
                    {aiBtn('QUIZ', t('studio.aiQuiz'), { index: cur, count: 6 })}
                  </div>
                  <QuestionList items={s.quiz} onChange={(v) => set({ quiz: v })} />
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {tab === 'back' && isEbook && (
        <div className={`${card} grid gap-4`}>
          <Field spot="closing" title={t('studio.closing')}><RichArea rows={6} value={eb.closing} onChange={(v) => update({ closing: v })} /></Field>
          <Field spot="references" title={t('studio.references')} hint={t('studio.referencesHint')}><LinesArea rows={6} value={eb.references} onChange={(v) => update({ references: v })} /></Field>
          <Field title={t('studio.glossary')} hint={t('studio.glossaryHint')}>
            <LinesArea rows={6} value={eb.glossary.map((g) => `${g.term}: ${g.definition}`)}
              onChange={(v) => update({ glossary: v.map((l) => { const k = l.indexOf(':'); return k > 0 ? { term: l.slice(0, k).trim(), definition: l.slice(k + 1).trim() } : { term: l.trim(), definition: '' }; }) })} />
          </Field>
          <div>
            <div className="mb-2 flex items-center justify-between"><span className={label}>{t('studio.appendices')}</span>
              <button type="button" className={btnGhost} onClick={() => update({ appendices: [...eb.appendices, { title: '', content: '' }] })}><Plus size={14} /> {t('studio.addAppendix')}</button>
            </div>
            <div className="space-y-3">
              {eb.appendices.map((a, i) => (
                <div key={i} className="rounded-lg border border-gray-200 p-3 dark:border-slate-700">
                  <div className="mb-2 flex items-center gap-2">
                    <span className="text-xs font-bold">Lampiran {String.fromCharCode(65 + i)}</span>
                    <input dir="auto" className={input} value={a.title} placeholder={t('studio.appendixTitle')} onChange={(e) => update({ appendices: eb.appendices.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />
                    <button type="button" className="text-red-600" onClick={() => update({ appendices: eb.appendices.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>
                  </div>
                  <RichArea rows={5} value={a.content} onChange={(v) => update({ appendices: eb.appendices.map((x, j) => (j === i ? { ...x, content: v } : x)) })} />
                </div>
              ))}
            </div>
          </div>
          <Field spot="aboutAuthor" title={t('studio.aboutAuthor')}><AuthorField value={eb.aboutAuthor} onChange={(v) => update({ aboutAuthor: v })} disabled={!canWrite || locked} /></Field>
          <StudioImageSlot title={t('studio.backCover')} hint={t('studio.backCoverHint')} images={images}
            selectedId={eb.backCoverAssetId} disabled={!canWrite || locked} onUpload={uploadForSlot}
            onPick={(id) => commit({ backCoverAssetId: id }, t('studio.backCoverSet'))} onClear={() => commit({ backCoverAssetId: '' }, t('studio.backCoverRemoved'))} />
        </div>
      )}

      {tab === 'exam' && !isEbook && (
        <div className={`${card} grid gap-4`}>
          <div className="flex flex-wrap items-end gap-3">
            <Field title={t('studio.examShown')} hint={t('studio.examShownHint')}>
              <input type="number" min={3} max={60} className={`${input} w-32`} value={md.examShown} onChange={(e) => update({ examShown: Math.max(3, Math.min(60, Number(e.target.value) || 3)) })} />
            </Field>
            {aiBtn('EXAM', t('studio.aiExam'), { count: Math.max(10, md.examShown * 2 - md.exam.length) })}
          </div>
          <p className="text-xs text-gray-500">{t('studio.examBank')}: {md.exam.length} · {t('studio.examTarget')}: {md.examShown * 2}</p>
          <QuestionList items={md.exam} onChange={(v) => update({ exam: v })} />
        </div>
      )}

      {tab === 'images' && (
        <div className="space-y-4">
          <div className={`${card} space-y-3`}>
            <p className="text-sm text-gray-600 dark:text-slate-300">{t('studio.mediaIntro')}</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input dir="auto" className={input} value={upCaption} onChange={(e) => setUpCaption(e.target.value)} placeholder={t('studio.captionPh')} maxLength={200} />
              <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
              <button type="button" className={btnPrimary} disabled={uploading || !canWrite || locked} onClick={() => fileRef.current?.click()}>
                {uploading ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} {t('studio.upload')}
              </button>
            </div>
            <p className="text-xs text-gray-500">{t('studio.uploadAutoShrink')}</p>
          </div>

          <div className={card}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold dark:text-white"><Images size={16} className="text-digitalcoop-600" /> {t('studio.galleryTitle', { n: images.length + videos.length })}</div>
              <span className="text-xs text-gray-500">{t('studio.storage')}: {mb(p.usage.usedBytes)} / {mb(p.usage.quotaBytes)} MB</span>
            </div>
            {images.length + videos.length === 0 && <p className="text-sm text-gray-500">{t('studio.galleryEmpty')}</p>}
            {(images.length > 0 || videos.length > 0) && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {images.map((a) => {
                  const code = imageCodeOf(a.id, a.caption);
                  return (
                    <div key={a.id} className="rounded-lg border border-gray-200 p-2 dark:border-slate-700">
                      <button type="button" title={t('studio.zoomHint')} className="group relative block w-full" onClick={() => setZoomAt(images.indexOf(a))}>
                        <img src={assetUrl(a.id)} alt={a.caption ?? ''} className="h-32 w-full cursor-zoom-in rounded bg-gray-50 object-contain" loading="lazy" />
                        <span className="absolute bottom-1 end-1 rounded-full bg-black/50 p-1 text-white opacity-70 group-hover:opacity-100"><ZoomIn size={13} /></span>
                      </button>
                      <div className="mt-1 truncate text-xs font-semibold">{a.caption || '—'}</div>
                      <div className="text-[11px] text-gray-500">{a.source === 'INFOGRAPHIC' ? t('studio.sourceInfographic') : a.source === 'AI_IMAGE' ? t('studio.sourceAiImage') : t('studio.sourceUpload')} · {(a.bytes / 1024).toFixed(0)} KB</div>
                      <div className="mt-1 flex gap-1">
                        <button type="button" disabled={!canWrite || locked}
                          className={`flex-1 rounded border px-2 py-1 text-[11px] ${data.coverAssetId === a.id ? 'border-amber-400 bg-amber-50 font-semibold text-amber-800' : 'border-gray-300 dark:border-slate-700'}`}
                          onClick={() => (data.coverAssetId === a.id ? undefined : commit({ coverAssetId: a.id }, t('studio.coverSet')))}>
                          <Star size={11} className="me-0.5 inline" /> {data.coverAssetId === a.id ? t('studio.coverIs') : t('studio.coverMake')}
                        </button>
                        {isEbook && (
                          <button type="button" disabled={!canWrite || locked}
                            className={`flex-1 rounded border px-2 py-1 text-[11px] ${eb.backCoverAssetId === a.id ? 'border-sky-400 bg-sky-50 font-semibold text-sky-800' : 'border-gray-300 dark:border-slate-700'}`}
                            onClick={() => (eb.backCoverAssetId === a.id ? undefined : commit({ backCoverAssetId: a.id }, t('studio.backCoverSet')))}>
                            {eb.backCoverAssetId === a.id ? t('studio.backCoverIs') : t('studio.backCoverMake')}
                          </button>
                        )}
                        <button type="button" className="rounded border border-gray-300 px-2 py-1 text-[11px] dark:border-slate-700" title={t('studio.copyCode')} onClick={() => { void navigator.clipboard?.writeText(code); toast.success(t('studio.codeCopied')); }}>{t('studio.copyCode')}</button>
                        <button type="button" className="rounded px-2 text-red-600" onClick={() => removeAsset(a.id)}><Trash2 size={13} /></button>
                      </div>
                    </div>
                  );
                })}
                {videos.map((a) => {
                  const used = md.sessions?.findIndex((x) => x.videoAssetId === a.id) ?? -1;
                  return (
                    <div key={a.id} className="rounded-lg border border-gray-200 p-2 dark:border-slate-700">
                      <video src={assetUrl(a.id)} controls preload="metadata" className="h-32 w-full rounded bg-black" />
                      <div className="mt-1 truncate text-xs font-semibold">{a.caption || '—'}</div>
                      <div className="text-[11px] text-gray-500">{a.source === 'UPLOAD' ? t('studio.srcUpload') : t('studio.aiVideo')} · {mb(a.bytes)} MB{used >= 0 && ` · Sesi ${used + 1}`}</div>
                      <div className="mt-1 flex justify-end"><button type="button" className="rounded px-2 text-red-600" onClick={() => removeAsset(a.id)}><Trash2 size={13} /></button></div>
                    </div>
                  );
                })}
              </div>
            )}
            {zoomAt !== null && (
              <ImageLightbox
                images={images.map((a) => ({
                  src: assetUrl(a.id),
                  caption: a.caption,
                  info: `${a.source === 'INFOGRAPHIC' ? t('studio.sourceInfographic') : a.source === 'AI_IMAGE' ? t('studio.sourceAiImage') : t('studio.sourceUpload')} · ${(a.bytes / 1024).toFixed(0)} KB`,
                }))}
                index={zoomAt} onIndex={setZoomAt} onClose={() => setZoomAt(null)} />
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div className={`${card} space-y-2`}>
              <div className="flex items-center gap-2 font-bold dark:text-white"><Sparkles size={16} className="text-digitalcoop-600" /> {t('studio.infoTitle')}</div>
              <p className="text-xs text-gray-500">{t('studio.infoHint')}</p>
              <Area rows={3} value={infoBrief} onChange={setInfoBrief} placeholder={t('studio.infoPh')} />
              {placeSelect(infoPlace, setInfoPlace)}
              <button type="button" className={btnGhost} title={shortTip(infoNeed)} disabled={mediaOff || !p.usage.aiReady || infoNeed > left || placeBad(infoPlace)} onClick={() => void makeInfographic()}>
                {mediaBusy === 'info' ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {t('studio.infoMake')} {need(infoNeed)}
              </button>
              {!p.usage.aiReady && <p className="text-[11px] text-gray-500">{t('studio.imgOff')}</p>}
            </div>
            <div className={`${card} space-y-2`}>
              <div className="flex items-center gap-2 font-bold dark:text-white"><Wand2 size={16} className="text-digitalcoop-600" /> {t('studio.illusTitle')}</div>
              <p className="text-xs text-gray-500">{t('studio.illusHint')} {formatTokens(p.usage.imagePriceRp)} {t('studio.tokens')}</p>
              <Area rows={3} value={illusPrompt} onChange={setIllusPrompt} placeholder={t('studio.illusPh')} />
              {placeSelect(illusPlace, setIllusPlace)}
              <div className="flex flex-wrap items-center gap-2">
                <select className={`${input} w-auto`} value={illusShape} onChange={(e) => setIllusShape(e.target.value as ImageShape)}>
                  <option value="LANDSCAPE">{t('studio.shapeLandscape')}</option><option value="PORTRAIT">{t('studio.shapePortrait')}</option><option value="SQUARE">{t('studio.shapeSquare')}</option>
                </select>
                <button type="button" className={btnGhost} title={shortTip(p.usage.imagePriceRp)} disabled={mediaOff || !p.usage.imageReady || p.usage.imagePriceRp > left || placeBad(illusPlace)} onClick={() => void makeIllustration()}>
                  {mediaBusy === 'illus' ? <Loader2 size={14} className="animate-spin" /> : <Wand2 size={14} />} {t('studio.illusMake')} {need(p.usage.imagePriceRp)}
                </button>
              </div>
              {!p.usage.imageReady && <p className="text-[11px] text-gray-500">{t('studio.imgOff')}</p>}
            </div>
          </div>

          {!isEbook && (
            <div className={`${card} space-y-3`}>
              <div className="flex items-center gap-2 font-bold dark:text-white"><Upload size={16} className="text-digitalcoop-600" /> {t('studio.vidUpTitle')}</div>
              <p className="text-xs text-gray-500">{t('studio.vidUpHint', { n: p.usage.videoUploadMb })}</p>
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <input dir="auto" className={input} value={vidCaption} onChange={(e) => setVidCaption(e.target.value)} placeholder={t('studio.captionPh')} maxLength={200} />
                <select className={`${input} sm:w-64`} value={vidSession} onChange={(e) => setVidSession(Number(e.target.value))}>
                  <option value={-1}>{t('studio.vidNoSession')}</option>
                  {md.sessions.map((x, i) => <option key={i} value={i}>{`Sesi ${i + 1}: ${x.title || '…'}`.slice(0, 60)}</option>)}
                </select>
                <input ref={vidRef} type="file" accept="video/mp4" className="hidden" onChange={(e) => uploadVid(e.target.files?.[0])} />
                <button type="button" className={btnPrimary} disabled={vidProgress !== null || !canWrite || locked} onClick={() => vidRef.current?.click()}>
                  {vidProgress !== null ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} {t('studio.vidUp')}
                </button>
              </div>
              {vidProgress !== null && (
                <div><div className="h-2 overflow-hidden rounded bg-gray-100 dark:bg-slate-800"><div className="h-2 bg-digitalcoop-600" style={{ width: `${Math.round(vidProgress * 100)}%` }} /></div>
                  <p className="mt-1 text-[11px] text-gray-500">{t('studio.vidUploading', { n: Math.round(vidProgress * 100) })}</p></div>
              )}
            </div>
          )}

          {!isEbook && (
            <div className={`${card} space-y-3`}>
              <div className="flex items-center gap-2 font-bold dark:text-white"><Film size={16} className="text-digitalcoop-600" /> {t('studio.videoTitle')}</div>
              <p className="text-xs text-gray-500">{t('studio.videoIntro')}</p>
              <Area rows={3} value={videoPrompt} onChange={setVideoPrompt} placeholder={t('studio.videoPh')} />
              <div className="flex flex-wrap items-end gap-2">
                <div><span className={label}>{t('studio.seconds')}</span>
                  <select className={`${input} w-24`} value={videoSeconds} onChange={(e) => setVideoSeconds(Number(e.target.value))}>
                    {[4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                </div>
                <div><span className={label}>{t('studio.videoAspect')}</span>
                  <select className={`${input} w-28`} value={videoAspect} onChange={(e) => setVideoAspect(e.target.value as '16:9' | '9:16' | '1:1')}>
                    <option value="16:9">16:9</option><option value="9:16">9:16</option><option value="1:1">1:1</option>
                  </select>
                </div>
                <div className="min-w-[180px] flex-1"><span className={label}>{t('studio.videoFor')}</span>
                  <select className={input} value={videoSession} onChange={(e) => setVideoSession(Number(e.target.value))}>
                    <option value={-1}>{t('studio.videoNone')}</option>
                    {md.sessions.map((x, i) => <option key={i} value={i}>{`Sesi ${i + 1}: ${x.title || '…'}`.slice(0, 70)}</option>)}
                  </select>
                </div>
                <button type="button" className={btnPrimary} title={shortTip(videoNeed)} disabled={mediaOff || !p.usage.videoReady || videoNeed > left} onClick={makeVideo}>
                  {mediaBusy === 'video' ? <Loader2 size={14} className="animate-spin" /> : <Film size={14} />} {t('studio.videoMake')} · {t('studio.tokNeed', { n: formatTokens(videoNeed) })}
                </button>
              </div>
              {!p.usage.videoReady && <p className="text-[11px] text-gray-500">{t('studio.imgOff')}</p>}
              {jobs.length > 0 && (
                <div>
                  <div className="mb-1 flex items-center justify-between"><span className={label}>{t('studio.videoList')}</span>
                    <button type="button" className="inline-flex items-center gap-1 text-xs text-digitalcoop-700" onClick={() => refreshJobs(true)}><RefreshCw size={12} /> {t('studio.videoRefresh')}</button>
                  </div>
                  <ul className="space-y-1 text-xs">
                    {jobs.map((j) => (
                      <li key={j.id} className="flex items-start gap-2 rounded border border-gray-200 p-2 dark:border-slate-700">
                        {j.status === 'PENDING' ? <Loader2 size={13} className="mt-0.5 shrink-0 animate-spin text-digitalcoop-600" /> : j.status === 'DONE' ? <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-green-600" /> : <XCircle size={13} className="mt-0.5 shrink-0 text-red-600" />}
                        <div className="min-w-0 flex-1">
                          <div className="truncate">{j.prompt}</div>
                          <div className="text-gray-500">{j.seconds} {t('studio.seconds')}{j.sessionIndex != null && ` · Sesi ${j.sessionIndex + 1}`} · {j.status === 'PENDING' ? t('studio.videoPending') : j.status === 'DONE' ? t('studio.videoReady') : `${t('studio.videoFailed')}: ${j.error ?? ''}`}</div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

        </div>
      )}

      {tab === 'ask' && (
        <StudioAsk projectId={p.id} isEbook={isEbook} itemTitles={list.map((x) => x.title)} currentIdx={cur} title={title} topic={topic}
          data={data} usage={p.usage} quality={quality} disabled={!canWrite || locked} onUsage={(usage) => setP((c) => (c ? { ...c, usage } : c))}
          tidy={{ run: tidy, need: tidyNeed, ok: tidyable, busy: tidyBusy, off: tidyOff }}
          images={{
            make: (s) => (s.kind === 'ILLUSTRATION' ? makeIllustration(s) : makeInfographic(s)),
            cost: (s) => (s.kind === 'ILLUSTRATION' ? p.usage.imagePriceRp : infoNeed),
            ready: (s) => (s.kind === 'ILLUSTRATION' ? p.usage.imageReady : p.usage.aiReady),
            busy: !!mediaBusy,
          }}
          edits={{
            apply: applyEdits,
            applied: (s) => suggestionApplied(data, s),
          }} />
      )}

      {tab === 'check' && (
        <div className="space-y-4">
          <div className={card}>
            <h3 className="mb-2 font-bold dark:text-white">{t('studio.checklist')}</h3>
            {!isEbook && <p className="mb-2 text-sm">{t('studio.jp')}: <b>{totalJp(md).toLocaleString('id-ID')} JP</b></p>}
            {(() => {
              const n = checks.filter((c) => c.message.includes(NEED_SOURCE)).length;
              return n > 0 && (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
                  <span>{t('studio.srcBar', { n })} {t('studio.srcGoHint')}</span>
                  <button type="button" onClick={() => setTab('ask')} className="rounded-lg bg-amber-600 px-3 py-1 font-semibold text-white hover:bg-amber-700">{t('studio.srcGoAsk')}</button>
                </div>
              );
            })()}
            {checks.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-green-700"><CheckCircle2 size={16} /> {t('studio.allGood')}</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {checks.map((c, i) => (
                  <li key={i} className={`flex items-start gap-2 ${c.level === 'BLOCK' ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'}`}>
                    {c.level === 'BLOCK' ? <XCircle size={15} className="mt-0.5 shrink-0" /> : <AlertTriangle size={15} className="mt-0.5 shrink-0" />}
                    <div className="min-w-0 flex-1">
                      <div>{c.message}</div>
                      {c.where?.snippet && <div className="mt-0.5 rounded bg-gray-50 px-2 py-1 font-mono text-[11px] text-gray-700 dark:bg-slate-800 dark:text-slate-300">{c.where.snippet}</div>}
                    </div>
                    {c.where && (
                      <button type="button" className="shrink-0 rounded border border-current px-2 py-0.5 text-xs font-semibold hover:bg-white/60 dark:hover:bg-slate-800"
                        onClick={() => openSpot(c.where!)}>{t('studio.goFix')}</button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-[11px] text-gray-500">{t('studio.checkLegend')}</p>
          </div>

          <div className={`${card} space-y-3`}>
            <h3 className="font-bold dark:text-white">{t('studio.sendTitle')}</h3>
            <p className="text-sm text-gray-600 dark:text-slate-300">{isEbook ? t('studio.sendIntroEbook') : t('studio.sendIntroMandiri')}</p>
            {p.course && (
              <div className="rounded-lg bg-gray-50 p-3 text-sm dark:bg-slate-800">
                {t('studio.inAcademy')}: <StageBadge stage={p.stage} live={liveEdition} next={p.edition} />{p.course.ntk && <> · NTK <b>{p.course.ntk}</b></>}
                {p.course.reviewNote && <div className="mt-1 text-xs text-gray-600">{t('studio.reviewNote')}: {p.course.reviewNote}</div>}
              </div>
            )}
            {sendProblems.length > 0 && <ul className="list-disc ps-5 text-sm text-red-700">{sendProblems.map((x) => <li key={x}>{x}</li>)}</ul>}
            <div className="flex flex-wrap gap-2">
              {isEbook && (
                <button type="button" className={btnGhost} onClick={async () => { if (dirty && !(await save())) return; window.open(pdfUrl(p.id), '_blank', 'noopener'); }}>
                  <FileText size={14} /> {t('studio.previewPdf')}
                </button>
              )}
              {isEbook && (
                <button type="button" className={btnGhost} title={t('studio.epubHint')} onClick={async () => { if (dirty && !(await save())) return; window.location.href = epubUrl(p.id); }}>
                  <Download size={14} /> {t('studio.epub')}
                </button>
              )}
              <button type="button" className={btnPrimary} disabled={sending || blocks.length > 0 || !canWrite || locked} onClick={send}>
                {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} {p.stage === 'NEXT' ? t('studio.sendEdition', { n: p.edition }) : p.course ? t('studio.resend') : t('studio.send')}
              </button>
              {p.course && onOpenCourses && <button type="button" className={btnGhost} onClick={onOpenCourses}>{t('studio.openCourses')}</button>}
            </div>
          </div>
        </div>
      )}
    </div>
    </StudioImagesContext.Provider>
  );
};

export default Studio;
