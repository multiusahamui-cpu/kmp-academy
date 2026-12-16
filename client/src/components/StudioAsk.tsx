import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, BarChart3, BookMarked, Bot, CheckCheck, CheckCircle2, Copy, ImagePlus, Loader2, MapPin, PencilLine, RotateCcw, Send, SkipForward, Trash2, User, Wand2 } from 'lucide-react';
import { useT } from '../i18n';
import { apiMessage } from '../services/payments';
import { toast } from '../services/toast';
import { studioApi, type AskMode, type StudioChatMessage, type StudioUsage } from '../services/studio';
import type { EbookData, MandiriData } from '@shared/studio';
import { formatTokens, type AiQuality } from '@shared/studio-tokens';
import { chatPlainText, decodeAskFailure, decodeEditPlan, decodeImagePlan, type EditSuggestion, type ImageSuggestion } from '@shared/studio-placement';
import { sourceSpots } from '@shared/studio-sources';

const input = 'w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white';

/** Tanya AI: pertanyaan bebas atau pemeriksaan bab/sesi/seluruh naskah. Jawaban hanya saran; naskah tidak diubah. */
const StudioAsk: React.FC<{
  projectId: string; isEbook: boolean; itemTitles: string[]; currentIdx: number; title: string; topic: string;
  data: EbookData | MandiriData; usage: StudioUsage; quality: AiQuality; disabled: boolean; onUsage: (u: StudioUsage) => void;
  /** Quick win "Rapikan otomatis" untuk bab/sesi yang dipilih (dijalankan oleh editor). */
  tidy?: { run: (index: number) => void; need: (index: number) => number; ok: (index: number) => boolean; busy: number; off: boolean };
  /** Kartu Usulan gambar: buat gambar lalu sisipkan ke paragrafnya (dijalankan oleh editor). */
  images?: { make: (s: ImageSuggestion) => Promise<boolean>; cost: (s: ImageSuggestion) => number; ready: (s: ImageSuggestion) => boolean; busy: boolean };
  /** Kartu Terapkan usulan: ganti paragraf di naskah (dijalankan oleh editor, dengan cadangan di Riwayat). */
  edits?: { apply: (items: EditSuggestion[]) => Promise<number>; applied: (s: EditSuggestion) => boolean };
}> = ({ projectId, isEbook, itemTitles, currentIdx, title, topic, data, usage, quality, disabled, onUsage, tidy, images, edits }) => {
  const t = useT();
  const unit = isEbook ? t('studio.askUnitChapter') : t('studio.askUnitSession');
  const [msgs, setMsgs] = useState<StudioChatMessage[] | null>(null);
  const [mode, setMode] = useState<AskMode>('FREE');
  const [index, setIndex] = useState(currentIdx);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  // Periksa seluruh naskah memakai Terbaik (Sonnet) sebagai bawaan: naskah panjang butuh ketelitian lebih.
  const [allQuality, setAllQuality] = useState<AiQuality>('BEST');
  const [busyMode, setBusyMode] = useState<AskMode>('FREE');
  const [planBusy, setPlanBusy] = useState(false);
  // Kartu yang sedang dibuat / sudah disisipkan pada sesi ini (kunci: id pesan + urutan kartu).
  const [making, setMaking] = useState('');
  const [made, setMade] = useState<Set<string>>(() => new Set());
  // Terapkan usulan: jawaban yang sedang diproses AI, kartu yang sedang diterapkan, dan kartu yang dilewati (sesi ini).
  const [editFor, setEditFor] = useState('');
  const [applying, setApplying] = useState('');
  const [skipped, setSkipped] = useState<Set<string>>(() => new Set());
  // Bereskan [PERLU SUMBER]: banyaknya penanda di seluruh naskah dan proses AI-nya.
  const srcCount = useMemo(() => sourceSpots(data).length, [data]);
  const [srcBusy, setSrcBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    studioApi.chat(projectId).then((r) => setMsgs(r.data.data.messages)).catch(() => setMsgs([]));
  }, [projectId]);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [msgs, busy]);
  useEffect(() => { setIndex(Math.min(currentIdx, Math.max(0, itemTitles.length - 1))); }, [currentIdx, itemTitles.length]);

  const presets: string[] = mode === 'FREE'
    ? [t('studio.askPresetFree1'), t('studio.askPresetFree2'), t('studio.askPresetFree3')]
    : [t('studio.askPresetReview1'), t('studio.askPresetReview4'), t('studio.askPresetReview5'), t('studio.askPresetReview2'), t('studio.askPresetReview3')];

  // ALL: perkiraan dasar; panjang naskah ditambahkan server (±1 token per 3,5 huruf × harga model).
  const qualityOf = (m: AskMode): AiQuality => (m === 'ALL' ? allQuality : quality);
  const needTok = usage.estimates[mode === 'FREE' ? 'ASK_FREE' : mode === 'ITEM' ? 'ASK_ITEM' : 'ASK_ALL'][qualityOf(mode)];
  /** Kirim pertanyaan; retry = ulangi pertanyaan yang gagal dengan jenis dan bab/sesi yang sama. */
  const send = async (retry?: { mode: AskMode; index: number | null; question: string }) => {
    const m = retry?.mode ?? mode;
    const question = retry?.question ?? (q.trim() || (mode !== 'FREE' ? t('studio.askPresetReview1') : ''));
    if (question.length < 3) { toast.error(t('studio.askEmpty')); return; }
    const idx = retry ? retry.index ?? 0 : index;
    setBusy(true); setBusyMode(m);
    try {
      const r = await studioApi.ask(projectId, { mode: m, question, index: m === 'ITEM' ? idx : undefined, title, topic, data, quality: qualityOf(m) });
      setMsgs((cur) => [...(cur ?? []), ...r.data.data.messages]);
      onUsage(r.data.data.usage);
      if (r.data.data.failed) toast.error(r.data.data.error ?? t('studio.askFail'));
      else if (!retry) setQ('');
    } catch (err) { toast.error(apiMessage(err, t('studio.askFail'))); } finally { setBusy(false); }
  };
  const plan = async () => {
    setPlanBusy(true);
    try {
      const r = await studioApi.imagePlan(projectId, { scope: mode === 'ALL' ? 'ALL' : 'ITEM', index: mode === 'ALL' ? undefined : index, title, topic, data, quality });
      setMsgs((cur) => [...(cur ?? []), ...r.data.data.messages]);
      onUsage(r.data.data.usage);
    } catch (err) { toast.error(apiMessage(err, t('studio.askFail'))); } finally { setPlanBusy(false); }
  };
  const makeCard = async (key: string, s: ImageSuggestion) => {
    if (!images) return;
    setMaking(key);
    try { if (await images.make(s)) setMade((cur) => new Set(cur).add(key)); } finally { setMaking(''); }
  };
  const planNeed = usage.estimates[mode === 'ALL' ? 'ASK_ALL' : 'ASK_ITEM'][quality];
  const editNeed = (m: StudioChatMessage) => usage.estimates.EDIT_PLAN[qualityOf(m.mode)];
  const requestEdits = async (m: StudioChatMessage) => {
    setEditFor(m.id);
    try {
      const r = await studioApi.editPlan(projectId, { messageId: m.id, title, topic, data, quality: qualityOf(m.mode) });
      setMsgs((cur) => [...(cur ?? []), ...r.data.data.messages]);
      onUsage(r.data.data.usage);
    } catch (err) { toast.error(apiMessage(err, t('studio.askFail'))); } finally { setEditFor(''); }
  };
  const srcNeed = usage.estimates.EDIT_PLAN[allQuality];
  const resolveSources = async () => {
    setSrcBusy(true);
    try {
      const r = await studioApi.resolveSources(projectId, { title, topic, data, quality: allQuality });
      setMsgs((cur) => [...(cur ?? []), ...r.data.data.messages]);
      onUsage(r.data.data.usage);
    } catch (err) { toast.error(apiMessage(err, t('studio.askFail'))); } finally { setSrcBusy(false); }
  };
  const applyCards = async (keys: string[], items: EditSuggestion[]) => {
    if (!edits || !items.length) return;
    setApplying(keys.length > 1 ? 'all' : keys[0]);
    try { await edits.apply(items); } finally { setApplying(''); }
  };
  const isReview = (m: StudioChatMessage) => m.role === 'AI' && m.mode !== 'FREE' && !decodeAskFailure(m.content) && !decodeImagePlan(m.content) && !decodeEditPlan(m.content);
  const clear = async () => {
    if (!window.confirm(t('studio.askConfirmClear'))) return;
    try { await studioApi.clearChat(projectId); setMsgs([]); } catch (err) { toast.error(apiMessage(err, t('studio.askFail'))); }
  };
  const label = (m: StudioChatMessage) => (m.mode === 'FREE' ? t('studio.askModeFree') : m.mode === 'ALL' ? t('studio.askModeAll') : `${t('studio.askReviewOf')} ${unit} ${(m.itemIndex ?? 0) + 1}`);

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <div className="flex min-h-[420px] flex-col rounded-xl border border-gray-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-gray-100 px-4 py-2 dark:border-slate-800">
          <span className="text-sm font-bold dark:text-white">{t('studio.askTitle')}</span>
          {!!msgs?.length && <button type="button" onClick={clear} className="flex items-center gap-1 text-xs text-gray-500 hover:text-red-600"><Trash2 size={13} /> {t('studio.askClear')}</button>}
        </div>
        <div className="max-h-[560px] flex-1 space-y-3 overflow-y-auto p-4">
          {msgs === null && <div className="flex justify-center p-6"><Loader2 className="animate-spin text-digitalcoop-600" /></div>}
          {msgs?.length === 0 && <p className="p-6 text-center text-sm text-gray-500">{t('studio.askEmptyHistory')}</p>}
          {msgs?.map((m) => (
            <div key={m.id} className={`flex gap-2 ${m.role === 'USER' ? 'justify-end' : ''}`}>
              {m.role === 'AI' && <Bot size={18} className="mt-1 shrink-0 text-digitalcoop-600" />}
              <div className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.role === 'USER' ? 'bg-digitalcoop-600 text-white' : 'bg-gray-50 text-gray-800 dark:bg-slate-800 dark:text-slate-100'}`}>
                <div className={`mb-1 text-[10px] uppercase tracking-wide ${m.role === 'USER' ? 'text-white/80' : 'text-gray-500'}`}>{label(m)}</div>
                {(() => {
                  const fail = m.role === 'AI' ? decodeAskFailure(m.content) : null;
                  if (fail) return (
                    <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-red-800 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-200">
                      <p className="flex items-start gap-1.5 text-xs"><AlertTriangle size={14} className="mt-0.5 shrink-0" /> <span><b>{t('studio.askFailedTitle')}</b> {fail.message || t('studio.askFail')}</span></p>
                      <p className="mt-1 text-[11px] text-red-700/80 dark:text-red-300/80">{t('studio.askFailedNote')}</p>
                      {fail.question && (
                        <button type="button" disabled={busy || disabled || !usage.aiReady} onClick={() => void send({ mode: m.mode as AskMode, index: m.itemIndex ?? null, question: fail.question })}
                          className="mt-2 inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-red-700 disabled:opacity-50">
                          <RotateCcw size={12} /> {t('studio.askRetry')}
                        </button>
                      )}
                    </div>
                  );
                  const ep = m.role === 'AI' ? decodeEditPlan(m.content) : null;
                  if (ep) {
                    const pending = ep.items.map((s, k) => ({ s, key: `${m.id}:${k}` })).filter(({ s, key }) => !skipped.has(key) && !edits?.applied(s));
                    return (
                      <div className="space-y-2">
                        {ep.intro && <p className="whitespace-pre-wrap">{ep.intro}</p>}
                        {edits && pending.length > 1 && (
                          <button type="button" disabled={disabled || !!applying} onClick={() => void applyCards(pending.map((x) => x.key), pending.map((x) => x.s))}
                            className="inline-flex items-center gap-1 rounded-lg bg-digitalcoop-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-digitalcoop-700 disabled:opacity-50">
                            {applying === 'all' ? <Loader2 size={12} className="animate-spin" /> : <CheckCheck size={12} />} {t('studio.editAcceptAll', { n: pending.length })}
                          </button>
                        )}
                        {ep.items.map((s, k) => {
                          const key = `${m.id}:${k}`;
                          const done = !!edits?.applied(s);
                          const skip = skipped.has(key);
                          return (
                            <div key={key} className={`rounded-lg border bg-white p-2 dark:bg-slate-900 ${done ? 'border-green-300 dark:border-green-800' : 'border-gray-200 dark:border-slate-700'}`}>
                              <div className="mb-1 flex items-center gap-1 text-[11px] text-gray-500"><MapPin size={11} /> {s.place ?? t('studio.planWhere', { u: unit, i: s.index + 1, h: s.heading ? ` › ${s.heading}` : '', n: s.para })}</div>
                              {s.reason && <div className="mb-1 text-xs font-semibold">{s.reason}</div>}
                              <div className="text-[10px] uppercase tracking-wide text-gray-400">{t('studio.editBefore')}</div>
                              <div dir="auto" className="mb-1 line-clamp-4 whitespace-pre-wrap rounded bg-red-50/60 p-1.5 text-[11px] text-gray-600 dark:bg-red-900/10 dark:text-slate-400">{s.before}</div>
                              <div className="text-[10px] uppercase tracking-wide text-gray-400">{t('studio.editAfter')}</div>
                              <div dir="auto" className="whitespace-pre-wrap rounded bg-green-50 p-1.5 text-xs text-gray-800 dark:bg-green-900/20 dark:text-slate-100">{s.after}</div>
                              {edits && (
                                <div className="mt-2 flex justify-end gap-2">
                                  {done ? <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-green-700"><CheckCircle2 size={12} /> {t('studio.editDone')}</span>
                                    : skip ? <button type="button" onClick={() => setSkipped((cur) => { const n = new Set(cur); n.delete(key); return n; })} className="text-[11px] text-gray-500 underline">{t('studio.editSkipped')}</button>
                                      : (
                                        <>
                                          <button type="button" disabled={!!applying} onClick={() => setSkipped((cur) => new Set(cur).add(key))}
                                            className="inline-flex items-center gap-1 rounded-lg border border-gray-300 px-3 py-1 text-[11px] font-semibold text-gray-600 hover:bg-gray-50 disabled:opacity-50 dark:border-slate-600 dark:text-slate-300"><SkipForward size={12} /> {t('studio.editSkip')}</button>
                                          <button type="button" disabled={disabled || !!applying} onClick={() => void applyCards([key], [s])}
                                            className="inline-flex items-center gap-1 rounded-lg bg-digitalcoop-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-digitalcoop-700 disabled:opacity-50">
                                            {applying === key ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />} {t('studio.editAccept')}
                                          </button>
                                        </>
                                      )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    );
                  }
                  const pl = m.role === 'AI' ? decodeImagePlan(m.content) : null;
                  if (!pl) return (
                    <>
                      <div className="whitespace-pre-wrap break-words">{m.content}</div>
                      {edits && isReview(m) && (
                        <button type="button" disabled={disabled || busy || !!editFor || !usage.aiReady || editNeed(m) > usage.aiLeftRp} onClick={() => void requestEdits(m)}
                          title={editNeed(m) > usage.aiLeftRp ? t('studio.tokNotEnough', { n: formatTokens(editNeed(m)) }) : t('studio.editHint')}
                          className="mt-2 inline-flex items-center gap-1 rounded-lg bg-digitalcoop-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-digitalcoop-700 disabled:opacity-50">
                          {editFor === m.id ? <Loader2 size={12} className="animate-spin" /> : <PencilLine size={12} />} {t('studio.editRun')} · {t('studio.tokNeed', { n: formatTokens(editNeed(m)) })}
                        </button>
                      )}
                    </>
                  );
                  return (
                    <div className="space-y-2">
                      {pl.intro && <p className="whitespace-pre-wrap">{pl.intro}</p>}
                      {pl.items.map((s, k) => {
                        const key = `${m.id}:${k}`;
                        const cost = images?.cost(s) ?? 0;
                        const done = made.has(key);
                        return (
                          <div key={key} className="rounded-lg border border-gray-200 bg-white p-2 dark:border-slate-700 dark:bg-slate-900">
                            <div className="mb-1 flex flex-wrap items-center gap-2 text-[11px]">
                              <span className="inline-flex items-center gap-1 rounded-full bg-digitalcoop-50 px-2 py-0.5 font-semibold text-digitalcoop-800 dark:bg-digitalcoop-900/30 dark:text-digitalcoop-300">
                                {s.kind === 'ILLUSTRATION' ? <ImagePlus size={11} /> : <BarChart3 size={11} />} {s.kind === 'ILLUSTRATION' ? t('studio.planKindIllus') : t('studio.planKindInfo')}
                              </span>
                              <span className="inline-flex items-center gap-1 text-gray-500"><MapPin size={11} /> {t('studio.planWhere', { u: unit, i: s.index + 1, h: s.heading ? ` › ${s.heading}` : '', n: s.para })}</span>
                            </div>
                            <div className="text-xs font-semibold">{s.caption}</div>
                            <div className="text-[11px] italic text-gray-500">"{s.anchor}"</div>
                            <div className="mt-1 text-xs">{s.brief}</div>
                            {s.reason && <div className="mt-1 text-[11px] text-gray-500">{s.reason}</div>}
                            {images && (
                              <div className="mt-2 flex justify-end">
                                {done
                                  ? <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-green-700"><CheckCircle2 size={12} /> {t('studio.planDone')}</span>
                                  : (
                                    <button type="button" disabled={disabled || images.busy || !!making || !images.ready(s) || cost > usage.aiLeftRp} onClick={() => void makeCard(key, s)}
                                      title={cost > usage.aiLeftRp ? t('studio.tokNotEnough', { n: formatTokens(cost) }) : undefined}
                                      className="inline-flex items-center gap-1 rounded-lg bg-digitalcoop-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-digitalcoop-700 disabled:opacity-50">
                                      {making === key ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />} {t('studio.planMake')} · {t('studio.tokNeed', { n: formatTokens(cost) })}
                                    </button>
                                  )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
                {m.role === 'AI' && !decodeAskFailure(m.content) && (
                  <div className="mt-2 flex items-center justify-between gap-3 text-[11px] text-gray-500">
                    <span>{t('studio.askCost', { a: `${formatTokens(m.costRp)} ${t('studio.tokens')}` })}</span>
                    <button type="button" className="flex items-center gap-1 hover:text-digitalcoop-700" onClick={() => { void navigator.clipboard.writeText(chatPlainText(m.content, isEbook ? 'Bab' : 'Sesi')); toast.success(t('studio.askCopied')); }}><Copy size={12} /> {t('studio.askCopy')}</button>
                  </div>
                )}
              </div>
              {m.role === 'USER' && <User size={18} className="mt-1 shrink-0 text-gray-400" />}
            </div>
          ))}
          {busy && <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 size={14} className="animate-spin" /> {busyMode === 'FREE' ? t('studio.askThinking') : busyMode === 'ALL' ? t('studio.askReadingAll') : t('studio.askReading')}</div>}
          {editFor && <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 size={14} className="animate-spin" /> {t('studio.editWorking')}</div>}
          {srcBusy && <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 size={14} className="animate-spin" /> {t('studio.srcWorking')}</div>}
          {planBusy && <div className="flex items-center gap-2 text-sm text-gray-500"><Loader2 size={14} className="animate-spin" /> {t('studio.planReading')}</div>}
          <div ref={endRef} />
        </div>
        <div className="space-y-2 border-t border-gray-100 p-3 dark:border-slate-800">
          <textarea className={input} rows={3} value={q} onChange={(e) => setQ(e.target.value)} maxLength={4000} disabled={busy || disabled}
            placeholder={mode === 'FREE' ? t('studio.askPhFree') : t('studio.askPhReview')}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!busy) void send(); } }} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`text-[11px] ${needTok > usage.aiLeftRp ? 'font-semibold text-red-600' : 'text-gray-500'}`}>{t('studio.askBalance', { a: formatTokens(usage.aiLeftRp) })} · {t('studio.tokNeed', { n: formatTokens(needTok) })} · Ctrl+Enter</span>
            <button type="button" disabled={busy || disabled || !usage.aiReady || needTok > usage.aiLeftRp} onClick={() => void send()}
              className="flex items-center gap-2 rounded-lg bg-digitalcoop-600 px-4 py-2 text-sm font-semibold text-white hover:bg-digitalcoop-700 disabled:opacity-50">
              {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} {t('studio.askSend')}
            </button>
          </div>
          {!usage.aiReady && <p className="text-xs text-gray-500">{t('studio.aiOffHint')}</p>}
        </div>
      </div>

      <div className="space-y-3">
        {edits && srcCount > 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-900/20">
            <div className="mb-1 flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200"><BookMarked size={15} /> {t('studio.srcBar', { n: srcCount })}</div>
            <p className="mb-2 text-[11px] text-amber-900/80 dark:text-amber-200/80">{t('studio.srcHint')}</p>
            <button type="button" disabled={disabled || busy || srcBusy || !!editFor || !usage.aiReady || srcNeed > usage.aiLeftRp} onClick={() => void resolveSources()}
              title={srcNeed > usage.aiLeftRp ? t('studio.tokNotEnough', { n: formatTokens(srcNeed) }) : undefined}
              className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50">
              {srcBusy ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />} {t('studio.srcFix')} · {t('studio.tokNeed', { n: formatTokens(srcNeed) })}
            </button>
          </div>
        )}
        <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 text-sm font-bold dark:text-white">{t('studio.askWhat')}</div>
          {(['FREE', 'ITEM', 'ALL'] as AskMode[]).map((m) => (
            <label key={m} className="mb-1 flex cursor-pointer items-start gap-2 rounded-lg p-2 text-sm hover:bg-gray-50 dark:hover:bg-slate-800">
              <input type="radio" name="ask-mode" className="mt-1" checked={mode === m} onChange={() => setMode(m)} />
              <span>
                <span className="font-semibold dark:text-white">{m === 'FREE' ? t('studio.askModeFree') : m === 'ITEM' ? t('studio.askModeItem', { u: unit }) : t('studio.askModeAll')}</span>
                <span className="block text-xs text-gray-500">{m === 'FREE' ? t('studio.askModeFreeHint') : m === 'ITEM' ? t('studio.askModeItemHint') : t('studio.askModeAllHint')}</span>
              </span>
            </label>
          ))}
          {mode === 'ALL' && (
            <div className="mt-1 rounded-lg border border-gray-200 p-2 text-xs dark:border-slate-700">
              <div className="mb-1 font-semibold dark:text-white">{t('studio.askAllQuality')}</div>
              {(['BEST', 'SAVER'] as AiQuality[]).map((v) => (
                <label key={v} className="flex cursor-pointer items-center gap-2 py-0.5 dark:text-slate-300">
                  <input type="radio" name="ask-all-quality" checked={allQuality === v} onChange={() => setAllQuality(v)} />
                  {v === 'BEST' ? t('studio.askAllBest') : t('studio.askAllSaver')}
                </label>
              ))}
              <p className="mt-1 text-[11px] text-gray-500">{t('studio.askAllHow')}</p>
            </div>
          )}
          {mode === 'ITEM' && (
            <select className={`${input} mt-1`} value={index} onChange={(e) => setIndex(Number(e.target.value))}>
              {itemTitles.map((x, i) => <option key={i} value={i}>{unit} {i + 1}: {x || '…'}</option>)}
            </select>
          )}
          {mode === 'ITEM' && tidy && (() => {
            const n = tidy.need(index);
            const ok = tidy.ok(index);
            return (
              <div className="mt-3 rounded-lg border border-digitalcoop-200 bg-digitalcoop-50 p-3 dark:border-digitalcoop-900 dark:bg-digitalcoop-900/20">
                <div className="text-xs font-bold text-digitalcoop-800 dark:text-digitalcoop-300">{t('studio.tidyQuick')}</div>
                <p className="mb-2 text-[11px] text-gray-600 dark:text-slate-300">{t('studio.tidyQuickHint', { u: unit })}</p>
                <button type="button" disabled={disabled || tidy.off || !ok || n > usage.aiLeftRp} onClick={() => tidy.run(index)}
                  title={!ok ? t('studio.tidyTooShort') : n > usage.aiLeftRp ? t('studio.tokNotEnough', { n: formatTokens(n) }) : undefined}
                  className="inline-flex items-center gap-1 rounded-lg bg-digitalcoop-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-digitalcoop-700 disabled:opacity-50">
                  {tidy.busy === index ? <Loader2 size={12} className="animate-spin" /> : <Wand2 size={12} />} {t('studio.tidyThis', { u: unit, i: index + 1 })} {ok && `· ${t('studio.tokNeed', { n: formatTokens(n) })}`}
                </button>
              </div>
            );
          })()}
        </div>
        {images && (
          <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-1 flex items-center gap-2 text-sm font-bold dark:text-white"><ImagePlus size={15} className="text-digitalcoop-600" /> {t('studio.planTitle')}</div>
            <p className="mb-2 text-[11px] text-gray-500">{t('studio.planHint')}</p>
            {mode === 'FREE' && (
              <select className={`${input} mb-2`} value={index} onChange={(e) => setIndex(Number(e.target.value))}>
                {itemTitles.map((x, i) => <option key={i} value={i}>{unit} {i + 1}: {x || '…'}</option>)}
              </select>
            )}
            <button type="button" disabled={disabled || busy || planBusy || !usage.aiReady || !itemTitles.length || planNeed > usage.aiLeftRp} onClick={() => void plan()}
              className="inline-flex w-full items-center justify-center gap-1 rounded-lg bg-digitalcoop-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-digitalcoop-700 disabled:opacity-50">
              {planBusy ? <Loader2 size={12} className="animate-spin" /> : <ImagePlus size={12} />} {mode === 'ALL' ? t('studio.planAll') : t('studio.planItem', { u: unit, i: index + 1 })} · {t('studio.tokNeed', { n: formatTokens(planNeed) })}
            </button>
          </div>
        )}
        <div className="rounded-xl border border-gray-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="mb-2 text-sm font-bold dark:text-white">{t('studio.askExamples')}</div>
          <div className="space-y-1">
            {presets.map((x) => (
              <button key={x} type="button" onClick={() => setQ(x)} className="block w-full rounded-lg border border-gray-200 px-2 py-1.5 text-start text-xs text-gray-700 hover:border-digitalcoop-400 dark:border-slate-700 dark:text-slate-300">{x}</button>
            ))}
          </div>
          <p className="mt-3 text-[11px] text-gray-500">{t('studio.askNote')}</p>
        </div>
      </div>
    </div>
  );
};

export default StudioAsk;
