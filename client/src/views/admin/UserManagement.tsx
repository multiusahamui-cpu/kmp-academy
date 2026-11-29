import React, { useCallback, useEffect, useState } from 'react';
import { adminApi } from '../../services/api';
import { useProfile } from '../../services/profile';
import { useI18n } from '../../i18n';
import RoleApplications from './RoleApplications';
import ReasonDialog, { type ReasonRequest } from '../../components/ReasonDialog';
import { Search, Shield, User as UserIcon, Star, GraduationCap, Plus, Loader2 } from 'lucide-react';

type Tab = 'INTERNAL' | 'MENTOR' | 'CREATOR' | 'STUDENT' | 'DAFTAR_TUNGGU';

interface Row {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  role: string;
  status: string;
  avatar: string | null;
  cardNumber: string | null;
  linked: boolean;
  statusReason: string | null;
  joinedAt: string | null;
  enrolledCount: number;
}

interface Page {
  total: number;
  page: number;
  size: number;
  items: Row[];
}

const KNOWN_STATUS = ['ACTIVE', 'SUSPENDED', 'BANNED', 'ARCHIVED'];
const CARD_ISSUERS = ['SUPERADMIN', 'ADMIN_SYSTEM']; // yang boleh menerbitkan kartu manual
const STATUS_ACTORS = ['SUPERADMIN', 'ADMIN_SYSTEM']; // yang boleh suspend/blokir/aktifkan
type StatusAction = 'SUSPEND' | 'BAN' | 'ACTIVATE';
interface StatusEvent { id: string; fromStatus: string; toStatus: string; reason: string; createdAt: string; actorName: string | null }

const errText = (err: unknown, fallback: string): string =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

