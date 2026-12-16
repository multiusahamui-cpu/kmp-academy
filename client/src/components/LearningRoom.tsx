import React, { useState, useEffect, useCallback } from 'react';
import { Review, Certificate } from '../types';
import { ArrowLeft, PlayCircle, CheckCircle, FileText, Star, Send, Loader2, Award, AlignLeft, ExternalLink, Copy, Check } from 'lucide-react';
import { reviewApi } from '../services/api';
import { courseAuthoringApi } from '../services/courses';
import { LearningDetail, LearningModule, findCertificateForCourse, learningApi } from '../services/learning';
import { apiMessage } from '../services/payments';
import CertificateTemplate from './CertificateTemplate';
import ExamRoom from '../views/student/ExamRoom';
import { COURSE_IMG_LINE } from '@shared/studio';
import { codeLang, splitCode } from '@shared/studio-code';
import { useT } from '../i18n';

interface ApiReview {
  id: string;
  user?: { id: string; name?: string } | null;
  rating: number;
  comment: string;
  createdAt: string;
  reply?: string | null;
}

interface LearningRoomProps {
  courseId: string;
  onBack: () => void;
}

interface ModuleContent { type: 'VIDEO' | 'PDF' | 'TEXT'; text?: string; url?: string; images?: Record<string, string> }

/** Isi modul teks: baris `![keterangan](kmpimg:<kunci>)` menjadi gambar (dari Content Studio), sisanya teks biasa. */
/** Blok kode di materi teks: monospace, label bahasa, dan tombol Salin. */
const CodeBlock: React.FC<{ lang: string; body: string }> = ({ lang, body }) => {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(body);
    } catch {
      // Cadangan untuk peramban yang menolak clipboard API (mis. bukan HTTPS).
      const ta = document.createElement('textarea');
      ta.value = body; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div dir="ltr" className="overflow-hidden rounded-lg border border-gray-700 bg-gray-950">
      <div className="flex items-center justify-between border-b border-gray-800 px-3 py-1.5">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{codeLang(lang).label}</span>
        <button type="button" onClick={() => void copy()} className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold text-gray-300 hover:bg-gray-800">
          {copied ? <><Check size={12} className="text-green-400" /> {t('learn.copied')}</> : <><Copy size={12} /> {t('learn.copy')}</>}
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-[13px] leading-relaxed text-gray-100"><code>{body}</code></pre>
    </div>
  );
};

type TextChunk = string | { img: string; caption: string } | { lang: string; body: string };

const TextModule: React.FC<{ text: string; images: Record<string, string> }> = ({ text, images }) => {
  const chunks: TextChunk[] = [];
  for (const seg of splitCode(text)) {
    if (seg.code) { chunks.push({ lang: seg.lang, body: seg.body }); continue; }
    let buf: string[] = [];
    for (const line of seg.text.split('\n')) {
      const m = COURSE_IMG_LINE.exec(line.trim());
      if (m && images[m[2]]) { if (buf.length) chunks.push(buf.join('\n')); buf = []; chunks.push({ img: images[m[2]], caption: m[1] }); }
      else buf.push(m ? `[Gambar: ${m[1]}]` : line);
    }
    if (buf.join('').trim()) chunks.push(buf.join('\n'));
  }
  return (
    <div className="max-w-3xl space-y-4">
      {chunks.map((c, i) => (typeof c === 'string'
        ? <p key={i} dir="auto" className="whitespace-pre-line text-sm leading-relaxed text-gray-200">{c.trim()}</p>
        : 'body' in c ? <CodeBlock key={i} lang={c.lang} body={c.body} />
        : <figure key={i} className="rounded-lg bg-white p-2"><img src={c.img} alt={c.caption} className="mx-auto max-h-[60vh] w-auto" loading="lazy" />{c.caption && <figcaption className="mt-1 text-center text-xs text-gray-600">{c.caption}</figcaption>}</figure>))}
    </div>
  );
};

