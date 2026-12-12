import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, ArrowLeft, BookOpen, CheckCircle2, FileText, GraduationCap, HardDrive, ImagePlus, Loader2, Plus, Save, Send, Sparkles, Trash2, XCircle,
} from 'lucide-react';
import { useI18n, useT } from '../../i18n';
import { apiMessage } from '../../services/payments';
import { toast } from '../../services/toast';
import { assetUrl, pdfUrl, studioApi, type AiTask, type StudioProject, type StudioProjectRow, type StudioUsage } from '../../services/studio';
import {
  checkEbook, checkMandiri, emptyChapter, emptyQuestion, emptySession, totalJp,
  type EbookData, type MandiriData, type StudioKind, type StudioQuestion,
} from '@shared/studio';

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

const Field: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({ title, hint, children }) => (
  <div>
    <label className={label}>{title}</label>
    {children}
    {hint && <p className="mt-1 text-[11px] text-gray-500 dark:text-slate-400">{hint}</p>}
  </div>
);

const Area: React.FC<{ value: string; onChange: (v: string) => void; rows?: number; placeholder?: string }> = ({ value, onChange, rows = 4, placeholder }) => (
  <textarea className={`${input} font-[inherit] leading-relaxed`} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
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
            <input className={input} value={o} onChange={(e) => { const options = [...q.options]; options[i] = e.target.value; onChange({ ...q, options }); }} />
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

const UsageBar: React.FC<{ usage: StudioUsage }> = ({ usage }) => {
  const t = useT();
  const pct = Math.min(100, Math.round((usage.usedBytes / Math.max(1, usage.quotaBytes)) * 100));
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className={card}>
        <div className="flex items-center gap-2 text-xs font-semibold text-gray-500"><HardDrive size={14} /> {t('studio.storage')}</div>
        <div className="mt-1 text-lg font-bold dark:text-white">{mb(usage.usedBytes)} / {mb(usage.quotaBytes)} MB</div>
        <div className="mt-2 h-2 rounded bg-gray-100 dark:bg-slate-800"><div className={`h-2 rounded ${pct > 90 ? 'bg-red-500' : 'bg-digitalcoop-600'}`} style={{ width: `${pct}%` }} /></div>
      </div>
      <div className={card}>
        <div className="flex items-center gap-2 text-xs font-semibold text-gray-500"><Sparkles size={14} /> {t('studio.aiQuota')}</div>
        <div className="mt-1 text-lg font-bold dark:text-white">{usage.aiReady ? `${usage.aiUsed} / ${usage.aiQuota}` : t('studio.aiOff')}</div>
        <p className="mt-1 text-[11px] text-gray-500">{usage.aiReady ? t('studio.aiQuotaHint') : t('studio.aiOffHint')}</p>
      </div>
    </div>
  );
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

  const load = useCallback(async () => {
    try {
      const res = await studioApi.list();
      setRows(res.data.data.projects);
      setUsage(res.data.data.usage);
      setError('');
    } catch (err) { setError(apiMessage(err, t('studio.loadFail'))); }
  }, [t]);
  useEffect(() => { if (!openId) void load(); }, [load, openId]);

  if (openId) return <Editor id={openId} onBack={() => setOpenId(null)} onOpenCourses={onOpenCourses} />;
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
  const date = (v: string) => new Date(v).toLocaleString(lang === 'id' ? 'id-ID' : 'en-US', { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold dark:text-white">Content Studio</h1>
        <p className="text-sm text-gray-500 dark:text-slate-400">{t('studio.intro')}</p>
      </div>

      {!usage.lapak.usable && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-900/20 dark:text-amber-200">
          <span className="flex items-center gap-2"><AlertTriangle size={16} /> {usage.lapak.status === 'NONE' ? t('studio.needLapak') : t('studio.lapakExpired')}</span>
          {onOpenLapak && <button type="button" className={btnPrimary} onClick={onOpenLapak}>{t('studio.openLapak')}</button>}
        </div>
      )}
      {usage.lapak.status === 'GRACE' && <div className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-200">{t('studio.inGrace')}</div>}

      <UsageBar usage={usage} />

      <div className={card}>
        <h2 className="mb-3 font-bold dark:text-white">{t('studio.newProject')}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {(['EBOOK', 'MANDIRI'] as StudioKind[]).map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)}
              className={`rounded-xl border-2 p-4 text-left transition ${kind === k ? 'border-digitalcoop-600 bg-digitalcoop-50 dark:bg-digitalcoop-900/20' : 'border-gray-200 hover:border-gray-300 dark:border-slate-700'}`}>
              <div className="flex items-center gap-2 font-bold dark:text-white">{k === 'EBOOK' ? <BookOpen size={18} /> : <GraduationCap size={18} />} {k === 'EBOOK' ? 'E-Book' : t('studio.mandiri')}</div>
              <p className="mt-1 text-xs text-gray-600 dark:text-slate-400">{k === 'EBOOK' ? t('studio.ebookDesc') : t('studio.mandiriDesc')}</p>
            </button>
          ))}
        </div>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input className={input} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('studio.titlePh')} maxLength={150} />
          <button type="button" className={btnPrimary} disabled={busy || title.trim().length < 5 || !usage.lapak.usable} onClick={create}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} {t('studio.create')}
          </button>
        </div>
      </div>

      <div className={card}>
        <h2 className="mb-3 font-bold dark:text-white">{t('studio.myProjects')}</h2>
        {rows.length === 0 ? <p className="text-sm text-gray-500">{t('studio.empty')}</p> : (
          <div className="divide-y divide-gray-100 dark:divide-slate-800">
            {rows.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <button type="button" className="text-left" onClick={() => setOpenId(r.id)}>
                  <div className="flex items-center gap-2 font-semibold text-gray-900 hover:text-digitalcoop-700 dark:text-white">
                    {r.kind === 'EBOOK' ? <BookOpen size={15} /> : <GraduationCap size={15} />} {r.title}
                  </div>
                  <div className="text-xs text-gray-500">
                    {r.kind === 'EBOOK' ? 'E-Book' : t('studio.mandiri')} · {t('studio.updated')} {date(r.updatedAt)}
                    {r.courseId && <> · {t('studio.inAcademy')}: {r.courseStatus ?? '-'}</>}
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
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------------- editor

type Tab = 'ai' | 'front' | 'items' | 'back' | 'exam' | 'images' | 'check';

const Editor: React.FC<{ id: string; onBack: () => void; onOpenCourses?: () => void }> = ({ id, onBack, onOpenCourses }) => {
  const t = useT();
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

  const load = useCallback(async () => {
    try {
      const res = await studioApi.get(id);
      const proj = res.data.data as StudioProject;
      setP(proj); setTitle(proj.title); setData(proj.data); setDirty(false); setError('');
    } catch (err) { setError(apiMessage(err, t('studio.loadFail'))); }
  }, [id, t]);
  useEffect(() => { void load(); }, [load]);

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
  const locked = !!p.course && !['DRAFT', 'REJECTED'].includes(p.course.status);
  const canWrite = p.usage.lapak.usable;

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
      const res = await studioApi.ai(p.id, { task, title, topic, data, ...extra });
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
      setP({ ...p, usage: { ...p.usage, aiUsed: r.aiUsed } });
      toast.success(res.data.message);
    } catch (err) { toast.error(apiMessage(err, t('studio.aiFail'))); } finally { setAiBusy(''); }
  };

  const send = async () => {
    if (dirty && !(await save())) return;
    if (!window.confirm(t('studio.confirmSend'))) return;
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
  const removeAsset = async (assetId: string) => {
    if (!window.confirm(t('studio.confirmDeleteImg'))) return;
    try {
      await studioApi.removeAsset(assetId);
      const res = await studioApi.get(id);
      setP({ ...p, assets: res.data.data.assets, usage: res.data.data.usage });
    } catch (err) { toast.error(apiMessage(err, t('studio.deleteFail'))); }
  };

  const tabs: { id: Tab; label: string }[] = isEbook
    ? [{ id: 'ai', label: t('studio.tabAi') }, { id: 'front', label: t('studio.tabFront') }, { id: 'items', label: t('studio.tabChapters') }, { id: 'back', label: t('studio.tabBack') }, { id: 'images', label: t('studio.tabImages') }, { id: 'check', label: t('studio.tabCheck') }]
    : [{ id: 'ai', label: t('studio.tabAi') }, { id: 'front', label: t('studio.tabInfo') }, { id: 'items', label: t('studio.tabSessions') }, { id: 'exam', label: t('studio.tabExam') }, { id: 'check', label: t('studio.tabCheck') }];
  const blocks = checks.filter((c) => c.level === 'BLOCK');
  const aiBtn = (task: AiTask, text: string, extra: { index?: number; count?: number } = {}) => (
    <button type="button" className={btnGhost} disabled={!!aiBusy || !p.usage.aiReady || !canWrite || locked} onClick={() => ai(task, extra)}>
      {aiBusy === `${task}:${extra.index ?? ''}` ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {text}
    </button>
  );

  const list = isEbook ? eb.chapters : md.sessions;
  const cur = Math.min(idx, Math.max(0, list.length - 1));

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button type="button" className={btnGhost} onClick={() => { if (!dirty || window.confirm(t('studio.confirmLeave'))) onBack(); }}><ArrowLeft size={14} /> {t('studio.back')}</button>
        <div className="flex items-center gap-2">
          {dirty && <span className="text-xs text-amber-600">{t('studio.unsaved')}</span>}
          <button type="button" className={btnPrimary} disabled={saving || !dirty || !canWrite || locked} onClick={save}>{saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} {t('studio.save')}</button>
        </div>
      </div>

      <div className={card}>
        <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-digitalcoop-700">{isEbook ? <BookOpen size={14} /> : <GraduationCap size={14} />} {isEbook ? 'E-Book' : t('studio.mandiri')}</div>
        <input className={`${input} text-lg font-bold`} value={title} onChange={(e) => { setTitle(e.target.value); setDirty(true); }} maxLength={150} />
        {locked && <p className="mt-2 text-xs text-amber-700">{t('studio.locked')}</p>}
        {!canWrite && <p className="mt-2 text-xs text-amber-700">{t('studio.readOnly')}</p>}
      </div>

      <div className="flex flex-wrap gap-1 border-b border-gray-200 dark:border-slate-800">
        {tabs.map((x) => (
          <button key={x.id} type="button" onClick={() => setTab(x.id)}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold ${tab === x.id ? 'border-digitalcoop-600 text-digitalcoop-700 dark:text-digitalcoop-400' : 'border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-slate-200'}`}>
            {x.label}{x.id === 'check' && blocks.length > 0 && <span className="ml-1 rounded-full bg-red-100 px-1.5 text-[10px] text-red-700">{blocks.length}</span>}
          </button>
        ))}
      </div>

      {tab === 'ai' && (
        <div className={`${card} space-y-4`}>
          <p className="text-sm text-gray-600 dark:text-slate-300">{isEbook ? t('studio.aiIntroEbook') : t('studio.aiIntroMandiri')}</p>
          <Field title={t('studio.topic')} hint={t('studio.topicHint')}><Area rows={6} value={topic} onChange={setTopic} placeholder={t('studio.topicPh')} /></Field>
          <div className="flex flex-wrap gap-2">{aiBtn('OUTLINE', isEbook ? t('studio.aiOutlineEbook') : t('studio.aiOutlineMandiri'))}</div>
          {!p.usage.aiReady && <p className="text-xs text-gray-500">{t('studio.aiOffHint')}</p>}
          <div className="rounded-lg bg-gray-50 p-3 text-xs text-gray-600 dark:bg-slate-800 dark:text-slate-300">
            <div className="mb-1 font-semibold">{t('studio.flowTitle')}</div>
            <ol className="list-decimal space-y-0.5 pl-4">
              {(isEbook ? [t('studio.flowE1'), t('studio.flowE2'), t('studio.flowE3'), t('studio.flowE4')] : [t('studio.flowM1'), t('studio.flowM2'), t('studio.flowM3'), t('studio.flowM4')]).map((s) => <li key={s}>{s}</li>)}
            </ol>
          </div>
          <p className="text-[11px] text-gray-500">{t('studio.formatHint')}</p>
        </div>
      )}

      {tab === 'front' && isEbook && (
        <div className={`${card} grid gap-4`}>
          <Field title={t('studio.subtitle')}><input className={input} value={eb.subtitle} onChange={(e) => update({ subtitle: e.target.value })} /></Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field title={t('studio.audience')}><input className={input} value={eb.audience} onChange={(e) => update({ audience: e.target.value })} /></Field>
            <Field title={t('studio.level')}>
              <select className={input} value={eb.level} onChange={(e) => update({ level: e.target.value as EbookData['level'] })}>
                <option value="DASAR">{t('studio.lvBasic')}</option><option value="MENENGAH">{t('studio.lvInter')}</option><option value="LANJUT">{t('studio.lvAdv')}</option>
              </select>
            </Field>
            <Field title={t('studio.edition')}><input className={input} value={eb.edition} onChange={(e) => update({ edition: e.target.value })} /></Field>
          </div>
          <Field title={t('studio.preface')} hint="150–400 kata"><Area rows={6} value={eb.preface} onChange={(v) => update({ preface: v })} /></Field>
          <Field title={t('studio.introduction')}><Area rows={10} value={eb.introduction} onChange={(v) => update({ introduction: v })} /></Field>
        </div>
      )}

      {tab === 'front' && !isEbook && (
        <div className={`${card} grid gap-4`}>
          <Field title={t('studio.subtitle')}><input className={input} value={md.subtitle} onChange={(e) => update({ subtitle: e.target.value })} /></Field>
          <Field title={t('studio.description')} hint="150–500 kata"><Area rows={6} value={md.description} onChange={(v) => update({ description: v })} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field title={t('studio.audience')}><input className={input} value={md.audience} onChange={(e) => update({ audience: e.target.value })} /></Field>
            <Field title={t('studio.level')}>
              <select className={input} value={md.level} onChange={(e) => update({ level: e.target.value as MandiriData['level'] })}>
                <option value="DASAR">{t('studio.lvBasic')}</option><option value="MENENGAH">{t('studio.lvInter')}</option><option value="LANJUT">{t('studio.lvAdv')}</option>
              </select>
            </Field>
          </div>
          <Field title={t('studio.outcomes')} hint={t('studio.linesHint')}><LinesArea rows={5} value={md.outcomes} onChange={(v) => update({ outcomes: v })} /></Field>
          <Field title={t('studio.prerequisites')}><input className={input} value={md.prerequisites} onChange={(e) => update({ prerequisites: e.target.value })} /></Field>
        </div>
      )}

      {tab === 'items' && (
        <div className="grid gap-4 md:grid-cols-[220px_1fr]">
          <div className={`${card} space-y-1 p-3`}>
            {list.map((x, i) => (
              <button key={i} type="button" onClick={() => setIdx(i)}
                className={`block w-full truncate rounded px-2 py-1.5 text-left text-sm ${i === cur ? 'bg-digitalcoop-50 font-semibold text-digitalcoop-800 dark:bg-digitalcoop-900/30 dark:text-digitalcoop-300' : 'hover:bg-gray-50 dark:hover:bg-slate-800'}`}>
                {isEbook ? `Bab ${i + 1}` : `Sesi ${i + 1}`}: {x.title || '…'}
              </button>
            ))}
            <button type="button" className="mt-2 flex w-full items-center gap-1 rounded px-2 py-1.5 text-sm text-digitalcoop-700 hover:bg-gray-50 dark:hover:bg-slate-800"
              onClick={() => { if (isEbook) update({ chapters: [...eb.chapters, emptyChapter()] }); else update({ sessions: [...md.sessions, emptySession()] }); setIdx(list.length); }}>
              <Plus size={14} /> {isEbook ? t('studio.addChapter') : t('studio.addSession')}
            </button>
          </div>

          {list.length > 0 && isEbook && (() => {
            const c = eb.chapters[cur];
            const set = (patch: Partial<typeof c>) => update({ chapters: eb.chapters.map((x, j) => (j === cur ? { ...x, ...patch } : x)) });
            return (
              <div className={`${card} grid gap-4`}>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="flex-1"><Field title={`${t('studio.chapterTitle')} ${cur + 1}`}><input className={input} value={c.title} onChange={(e) => set({ title: e.target.value })} /></Field></div>
                  {aiBtn('CHAPTER', t('studio.aiChapter'), { index: cur })}
                  <button type="button" className={`${btn} text-red-600`} disabled={eb.chapters.length <= 1} onClick={() => { if (window.confirm(t('studio.confirmRemoveItem'))) { update({ chapters: eb.chapters.filter((_, j) => j !== cur) }); setIdx(Math.max(0, cur - 1)); } }}><Trash2 size={14} /></button>
                </div>
                <Field title={t('studio.objectives')} hint={t('studio.linesHint')}><LinesArea rows={3} value={c.objectives} onChange={(v) => set({ objectives: v })} /></Field>
                <Field title={t('studio.chapterIntro')}><Area rows={3} value={c.intro} onChange={(v) => set({ intro: v })} /></Field>
                <Field title={t('studio.content')} hint={t('studio.formatHint')}><Area rows={22} value={c.content} onChange={(v) => set({ content: v })} /></Field>
                <Field title={t('studio.example')}><Area rows={4} value={c.example} onChange={(v) => set({ example: v })} /></Field>
                <Field title={t('studio.caution')}><Area rows={2} value={c.caution} onChange={(v) => set({ caution: v })} /></Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field title={t('studio.summary')} hint={t('studio.linesHint')}><LinesArea rows={5} value={c.summary} onChange={(v) => set({ summary: v })} /></Field>
                  <Field title={t('studio.exercises')} hint={t('studio.linesHint')}><LinesArea rows={5} value={c.exercises} onChange={(v) => set({ exercises: v })} /></Field>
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
                  <div className="flex-1"><Field title={`${t('studio.sessionTitle')} ${cur + 1}`}><input className={input} value={s.title} onChange={(e) => set({ title: e.target.value })} /></Field></div>
                  {aiBtn('SESSION', t('studio.aiSession'), { index: cur })}
                  <button type="button" className={`${btn} text-red-600`} disabled={md.sessions.length <= 1} onClick={() => { if (window.confirm(t('studio.confirmRemoveItem'))) { update({ sessions: md.sessions.filter((_, j) => j !== cur) }); setIdx(Math.max(0, cur - 1)); } }}><Trash2 size={14} /></button>
                </div>
                <Field title={t('studio.objectives')} hint={t('studio.linesHint')}><LinesArea rows={2} value={s.objectives} onChange={(v) => set({ objectives: v })} /></Field>
                <Field title={t('studio.content')} hint={t('studio.formatHintText')}><Area rows={18} value={s.content} onChange={(v) => set({ content: v })} /></Field>
                <div className="grid gap-4 sm:grid-cols-[1fr_140px]">
                  <Field title={t('studio.videoUrl')} hint={t('studio.videoHint')}><input className={input} value={s.videoUrl} onChange={(e) => set({ videoUrl: e.target.value })} placeholder="https://" /></Field>
                  <Field title={t('studio.videoMinutes')}><input type="number" min={0} max={120} className={input} value={s.videoMinutes} onChange={(e) => set({ videoMinutes: Math.max(0, Math.min(120, Number(e.target.value) || 0)) })} /></Field>
                </div>
                <Field title={t('studio.example')}><Area rows={4} value={s.example} onChange={(v) => set({ example: v })} /></Field>
                <Field title={t('studio.summary')} hint={t('studio.linesHint')}><LinesArea rows={4} value={s.summary} onChange={(v) => set({ summary: v })} /></Field>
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
          <Field title={t('studio.closing')}><Area rows={6} value={eb.closing} onChange={(v) => update({ closing: v })} /></Field>
          <Field title={t('studio.references')} hint={t('studio.referencesHint')}><LinesArea rows={6} value={eb.references} onChange={(v) => update({ references: v })} /></Field>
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
                    <input className={input} value={a.title} placeholder={t('studio.appendixTitle')} onChange={(e) => update({ appendices: eb.appendices.map((x, j) => (j === i ? { ...x, title: e.target.value } : x)) })} />
                    <button type="button" className="text-red-600" onClick={() => update({ appendices: eb.appendices.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>
                  </div>
                  <Area rows={5} value={a.content} onChange={(v) => update({ appendices: eb.appendices.map((x, j) => (j === i ? { ...x, content: v } : x)) })} />
                </div>
              ))}
            </div>
          </div>
          <Field title={t('studio.aboutAuthor')}><Area rows={4} value={eb.aboutAuthor} onChange={(v) => update({ aboutAuthor: v })} /></Field>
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

      {tab === 'images' && isEbook && (
        <div className={`${card} space-y-4`}>
          <p className="text-sm text-gray-600 dark:text-slate-300">{t('studio.imagesIntro')}</p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input className={input} value={upCaption} onChange={(e) => setUpCaption(e.target.value)} placeholder={t('studio.captionPh')} maxLength={200} />
            <input ref={fileRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
            <button type="button" className={btnPrimary} disabled={uploading || !canWrite || locked} onClick={() => fileRef.current?.click()}>
              {uploading ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} {t('studio.upload')}
            </button>
          </div>
          <p className="text-xs text-gray-500">{t('studio.storage')}: {mb(p.usage.usedBytes)} / {mb(p.usage.quotaBytes)} MB</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {p.assets.map((a) => {
              const code = `![${a.caption ?? ''}](asset:${a.id})`;
              return (
                <div key={a.id} className="rounded-lg border border-gray-200 p-2 dark:border-slate-700">
                  <img src={assetUrl(a.id)} alt={a.caption ?? ''} className="h-32 w-full rounded bg-gray-50 object-contain" loading="lazy" />
                  <div className="mt-1 truncate text-xs font-semibold">{a.caption || '—'}</div>
                  <div className="text-[11px] text-gray-500">{(a.bytes / 1024).toFixed(0)} KB</div>
                  <div className="mt-1 flex gap-1">
                    <button type="button" className="flex-1 rounded border border-gray-300 px-2 py-1 text-[11px] dark:border-slate-700" onClick={() => { void navigator.clipboard?.writeText(code); toast.success(t('studio.codeCopied')); }}>{t('studio.copyCode')}</button>
                    <button type="button" className="rounded px-2 text-red-600" onClick={() => removeAsset(a.id)}><Trash2 size={13} /></button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'check' && (
        <div className="space-y-4">
          <div className={card}>
            <h3 className="mb-2 font-bold dark:text-white">{t('studio.checklist')}</h3>
            {!isEbook && <p className="mb-2 text-sm">{t('studio.jp')}: <b>{totalJp(md).toLocaleString('id-ID')} JP</b></p>}
            {checks.length === 0 ? (
              <p className="flex items-center gap-2 text-sm text-green-700"><CheckCircle2 size={16} /> {t('studio.allGood')}</p>
            ) : (
              <ul className="space-y-1 text-sm">
                {checks.map((c, i) => (
                  <li key={i} className={`flex items-start gap-2 ${c.level === 'BLOCK' ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'}`}>
                    {c.level === 'BLOCK' ? <XCircle size={15} className="mt-0.5 shrink-0" /> : <AlertTriangle size={15} className="mt-0.5 shrink-0" />} {c.message}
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
                {t('studio.inAcademy')}: <b>{p.course.status}</b>{p.course.ntk && <> · NTK <b>{p.course.ntk}</b></>}
                {p.course.reviewNote && <div className="mt-1 text-xs text-gray-600">{t('studio.reviewNote')}: {p.course.reviewNote}</div>}
              </div>
            )}
            {sendProblems.length > 0 && <ul className="list-disc pl-5 text-sm text-red-700">{sendProblems.map((x) => <li key={x}>{x}</li>)}</ul>}
            <div className="flex flex-wrap gap-2">
              {isEbook && (
                <button type="button" className={btnGhost} onClick={async () => { if (dirty && !(await save())) return; window.open(pdfUrl(p.id), '_blank', 'noopener'); }}>
                  <FileText size={14} /> {t('studio.previewPdf')}
                </button>
              )}
              <button type="button" className={btnPrimary} disabled={sending || blocks.length > 0 || !canWrite || locked} onClick={send}>
                {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} {p.course ? t('studio.resend') : t('studio.send')}
              </button>
              {p.course && onOpenCourses && <button type="button" className={btnGhost} onClick={onOpenCourses}>{t('studio.openCourses')}</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Studio;