const UserManagement: React.FC = () => {
  const { t } = useI18n();
  const { profile } = useProfile();
  // Pengajuan naik peran diputuskan Direktur (penilai kompetensi); Admin hanya mengurus pekerjaan rutin.
  const isDirector = ['DIRECTOR', 'SUPERADMIN', 'ADMIN_SYSTEM'].includes(profile?.role ?? ''); // boleh memutuskan Daftar Tunggu
  const canIssueCard = !!profile && CARD_ISSUERS.includes(profile.role);
  const [activeTab, setActiveTab] = useState<Tab>('STUDENT');
  const [searchTerm, setSearchTerm] = useState('');
  const [query, setQuery] = useState('');
  const [pageNo, setPageNo] = useState(1);
  const [data, setData] = useState<Page>({ total: 0, page: 1, size: 15, items: [] });
  const [loading, setLoading] = useState(true);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pending, setPending] = useState<{ user: Row; action: StatusAction; req: ReasonRequest } | null>(null);
  const [history, setHistory] = useState<{ user: Row; rows: StatusEvent[] } | null>(null);
  const canChangeStatus = !!profile && STATUS_ACTORS.includes(profile.role);

  // Pencarian ditunda 300 ms agar tidak memanggil server pada setiap ketikan.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(searchTerm.trim());
      setPageNo(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const load = useCallback(async () => {
    if (activeTab === 'DAFTAR_TUNGGU') return;
    setLoading(true);
    try {
      const res = await adminApi.listUsers(activeTab, query, pageNo);
      setData(res.data?.data ?? { total: 0, page: 1, size: 15, items: [] });
    } catch (err) {
      setMessage({ ok: false, text: errText(err, t('adm4.umLoadFail')) });
    } finally {
      setLoading(false);
    }
  }, [activeTab, query, pageNo, t]);

  useEffect(() => {
    load();
  }, [load]);

  const switchTab = (tab: Tab) => {
    setActiveTab(tab);
    setPageNo(1);
    setMessage(null);
  };

  const issueCard = async (u: Row) => {
    setBusyId(u.id);
    setMessage(null);
    try {
      const res = await adminApi.issueCard(u.id);
      setMessage({ ok: true, text: t('adm4.umCardOk', { n: u.name, c: res.data?.data?.cardNumber ?? '' }) });
      await load();
    } catch (err) {
      setMessage({ ok: false, text: errText(err, t('adm4.umCardFail')) });
    } finally {
      setBusyId(null);
    }
  };

  // Aksi status hanya untuk akun yang boleh ditindak peran ini (Superadmin tidak pernah; staf hanya oleh Superadmin).
  const canActOn = (u: Row) => canChangeStatus && u.id !== profile?.id && u.role !== 'SUPERADMIN'
    && (!['ADMIN_SYSTEM', 'DIRECTOR'].includes(u.role) || profile?.role === 'SUPERADMIN');

  const askStatus = (user: Row, action: StatusAction) => {
    const key = action === 'SUSPEND' ? 'Suspend' : action === 'BAN' ? 'Ban' : 'Activate';
    setPending({ user, action, req: {
      title: t(`adm4.um${key}Title`, { n: user.name }),
      description: t(`adm4.um${key}Desc`),
      confirmLabel: t(`adm4.um${key}`),
      danger: action !== 'ACTIVATE',
    } });
  };

  const confirmStatus = async (reason: string) => {
    if (!pending) return;
    setBusyId(pending.user.id);
    setMessage(null);
    try {
      const res = await adminApi.changeUserStatus(pending.user.id, pending.action, reason);
      setMessage({ ok: true, text: res.data?.message ?? t('adm4.umStatusOk') });
      setPending(null);
      await load();
    } catch (err) {
      setMessage({ ok: false, text: errText(err, t('adm4.umStatusFail')) });
    } finally {
      setBusyId(null);
    }
  };

  const openHistory = async (user: Row) => {
    try {
      const res = await adminApi.userStatusHistory(user.id);
      setHistory({ user, rows: res.data?.data ?? [] });
    } catch (err) {
      setMessage({ ok: false, text: errText(err, t('adm4.umStatusFail')) });
    }
  };

  const pages = Math.max(1, Math.ceil(data.total / data.size));
  const from = data.total === 0 ? 0 : (data.page - 1) * data.size + 1;
  const to = Math.min(data.page * data.size, data.total);

  return (
    <div>
      <ReasonDialog request={pending?.req ?? null} busy={!!pending && busyId === pending.user.id} onCancel={() => setPending(null)} onConfirm={(r) => void confirmStatus(r)} />
      {history && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" onClick={() => setHistory(null)}>
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl dark:bg-slate-900" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">{t('adm4.umHistTitle', { n: history.user.name })}</h3>
            <ul className="mt-4 max-h-80 space-y-3 overflow-y-auto">
              {history.rows.length === 0 && <li className="text-sm text-gray-500">{t('adm4.umHistNone')}</li>}
              {history.rows.map((e) => (
                <li key={e.id} className="rounded-xl border p-3 text-sm dark:border-slate-700">
                  <p className="font-semibold">{e.fromStatus} → {e.toStatus}</p>
                  <p className="mt-1 text-gray-700 dark:text-slate-300">{e.reason}</p>
                  <p className="mt-1 text-xs text-gray-400">{new Date(e.createdAt).toLocaleString('id-ID')}{e.actorName ? ` · ${e.actorName}` : ''}</p>
                </li>
              ))}
            </ul>
            <div className="mt-5 text-right"><button type="button" onClick={() => setHistory(null)} className="rounded-lg border px-4 py-2 text-sm dark:border-slate-700">{t('adm.close')}</button></div>
          </div>
        </div>
      )}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 gap-4">
        <div>
           <h2 className="text-2xl font-bold text-gray-900 dark:text-white">{t('adm4.umTitle')}</h2>
           <p className="text-gray-500 dark:text-slate-400 text-sm">{t('adm4.umSub')}</p>
        </div>
        <div className="flex gap-2">
          {activeTab === 'INTERNAL' && (
             <button className="px-4 py-2 bg-digitalcoop-600 text-white rounded hover:bg-digitalcoop-700 text-sm font-medium flex items-center">
                <Plus size={16} className="mr-2" /> {t('adm4.umAddStaff')}
             </button>
          )}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="grid grid-cols-5 gap-2 mb-6 p-1 bg-gray-100 dark:bg-slate-800 rounded-lg">
         <button 
            onClick={() => switchTab('INTERNAL')}
            className={`py-2 rounded-md text-sm font-bold flex items-center justify-center transition ${activeTab === 'INTERNAL' ? 'bg-white dark:bg-slate-700 shadow-sm text-digitalcoop-600 dark:text-white' : 'text-gray-500 hover:text-gray-700'}`}
         >
            <Shield size={16} className="mr-2 hidden md:block" /> Internal <span className="ml-1 hidden md:inline text-[10px] bg-gray-200 dark:bg-slate-600 px-1.5 rounded-full text-gray-600 dark:text-slate-300">A</span>
         </button>
         <button 
            onClick={() => switchTab('MENTOR')}
            className={`py-2 rounded-md text-sm font-bold flex items-center justify-center transition ${activeTab === 'MENTOR' ? 'bg-white dark:bg-slate-700 shadow-sm text-purple-600 dark:text-white' : 'text-gray-500 hover:text-gray-700'}`}
         >
            <GraduationCap size={16} className="mr-2 hidden md:block" /> Mentor <span className="ml-1 hidden md:inline text-[10px] bg-gray-200 dark:bg-slate-600 px-1.5 rounded-full text-gray-600 dark:text-slate-300">M</span>
         </button>
         <button 
            onClick={() => switchTab('CREATOR')}
            className={`py-2 rounded-md text-sm font-bold flex items-center justify-center transition ${activeTab === 'CREATOR' ? 'bg-white dark:bg-slate-700 shadow-sm text-orange-600 dark:text-white' : 'text-gray-500 hover:text-gray-700'}`}
         >
            <Star size={16} className="mr-2 hidden md:block" /> Creator <span className="ml-1 hidden md:inline text-[10px] bg-gray-200 dark:bg-slate-600 px-1.5 rounded-full text-gray-600 dark:text-slate-300">C</span>
         </button>
         <button 
            onClick={() => switchTab('STUDENT')}
            className={`py-2 rounded-md text-sm font-bold flex items-center justify-center transition ${activeTab === 'STUDENT' ? 'bg-white dark:bg-slate-700 shadow-sm text-blue-600 dark:text-white' : 'text-gray-500 hover:text-gray-700'}`}
         >
            <UserIcon size={16} className="mr-2 hidden md:block" /> Student <span className="ml-1 hidden md:inline text-[10px] bg-gray-200 dark:bg-slate-600 px-1.5 rounded-full text-gray-600 dark:text-slate-300">S</span>
         </button>
         {isDirector && (         <button 
              onClick={() => switchTab('DAFTAR_TUNGGU')}
              className={`py-2 rounded-md text-sm font-bold flex items-center justify-center transition ${activeTab === 'DAFTAR_TUNGGU' ? 'bg-white dark:bg-slate-700 shadow-sm text-green-600 dark:text-white' : 'text-gray-500 hover:text-gray-700'}`}
           >
              {t('adm4.umWaitlist')}
           </button>)}
      </div>

      {message && (
        <div className={`mb-4 px-4 py-3 text-sm rounded ${message.ok ? 'bg-green-50 text-green-800 dark:bg-green-900/20 dark:text-green-300' : 'bg-red-50 text-red-800 dark:bg-red-900/20 dark:text-red-300'}`}>
          {message.text}
        </div>
      )}

      {activeTab === 'DAFTAR_TUNGGU' && isDirector ? <RoleApplications /> : (
      <div className="bg-white dark:bg-slate-900 rounded-lg shadow-sm border border-gray-200 dark:border-slate-800 overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 border-b border-gray-200 dark:border-slate-800 flex gap-4">
           <div className="relative flex-1">
             <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" size={18} />
             <input
               type="text"
               placeholder={t('adm4.umSearchPh')}
               value={searchTerm}
               onChange={(e) => setSearchTerm(e.target.value)}
               className="w-full pl-10 pr-4 py-2 border border-gray-300 dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded-md text-sm focus:ring-1 focus:ring-digitalcoop-500"
             />
           </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200 dark:divide-slate-800">
            <thead className="bg-gray-50 dark:bg-slate-950">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">{t('adm4.umThCard')}</th>
                <th className="px-6 py-3 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">{t('adm4.umThName')}</th>
                <th className="px-6 py-3 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">{t('adm4.umThRole')}</th>
                <th className="px-6 py-3 text-left text-xs font-bold text-gray-500 uppercase tracking-wider">{t('adm4.umThStatus')}</th>
                <th className="px-6 py-3 text-right text-xs font-bold text-gray-500 uppercase tracking-wider">{t('adm4.umThAct')}</th>
              </tr>
            </thead>
            <tbody className="bg-white dark:bg-slate-900 divide-y divide-gray-200 dark:divide-slate-800">
              {loading && (
                <tr>
                  <td colSpan={5} className="px-6 py-8 text-center text-gray-500"><Loader2 className="animate-spin inline" /></td>
                </tr>
              )}
              {!loading && data.items.map((user) => (
                <tr key={user.id} className="hover:bg-gray-50 dark:hover:bg-slate-800/50">
                  <td className="px-6 py-4 whitespace-nowrap font-mono text-xs text-gray-500 dark:text-slate-400">
                     {user.cardNumber ?? <span className="font-sans italic">{t('adm4.umNoCard')}</span>}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <div className="flex items-center">
                      {user.avatar ? (
                        <img src={user.avatar} alt={user.name} className="h-8 w-8 rounded-full object-cover mr-3" />
                      ) : (
                        <div className="h-8 w-8 rounded-full bg-gray-200 dark:bg-slate-700 flex items-center justify-center text-gray-500 dark:text-slate-300 font-bold text-xs mr-3">
                          {user.name.charAt(0)}
                        </div>
                      )}
                      <div>
                        <div className="text-sm font-medium text-gray-900 dark:text-white">
                          {user.name}
                          {user.linked && <span className="ml-2 text-[10px] font-normal bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded">digitalcoop.id</span>}
                        </div>
                        <div className="text-xs text-gray-500">{[user.email, user.phone].filter(Boolean).join(' · ')}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full
                      ${user.role === 'DIRECTOR' ? 'bg-yellow-100 text-yellow-800 border border-yellow-200' :
                        user.role === 'SUPERADMIN' ? 'bg-red-100 text-red-800 border border-red-200' :
                        'bg-gray-100 dark:bg-slate-800 text-gray-800 dark:text-slate-300 border border-gray-200 dark:border-slate-700'}`}>
                      {user.role.replace('_', ' ')}
                    </span>
                    {user.role === 'STUDENT' && (
                      <div className="text-xs text-gray-500 mt-1">{user.enrolledCount > 0 ? t('adm4.umCourses', { n: user.enrolledCount }) : t('adm4.umProspect')}</div>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap">
                    <span className={`text-sm font-bold ${user.status === 'ACTIVE' ? 'text-green-600' : 'text-red-500'}`}>
                      {KNOWN_STATUS.includes(user.status) ? t(`adm4.um${user.status}`) : user.status}
                    </span>
                    {user.status !== 'ACTIVE' && user.statusReason && (
                      <button type="button" onClick={() => void openHistory(user)} className="block max-w-[220px] truncate text-left text-xs text-gray-500 underline decoration-dotted dark:text-slate-400" title={user.statusReason}>
                        {user.statusReason}
                      </button>
                    )}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                    <div className="flex flex-wrap justify-end gap-1.5">
                    {canActOn(user) && user.status === 'ACTIVE' && (
                      <button onClick={() => askStatus(user, 'SUSPEND')} disabled={busyId === user.id} className="px-3 py-1 text-xs rounded border border-amber-300 text-amber-700 hover:bg-amber-50 dark:border-amber-800 dark:text-amber-300 disabled:opacity-50">{t('adm4.umSuspend')}</button>
                    )}
                    {canActOn(user) && (user.status === 'ACTIVE' || user.status === 'SUSPENDED') && (
                      <button onClick={() => askStatus(user, 'BAN')} disabled={busyId === user.id} className="px-3 py-1 text-xs rounded border border-red-300 text-red-700 hover:bg-red-50 dark:border-red-900 dark:text-red-300 disabled:opacity-50">{t('adm4.umBan')}</button>
                    )}
                    {canActOn(user) && user.status === 'SUSPENDED' && (
                      <button onClick={() => askStatus(user, 'ACTIVATE')} disabled={busyId === user.id} className="px-3 py-1 text-xs rounded bg-green-600 text-white hover:bg-green-700 disabled:opacity-50">{t('adm4.umActivate')}</button>
                    )}
                    {canIssueCard && !user.cardNumber && user.role !== 'STUDENT' && user.status === 'ACTIVE' && (
                      <button
                        onClick={() => issueCard(user)}
                        disabled={busyId === user.id}
                        className="px-3 py-1 text-xs bg-digitalcoop-600 text-white rounded hover:bg-digitalcoop-700 disabled:opacity-50"
                      >
                        {busyId === user.id ? t('adm4.umBusy') : t('adm4.umIssue')}
                      </button>
                    )}
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && data.items.length === 0 && (
                 <tr>
                    <td colSpan={5} className="px-6 py-8 text-center text-gray-500 dark:text-slate-400">
                       {t('adm4.umNone')}
                    </td>
                 </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Paginasi: 15 data per halaman */}
        <div className="p-3 flex flex-col sm:flex-row items-center justify-between gap-2 text-sm border-t border-gray-200 dark:border-slate-800 text-gray-600 dark:text-slate-300">
          <span>{data.total === 0 ? t('adm4.umNoData') : t('adm4.umShowing', { a: from, b: to, n: data.total })}</span>
          <div className="flex items-center gap-2">
            <button type="button" disabled={pageNo <= 1 || loading} onClick={() => setPageNo((p) => p - 1)}
              className="px-3 py-1 border border-gray-300 dark:border-slate-700 rounded disabled:opacity-40">{t('adm4.umPrev')}</button>
            <span>{t('adm4.umPage', { p: data.page, n: pages })}</span>
            <button type="button" disabled={pageNo >= pages || loading} onClick={() => setPageNo((p) => p + 1)}
              className="px-3 py-1 border border-gray-300 dark:border-slate-700 rounded disabled:opacity-40">{t('adm4.umNext')}</button>
          </div>
        </div>
      </div>
      )}
    </div>
  );
};

export default UserManagement;