const LearningRoom: React.FC<LearningRoomProps> = ({ courseId, onBack }) => {
  const t = useT();
  const [detail, setDetail] = useState<LearningDetail | null>(null);
  const [loadError, setLoadError] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const [content, setContent] = useState<ModuleContent | null>(null);
  const [contentError, setContentError] = useState('');
  const [contentLoading, setContentLoading] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [notice, setNotice] = useState('');
  const [showExam, setShowExam] = useState(false);
  const [certView, setCertView] = useState<Certificate | null>(null);

  const [activeTab, setActiveTab] = useState<'DESCRIPTION' | 'REVIEWS'>('DESCRIPTION');
  const [courseReviews, setCourseReviews] = useState<Review[]>([]);
  const [isLoadingReviews, setIsLoadingReviews] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [reviewMessage, setReviewMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [newRating, setNewRating] = useState(5);
  const [newComment, setNewComment] = useState('');
  const [hasReviewed, setHasReviewed] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = (await learningApi.detail(courseId)).data.data as LearningDetail;
      setDetail(d);
      setLoadError('');
      setActiveId((cur) => cur ?? (d.modules.find((m) => !m.isCompleted) ?? d.modules[0])?.id ?? null);
    } catch (err) {
      setLoadError(apiMessage(err, t('learn.loadFail')));
    }
  }, [courseId, t]);

  useEffect(() => { void load(); }, [load]);

  // Isi modul yang sedang dibuka.
  useEffect(() => {
    if (!activeId) return;
    let cancelled = false;
    setContent(null); setContentError(''); setContentLoading(true);
    courseAuthoringApi.moduleContent(courseId, activeId)
      .then((res) => { if (!cancelled) setContent(res.data.data as ModuleContent); })
      .catch((err) => { if (!cancelled) setContentError(apiMessage(err, t('learn.contentFail'))); })
      .finally(() => { if (!cancelled) setContentLoading(false); });
    return () => { cancelled = true; };
  }, [courseId, activeId, t]);

  const fetchReviews = useCallback(async () => {
    setIsLoadingReviews(true);
    try {
      const res = await reviewApi.getByCourse(courseId);
      setCourseReviews(res.data.data.map((r: ApiReview) => ({
        id: r.id,
        courseId,
        userId: r.user?.id,
        userName: r.user?.name || 'Anonymous',
        rating: r.rating,
        comment: r.comment,
        createdAt: new Date(r.createdAt).toLocaleDateString('id-ID'),
        reply: r.reply ? { instructorName: 'Instructor', comment: r.reply, repliedAt: '' } : undefined,
      })));
    } catch (err) {
      console.error('Failed to fetch reviews', err);
    } finally {
      setIsLoadingReviews(false);
    }
  }, [courseId]);

  useEffect(() => { if (activeTab === 'REVIEWS') void fetchReviews(); }, [activeTab, fetchReviews]);

  const openCertificate = async () => {
    try {
      const cert = await findCertificateForCourse(courseId);
      if (cert) setCertView(cert); else setNotice(t('learn.certUnavailable'));
    } catch (err) { setNotice(apiMessage(err, t('learn.certFail'))); }
  };

  const markComplete = async (mod: LearningModule) => {
    if (mod.isCompleted || completing) return;
    setCompleting(true); setNotice('');
    try {
      const r = (await learningApi.completeModule(courseId, mod.id)).data.data as { progress: number; completedModules: number; certificate: { created: boolean } | null };
      setDetail((d) => d && {
        ...d,
        progress: r.progress,
        completedModules: r.completedModules,
        modules: d.modules.map((m) => (m.id === mod.id ? { ...m, isCompleted: true } : m)),
      });
      if (r.certificate?.created) setNotice(t('learn.certIssued'));
      else if (r.progress === 100) setNotice(t('learn.allDone'));
      await load();
    } catch (err) {
      setNotice(apiMessage(err, t('learn.progressFail')));
    } finally {
      setCompleting(false);
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true); setReviewMessage(null);
    try {
      await reviewApi.create(courseId, { rating: newRating, comment: newComment });
      setHasReviewed(true);
      setReviewMessage({ ok: true, text: t('learn.reviewThanks') });
      void fetchReviews();
      setNewComment('');
    } catch (err) {
      setReviewMessage({ ok: false, text: apiMessage(err, t('learn.reviewFail')) });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (showExam) return <ExamRoom courseId={courseId} onExit={() => { setShowExam(false); void load(); }} />;

  if (loadError) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-gray-900 text-white">
        <p>{loadError}</p>
        <button onClick={onBack} className="rounded bg-digitalcoop-600 px-4 py-2 text-sm font-bold">{t('common.back')}</button>
      </div>
    );
  }
  if (!detail) return <div className="flex h-screen items-center justify-center bg-gray-900 text-white"><Loader2 className="animate-spin" /></div>;

  const modules = detail.modules;
  const activeIdx = Math.max(0, modules.findIndex((m) => m.id === activeId));
  const active = modules[activeIdx];
  const next = modules[activeIdx + 1];
  const { exam, certificate } = detail;

  return (
    <div className="flex flex-col h-screen bg-gray-900 text-white overflow-hidden">
      {certView && <CertificateTemplate data={certView} onClose={() => setCertView(null)} />}

      <div className="h-16 bg-gray-800 border-b border-gray-700 flex items-center px-4 justify-between shrink-0">
        <div className="flex items-center gap-4">
          <button onClick={onBack} className="p-2 hover:bg-gray-700 rounded-full transition text-gray-400 hover:text-white"><ArrowLeft size={20} /></button>
          <div>
            <h1 className="font-bold text-sm md:text-base line-clamp-1">{detail.course.title}</h1>
            <div className="flex items-center gap-2 text-xs text-gray-400">
              <span className="flex items-center"><PlayCircle size={12} className="mr-1" /> {modules.length ? activeIdx + 1 : 0} / {modules.length}</span>
              <span>•</span>
              <span>{detail.course.instructorName}</span>
            </div>
          </div>
        </div>
        <div className="hidden md:flex flex-col items-end">
          <span className="text-xs text-gray-400 mb-1">{t('learn.progressLabel', { n: detail.progress })}</span>
          <div className="w-40 h-1.5 bg-gray-700 rounded-full"><div className="h-1.5 bg-green-500 rounded-full transition-all" style={{ width: `${detail.progress}%` }} /></div>
        </div>
      </div>

      <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
        <div className="flex-1 flex flex-col bg-black relative overflow-y-auto">
          {!active ? (
            <div className="p-12 text-center text-gray-400">{t('learn.noMaterial')}</div>
          ) : (
            <div className="bg-black">
              {contentLoading && <div className="aspect-video flex items-center justify-center"><Loader2 className="animate-spin text-gray-400" /></div>}
              {contentError && <div className="aspect-video flex items-center justify-center p-6 text-center text-sm text-red-400">{contentError}</div>}
              {content?.type === 'VIDEO' && content.url && (
                <video key={active.id} src={content.url} controls controlsList="nodownload" className="w-full aspect-video bg-black" onEnded={() => void markComplete(active)} />
              )}
              {content?.type === 'PDF' && content.url && (
                <div>
                  <iframe key={active.id} src={content.url} title={active.title} className="w-full h-[70vh] bg-white" />
                  <a href={content.url} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-1 bg-gray-800 py-2 text-xs text-digitalcoop-400 hover:underline"><ExternalLink size={12} /> {t('learn.openNewTab')}</a>
                </div>
              )}
              {content?.type === 'TEXT' && (
                <div className="min-h-[40vh] bg-gray-900 p-6 md:p-8"><TextModule text={content.text ?? ''} images={content.images ?? {}} /></div>
              )}
            </div>
          )}

          <div className="p-6 md:p-8 bg-gray-900 flex-1">
            {active && (
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-gray-800 pb-4">
                <h2 className="text-lg font-bold">{active.title}</h2>
                <div className="flex gap-2">
                  {!active.isCompleted ? (
                    <button disabled={completing} onClick={() => void markComplete(active)} className="flex items-center gap-2 rounded bg-green-600 px-4 py-2 text-sm font-bold hover:bg-green-700 disabled:opacity-50">
                      {completing ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />} {t('learn.markDone')}
                    </button>
                  ) : (
                    <span className="flex items-center gap-1 text-sm font-bold text-green-400"><CheckCircle size={16} /> {t('learn.done')}</span>
                  )}
                  {next && <button onClick={() => setActiveId(next.id)} className="rounded border border-gray-600 px-4 py-2 text-sm font-medium hover:bg-gray-800">{t('learn.nextModule')}</button>}
                </div>
              </div>
            )}
            {notice && (
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-green-700 bg-green-900/30 p-3 text-sm text-green-200">
                <span>{notice}</span>
                {certificate && <button onClick={() => void openCertificate()} className="font-bold text-green-300 underline">{t('learn.viewCert')}</button>}
              </div>
            )}

            <div className="flex gap-6 border-b border-gray-700 mb-6">
              {([['DESCRIPTION', t('learn.tabDescription')], ['REVIEWS', t('learn.tabReviews')]] as const).map(([id, label]) => (
                <button key={id} onClick={() => setActiveTab(id)} className={`pb-3 border-b-2 font-bold text-sm transition ${activeTab === id ? 'border-digitalcoop-500 text-digitalcoop-400' : 'border-transparent text-gray-400 hover:border-gray-600'}`}>{label}</button>
              ))}
            </div>

            {activeTab === 'DESCRIPTION' && (
              <div className="max-w-3xl space-y-6">
                {active?.description && <div><h3 className="mb-2 font-bold">{t('learn.aboutModule')}</h3><p className="whitespace-pre-line text-sm leading-relaxed text-gray-400">{active.description}</p></div>}
                {detail.course.description && <div><h3 className="mb-2 font-bold">{t('learn.aboutCourse')}</h3><p className="whitespace-pre-line text-sm leading-relaxed text-gray-400">{detail.course.description}</p></div>}
              </div>
            )}

            {activeTab === 'REVIEWS' && (
              <div className="max-w-2xl">
                {!hasReviewed && (
                  <div className="bg-gray-800 p-4 rounded-lg mb-8 border border-gray-700">
                    <h3 className="font-bold text-sm mb-3">{t('learn.writeReview')}</h3>
                    <form onSubmit={handleSubmitReview}>
                      <div className="flex items-center gap-2 mb-3">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button type="button" key={star} onClick={() => setNewRating(star)} className={`transition ${star <= newRating ? 'text-yellow-400' : 'text-gray-600'}`}><Star size={24} fill="currentColor" /></button>
                        ))}
                        <span className="ml-2 text-sm text-gray-400">{newRating === 5 ? t('learn.ratingVerySatisfied') : newRating === 4 ? t('learn.ratingSatisfied') : t('learn.ratingOk')}</span>
                      </div>
                      <textarea className="w-full bg-gray-900 border border-gray-700 rounded p-3 text-sm text-white focus:ring-1 focus:ring-digitalcoop-500 outline-none mb-3" rows={3}
                        placeholder={t('learn.reviewPlaceholder')} value={newComment} onChange={(e) => setNewComment(e.target.value)} required />
                      <button type="submit" disabled={isSubmitting} className="px-4 py-2 bg-digitalcoop-600 text-white rounded font-bold text-sm hover:bg-digitalcoop-700 flex items-center disabled:opacity-50">
                        {isSubmitting ? <Loader2 size={14} className="mr-2 animate-spin" /> : <Send size={14} className="mr-2" />} {t('learn.sendReview')}
                      </button>
                    </form>
                  </div>
                )}
                {reviewMessage && <p className={`mb-4 text-sm ${reviewMessage.ok ? 'text-green-400' : 'text-red-400'}`}>{reviewMessage.text}</p>}
                {isLoadingReviews ? (
                  <div className="text-center py-8 text-gray-500"><Loader2 size={24} className="animate-spin mx-auto mb-2" /> {t('learn.loadingReviews')}</div>
                ) : (
                  <div className="space-y-6">
                    {courseReviews.length === 0 ? <p className="text-gray-500 text-sm">{t('learn.noReviews')}</p> : courseReviews.map((rev) => (
                      <div key={rev.id} className="border-b border-gray-800 pb-6 last:border-0">
                        <div className="flex items-start gap-3 mb-2">
                          <div className="w-8 h-8 rounded-full bg-gray-700 flex items-center justify-center font-bold text-xs text-gray-300">{rev.userName.charAt(0)}</div>
                          <div>
                            <p className="font-bold text-sm text-white">{rev.userName}</p>
                            <div className="flex items-center gap-2">
                              <div className="flex text-yellow-500">{[...Array(5)].map((_, i) => <Star key={i} size={10} fill={i < rev.rating ? 'currentColor' : 'none'} />)}</div>
                              <span className="text-[10px] text-gray-500">{rev.createdAt}</span>
                            </div>
                          </div>
                        </div>
                        <p className="text-sm text-gray-300 leading-relaxed ml-11">{rev.comment}</p>
                        {rev.reply && (
                          <div className="ml-11 mt-3 bg-gray-800/50 p-3 rounded border-l-2 border-digitalcoop-500">
                            <p className="text-xs font-bold text-digitalcoop-400 mb-1">{t('learn.instructorReply')}</p>
                            <p className="text-xs text-gray-400">{rev.reply.comment}</p>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="w-full md:w-80 bg-gray-800 border-l border-gray-700 flex flex-col shrink-0 h-1/2 md:h-auto">
          <div className="p-4 border-b border-gray-700 bg-gray-800 sticky top-0 z-10">
            <h3 className="font-bold text-sm">{t('learn.courseContent')}</h3>
            <p className="text-xs text-gray-400">{t('learn.modulesDone', { done: detail.completedModules, total: detail.totalModules })}</p>
          </div>
          <div className="flex-1 overflow-y-auto">
            {modules.map((mod, idx) => (
              <div key={mod.id} onClick={() => setActiveId(mod.id)} className={`p-4 border-b border-gray-700/50 cursor-pointer hover:bg-gray-700/50 transition flex gap-3 ${activeIdx === idx ? 'bg-gray-700/80' : ''}`}>
                <div className="mt-1">
                  {mod.isCompleted ? <CheckCircle size={16} className="text-green-500" /> : <div className={`w-4 h-4 rounded-full border-2 ${activeIdx === idx ? 'border-digitalcoop-400' : 'border-gray-500'}`} />}
                </div>
                <div>
                  <h4 className={`text-sm font-medium mb-1 ${activeIdx === idx ? 'text-white' : 'text-gray-400'}`}>{idx + 1}. {mod.title}</h4>
                  <div className="flex items-center gap-2 text-xs text-gray-500">
                    {mod.type === 'VIDEO' ? <PlayCircle size={10} /> : mod.type === 'PDF' ? <FileText size={10} /> : <AlignLeft size={10} />}
                    <span className="px-1.5 py-0.5 bg-gray-700 rounded text-[10px]">{t(`learn.kind${mod.type}`)}</span>
                  </div>
                </div>
              </div>
            ))}
          </div>

          {(exam.enabled || certificate) && (
            <div className="border-t border-gray-700 bg-gray-800 p-4 space-y-3">
              {exam.enabled && (
                <div>
                  <h4 className="flex items-center gap-2 text-sm font-bold"><Award size={16} className="text-yellow-400" /> {t('learn.finalExam')}</h4>
                  <p className="mt-1 text-xs text-gray-400">
                    {t('learn.examMeta', { q: exam.questionCount, min: exam.durationMinutes, pass: exam.passingGrade, used: exam.attemptsUsed, max: exam.maxAttempts })}
                  </p>
                  {exam.passed ? (
                    <p className="mt-2 text-xs font-bold text-green-400">{t('learn.passedWord')}{exam.bestScore !== null ? t('exam.bestScoreSuffix', { score: exam.bestScore }) : ''}</p>
                  ) : exam.eligible ? (
                    <button onClick={() => setShowExam(true)} className="mt-2 w-full rounded bg-green-600 py-2 text-sm font-bold hover:bg-green-700">{exam.hasOpenAttempt ? t('exam.continueExam') : t('exam.startExam')}</button>
                  ) : (
                    <p className="mt-2 text-xs text-amber-300">{exam.reason}</p>
                  )}
                </div>
              )}
              {certificate && <button onClick={() => void openCertificate()} className="w-full rounded border border-digitalcoop-500 py-2 text-sm font-bold text-digitalcoop-300 hover:bg-digitalcoop-900/30">{t('learn.viewCert')}</button>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default LearningRoom;
