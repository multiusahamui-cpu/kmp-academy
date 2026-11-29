import React, { useState } from "react";
import { Crown, Lock, Network, ShieldAlert } from "lucide-react";
import { nodeProgramApi, type NodeTreeOverview } from "../../services/nodeProgram";
import { Card, StateBox, useAsync, dateTimeId } from "../../components/ReportBits";
import { toast } from "../../services/toast";
import { useI18n } from "../../i18n";

const CONFIRM_PHRASE = "TETAPKAN ROOT";

export default function NodeTreeManager() {
  const { t } = useI18n();
  const { data, loading, error, reload } = useAsync<NodeTreeOverview>(async () => (await nodeProgramApi.superTreeOverview()).data.data, []);
  const [userId, setUserId] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const r = await nodeProgramApi.superSetTreeRoot(userId);
      toast.success(r.data.message);
      setConfirm("");
      await reload();
    } catch (e: any) {
      toast.error(e?.response?.data?.message ?? t("ntree.setFail"));
    } finally { setBusy(false); }
  };

  const stats = data?.stats;
  const ready = Boolean(userId) && confirm.trim() === CONFIRM_PHRASE && !busy;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <span className="grid place-items-center w-11 h-11 rounded-xl bg-digitalcoop-gradient text-white shadow-digitalcoop"><Network size={20} /></span>
        <div>
          <h1 className="font-sans text-2xl font-bold text-gray-900 dark:text-white">{t("ntree.title")}</h1>
          <p className="text-sm text-gray-500 dark:text-slate-400">{t("ntree.sub")}</p>
        </div>
      </div>

      <StateBox loading={loading} error={error} onRetry={reload} rows={3}>
        {data && (
          <>
            <Card title={t("ntree.rootCard")} right={data.locked && <span className="chip bg-digitalcoop-100 text-digitalcoop-800 dark:bg-digitalcoop-900/40 dark:text-digitalcoop-200"><Lock size={12} /> LOCKED</span>}>
              {data.root ? (
                <div className="space-y-4">
                  <div className="flex items-center gap-3">
                    <span className="grid place-items-center w-10 h-10 rounded-full bg-gold-100 text-gold-700 dark:bg-gold-900/30 dark:text-gold-200"><Crown size={18} /></span>
                    <div className="min-w-0">
                      <p className="font-bold text-gray-900 dark:text-white truncate">{data.root.name}</p>
                      <p className="text-xs text-gray-500 dark:text-slate-400 truncate">{data.root.email ?? data.root.userId}</p>
                    </div>
                  </div>
                  <p className="text-xs text-gray-500 dark:text-slate-400">
                    {t("ntree.placedAt")}: {dateTimeId(data.root.placedAt)}{data.root.placedByName ? ` • ${t("ntree.placedBy")}: ${data.root.placedByName}` : ""}
                  </p>
                  {data.root.referralCode && (
                    <p className="text-sm text-gray-700 dark:text-slate-300">{t("ntree.rootCode")}: <code className="font-mono font-bold">{data.root.referralCode}</code></p>
                  )}
                  <p className="flex items-start gap-2 text-xs text-gray-500 dark:text-slate-400"><Lock size={14} className="mt-0.5 shrink-0" /> {t("ntree.lockedNote")}</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-start gap-3 rounded-xl border border-gold-300 bg-gold-50 p-4 text-sm text-gold-800 dark:border-gold-900 dark:bg-gold-900/20 dark:text-gold-200">
                    <ShieldAlert size={18} className="mt-0.5 shrink-0" /><p>{t("ntree.noRoot")}</p>
                  </div>
                  {data.candidates.length === 0 ? (
                    <p className="text-sm text-gray-500 dark:text-slate-400">{t("ntree.noCandidates")}</p>
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block">
                        <span className="text-sm font-medium text-gray-700 dark:text-slate-300">{t("ntree.pick")}</span>
                        <select value={userId} onChange={(e) => setUserId(e.target.value)}
                          className="mt-1 w-full rounded-xl border border-gray-200 bg-white p-2.5 text-sm focus:border-digitalcoop-400 dark:border-slate-700 dark:bg-slate-800">
                          <option value="">{t("ntree.pickPh")}</option>
                          {data.candidates.map((c) => <option key={c.id} value={c.id}>{c.name}{c.email ? ` (${c.email})` : ""}</option>)}
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-sm font-medium text-gray-700 dark:text-slate-300">{t("ntree.confirmLabel", { phrase: CONFIRM_PHRASE })}</span>
                        <input value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={CONFIRM_PHRASE} autoComplete="off"
                          className="mt-1 w-full rounded-xl border border-gray-200 bg-white p-2.5 font-mono text-sm focus:border-digitalcoop-400 dark:border-slate-700 dark:bg-slate-800" />
                      </label>
                    </div>
                  )}
                  <p className="text-xs text-red-600 dark:text-red-400">{t("ntree.warn")}</p>
                  <button onClick={() => void submit()} disabled={!ready} className="btn-primary text-sm disabled:opacity-50">
                    <Crown size={16} /> {t("ntree.submit")}
                  </button>
                </div>
              )}
            </Card>

            {stats && (
              <Card title={t("ntree.title")} right={<span className="text-xs text-gray-400">{t("ntree.placementNote")}</span>}>
                <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
                  <Metric label={t("ntree.stMembers")} value={String(stats.members)} />
                  <Metric label={t("ntree.stLeft")} value={stats.hasLeftChild ? t("ntree.filled") : t("ntree.empty")} />
                  <Metric label={t("ntree.stRight")} value={stats.hasRightChild ? t("ntree.filled") : t("ntree.empty")} />
                  <Metric label={t("ntree.stDepth")} value={String(stats.maxDepth)} />
                  <Metric label={t("ntree.stNodes")} value={new Intl.NumberFormat("id-ID").format(stats.activeNodes)} />
                </div>
              </Card>
            )}
          </>
        )}
      </StateBox>
    </div>
  );
}

const Metric: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="rounded-xl bg-digitalcoop-50/60 p-4 dark:bg-slate-800/60">
    <p className="text-xs text-gray-500 dark:text-slate-400">{label}</p>
    <p className="mt-1 font-sans text-lg font-bold text-gray-900 dark:text-white">{value}</p>
  </div>
);
