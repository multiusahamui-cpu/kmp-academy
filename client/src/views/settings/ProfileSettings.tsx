import { useT } from "../../i18n";
import React, { useEffect, useState } from "react";
import { UserRole, Certificate } from "../../types";
import { CertificateDto, learningApi, mapCertificate } from "../../services/learning";
import {
  Shield,
  Briefcase,
  Award,
  CheckCircle,
  Clock,
  FileCheck,
  Linkedin,
  Lock,
} from "lucide-react";
import { apiMessage } from "../../services/classes";
import { roleApplicationsApi, type MyApplication } from "../../services/roleApplications";
import { authApi } from "../../services/api";
import type { ApplyRole } from "@shared/roleApplication";
import TalentProfileEditor from "../../components/TalentProfileEditor";
import KycPanel from "../../components/KycPanel";
import { kycApi, type MyKyc } from "../../services/kyc";
import CertificateTemplate from "../../components/CertificateTemplate";
import ChangePasswordForm from "../../components/ChangePasswordForm";
import DeleteAccountPanel from "../../components/DeleteAccountPanel";
import EmailChangeForm from "../../components/EmailChangeForm";
import NotificationSettings from "../../components/NotificationSettings";
import ProfileForm from "../../components/ProfileForm";
import ReferralCard from "../../components/ReferralCard";

interface ProfileSettingsProps {
  currentRole: UserRole;
  initialTab?: "notifications";
}

const ProfileSettings: React.FC<ProfileSettingsProps> = ({ currentRole, initialTab }) => {
  const t = useT();
  const [activeTab, setActiveTab] = useState<
    "profile" | "security" | "notifications" | "kyc" | "career" | "roles" | "certificates"
  >(initialTab ?? "profile");
  const [viewCert, setViewCert] = useState<Certificate | null>(null);
  const [kycData, setKycData] = useState<MyKyc | null>(null);
  const loadKyc = async () => { try { setKycData(await kycApi.me()); } catch { setKycData(null); } };
  useEffect(() => { void loadKyc(); }, []);
  // KYC dianggap beres bila terverifikasi di Academy, atau anggota digitalcoop.id dengan KYC lengkap.

  // Sertifikat dari server (dimuat saat tab dibuka)
  const [myCertificates, setMyCertificates] = useState<Certificate[]>([]);
  const [certsLoading, setCertsLoading] = useState(false);
  useEffect(() => {
    if (activeTab !== "certificates") return;
    let cancelled = false;
    setCertsLoading(true);
    learningApi
      .certificates()
      .then((res) => { if (!cancelled) setMyCertificates((res.data.data as CertificateDto[]).map(mapCertificate)); })
      .catch(() => { if (!cancelled) setMyCertificates([]); })
      .finally(() => { if (!cancelled) setCertsLoading(false); });
    return () => { cancelled = true; };
  }, [activeTab]);

  // Pengajuan naik peran (nyata, lewat backend)
  const [application, setApplication] = useState<{ last: MyApplication | null; byRole?: Partial<Record<ApplyRole, MyApplication | null>>; kycOk: boolean } | null>(null);
  const [extraRoles, setExtraRoles] = useState<string[]>([]);
  const [applyRole, setApplyRole] = useState<ApplyRole | null>(null);
  const [applyForm, setApplyForm] = useState({ profile: "", experience: "" });
  const [applyMsg, setApplyMsg] = useState("");
  const [applyBusy, setApplyBusy] = useState(false);
  const loadApplication = async () => {
    try { setApplication(await roleApplicationsApi.mine()); } catch { setApplication(null); }
    try { setExtraRoles((await authApi.getProfile()).data?.data?.extraRoles ?? []); } catch { /* biarkan */ }
  };
  useEffect(() => { if (activeTab === "roles") void loadApplication(); }, [activeTab]);
  // Mentor dan Creator diajukan terpisah, boleh bersamaan.
  const heldRoles: string[] = [currentRole, ...extraRoles];
  const canApplyBase = ["STUDENT", "MENTOR", "CREATOR"].includes(currentRole);
  const appFor = (r: ApplyRole) => application?.byRole?.[r] ?? null;
  const pendingFor = (r: ApplyRole) => appFor(r)?.status === "PENDING";
  const canApply = (r: ApplyRole) => canApplyBase && !heldRoles.includes(r) && !pendingFor(r);
  const btnLabel = (r: ApplyRole) => heldRoles.includes(r) ? t("profile.btnActive") : pendingFor(r) ? t("profile.pendingTitle") : canApplyBase ? t("profile.btnApply") : t("profile.btnUnavailable");
  const rejected = (["MENTOR", "CREATOR"] as ApplyRole[]).map(appFor).filter((a): a is MyApplication => a?.status === "REJECTED");

  const handleApplyRole = (role: ApplyRole) => {
    if (!application?.kycOk) {
      setApplyMsg(t("profile.kycRequiredFirst"));
      setActiveTab("kyc");
      return;
    }
    setApplyMsg("");
    setApplyRole(role);
  };
  const submitApplication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!applyRole) return;
    setApplyBusy(true);
    setApplyMsg("");
    try {
      await roleApplicationsApi.apply({ requestedRole: applyRole, ...applyForm });
      setApplyRole(null);
      setApplyForm({ profile: "", experience: "" });
      await loadApplication();
    } catch (err) {
      setApplyMsg(apiMessage(err, t("profile.applyError")));
    } finally {
      setApplyBusy(false);
    }
  };

  // Logic: Student Optional, others Mandatory
  const isStudent = currentRole === UserRole.STUDENT;

  return (
    <div className="max-w-7xl mx-auto">
      {viewCert && (
        <CertificateTemplate
          data={viewCert}
          onClose={() => setViewCert(null)}
        />
      )}

      <h2 className="text-2xl font-bold text-gray-900 dark:text-white mb-6">
        {t("profile.title")}
      </h2>

      <div className="bg-white dark:bg-slate-900 rounded-lg shadow-sm border border-gray-200 dark:border-slate-800 overflow-hidden">
        <div className="flex flex-wrap border-b border-gray-200 dark:border-slate-800">
          <button
            className={`px-6 py-3 text-sm font-medium whitespace-nowrap ${activeTab === "profile" ? "border-b-2 border-digitalcoop-600 text-digitalcoop-600 dark:text-digitalcoop-400" : "text-gray-500 hover:text-gray-700 dark:text-slate-400"}`}
            onClick={() => setActiveTab("profile")}
          >
            {t("profile.tabAccount")}
          </button>
          <button
            className={`px-6 py-3 text-sm font-medium whitespace-nowrap flex items-center gap-2 ${activeTab === "security" ? "border-b-2 border-digitalcoop-600 text-digitalcoop-600 dark:text-digitalcoop-400" : "text-gray-500 hover:text-gray-700 dark:text-slate-400"}`}
            onClick={() => setActiveTab("security")}
          >
            <Lock size={16} /> {t("profile.tabSecurity")}
          </button>
          <button
            className={`px-6 py-3 text-sm font-medium whitespace-nowrap ${activeTab === "notifications" ? "border-b-2 border-digitalcoop-600 text-digitalcoop-600 dark:text-digitalcoop-400" : "text-gray-500 hover:text-gray-700 dark:text-slate-400"}`}
            onClick={() => setActiveTab("notifications")}
          >
            {t("profile.tabNotifications")}
          </button>
          <button
            className={`px-6 py-3 text-sm font-medium whitespace-nowrap flex items-center gap-2 ${activeTab === "kyc" ? "border-b-2 border-digitalcoop-600 text-digitalcoop-600 dark:text-digitalcoop-400" : "text-gray-500 hover:text-gray-700 dark:text-slate-400"}`}
            onClick={() => setActiveTab("kyc")}
          >
            <Shield size={16} /> {t("profile.tabKyc")}
          </button>
          {/* New Tab for Career */}
          <button
            className={`px-6 py-3 text-sm font-medium whitespace-nowrap flex items-center gap-2 ${activeTab === "career" ? "border-b-2 border-blue-600 text-blue-600 dark:text-blue-400" : "text-gray-500 hover:text-gray-700 dark:text-slate-400"}`}
            onClick={() => setActiveTab("career")}
          >
            <Linkedin size={16} /> {t("profile.tabCareer")}
          </button>
          <button
            className={`px-6 py-3 text-sm font-medium whitespace-nowrap ${activeTab === "roles" ? "border-b-2 border-digitalcoop-600 text-digitalcoop-600 dark:text-digitalcoop-400" : "text-gray-500 hover:text-gray-700 dark:text-slate-400"}`}
            onClick={() => setActiveTab("roles")}
          >
            {t("profile.tabUpgrade")}
          </button>
          <button
            className={`px-6 py-3 text-sm font-medium whitespace-nowrap ${activeTab === "certificates" ? "border-b-2 border-digitalcoop-600 text-digitalcoop-600 dark:text-digitalcoop-400" : "text-gray-500 hover:text-gray-700 dark:text-slate-400"}`}
            onClick={() => setActiveTab("certificates")}
          >
            {t("profile.tabCertificates")}
          </button>
        </div>

        <div className="p-6">
          {activeTab === "security" && (
            <div className="space-y-10">
              <ChangePasswordForm />
              <EmailChangeForm />
              <DeleteAccountPanel />
            </div>
          )}
          {activeTab === "profile" && (
            <div className="space-y-8">
              <ProfileForm />
              <ReferralCard />
            </div>
          )}
          {activeTab === "notifications" && <NotificationSettings role={currentRole} />}

          {activeTab === "kyc" && (
            <div>
              <div className="mb-6">
                <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">
                  {t("profile.kycHeading")}
                </h3>
                {isStudent ? (
                  <div className="bg-blue-50 dark:bg-blue-900/10 border border-blue-200 dark:border-blue-800 p-4 rounded-lg flex items-start gap-3 text-sm">
                    <Linkedin
                      className="text-blue-600 flex-shrink-0 mt-1"
                      size={20}
                    />
                    <div>
                      <p className="font-bold text-gray-800 dark:text-white">
                        {t("profile.kycStudentQ")}
                      </p>
                      <p className="text-gray-600 dark:text-slate-300 mt-1">
                        {t("profile.kycStudentDesc1")}<strong>{t("profile.kycStudentHub")}</strong>{t("profile.kycStudentDesc2")}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="bg-red-50 dark:bg-red-900/10 border border-red-200 dark:border-red-800 p-4 rounded-lg flex items-start gap-3 text-sm">
                    <Shield
                      className="text-red-600 flex-shrink-0 mt-1"
                      size={20}
                    />
                    <div>
                      <p className="font-bold text-gray-800 dark:text-white">
                        {t("profile.kycMandatoryStatus")}
                      </p>
                      <p className="text-gray-600 dark:text-slate-300 mt-1">
                        {t("profile.kycMandatory1")}<strong>{currentRole}</strong>{t("profile.kycMandatory2")}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {kycData ? <KycPanel kyc={kycData} onChanged={() => void loadKyc()} /> : <p className="text-sm text-gray-500">{t("profile.kycLoading")}</p>}
            </div>
          )}

          {activeTab === "career" && <TalentProfileEditor />}

          {activeTab === "roles" && (
            <div>
              <div className="mb-6 bg-blue-50 dark:bg-blue-900/20 p-4 rounded-lg flex items-start gap-3">
                <Shield
                  className="text-digitalcoop-600 dark:text-digitalcoop-400 mt-1"
                  size={20}
                />
                <div>
                  <h3 className="font-bold text-digitalcoop-800 dark:text-digitalcoop-300">
                    {t("profile.currentRoleStatus", { role: currentRole })}
                  </h3>
                  <p className="text-sm text-digitalcoop-700 dark:text-digitalcoop-400">
                    {currentRole === "STUDENT" &&
                      t("profile.roleStudentDesc")}
                    {currentRole === "MENTOR" &&
                      t("profile.roleMentorDesc")}
                    {currentRole === "CREATOR" &&
                      t("profile.roleCreatorDesc")}
                  </p>
                </div>
              </div>

              {applyMsg && <p role="alert" className="mb-4 text-sm text-red-600">{applyMsg}</p>}
              {rejected.map((a) => (
                <p key={a.requestedRole} className="mb-4 text-sm text-red-700 dark:text-red-300">{a.requestedRole === "MENTOR" ? "Mentor" : "Creator"}: {t("profile.rejectedNote", { note: a.decisionNote ?? "" })}</p>
              ))}
              {(pendingFor("MENTOR") || pendingFor("CREATOR")) && (
                <div className="mb-6 p-4 border border-dashed border-yellow-300 dark:border-yellow-700 bg-yellow-50 dark:bg-yellow-900/10 rounded-lg flex items-start gap-3">
                  <Clock size={24} className="text-yellow-500 shrink-0" />
                  <div>
                    <p className="font-bold text-gray-900 dark:text-white">{t("profile.pendingTitle")} ({[pendingFor("MENTOR") && "Mentor", pendingFor("CREATOR") && "Creator"].filter(Boolean).join(", ")})</p>
                    <p className="text-sm text-gray-600 dark:text-slate-400">{t("profile.pendingDesc")}</p>
                  </div>
                </div>
              )}
              {applyRole && (
                <form onSubmit={submitApplication} className="mb-6 border border-gray-200 dark:border-slate-800 rounded-lg p-5 space-y-4 bg-white dark:bg-slate-900">
                  <h4 className="font-bold dark:text-white">{t("profile.applyTitle", { role: applyRole === "MENTOR" ? "Mentor" : "Creator" })}</h4>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">{t("profile.shortProfileLabel")}</label>
                    <textarea required minLength={30} maxLength={1000} rows={3} value={applyForm.profile} onChange={(e) => setApplyForm({ ...applyForm, profile: e.target.value })} className="w-full p-2 border border-gray-300 dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded" />
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 dark:text-slate-300 mb-1">{t("profile.experienceLabel")}</label>
                    <textarea required minLength={30} maxLength={2000} rows={5} value={applyForm.experience} onChange={(e) => setApplyForm({ ...applyForm, experience: e.target.value })} className="w-full p-2 border border-gray-300 dark:border-slate-700 dark:bg-slate-800 dark:text-white rounded" />
                  </div>
                  <div className="flex gap-3">
                    <button type="submit" disabled={applyBusy} className="px-5 py-2 bg-digitalcoop-600 text-white rounded font-bold disabled:opacity-50">{t("profile.submitApplication")}</button>
                    <button type="button" onClick={() => setApplyRole(null)} className="px-5 py-2 border rounded dark:border-slate-700 dark:text-slate-200">{t("common.cancel")}</button>
                  </div>
                </form>
              )}

                <div className="grid md:grid-cols-2 gap-6">
                  {/* Mentor Card */}
                  <div className="border border-gray-200 dark:border-slate-800 rounded-lg p-6 hover:shadow-md transition bg-white dark:bg-slate-900">
                    <div className="w-12 h-12 bg-purple-100 dark:bg-purple-900/30 rounded-lg flex items-center justify-center text-purple-600 dark:text-purple-400 mb-4">
                      <Briefcase size={24} />
                    </div>
                    <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">
                      {t("profile.mentorCardTitle")}
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-slate-400 mb-4 h-20">
                      {t("profile.mentorCardDesc")}
                    </p>
                    <ul className="text-sm text-gray-600 dark:text-slate-400 space-y-2 mb-6">
                      <li className="flex items-center">
                        <CheckCircle
                          size={14}
                          className="text-green-500 mr-2"
                        />{" "}
                        {t("profile.mentorB1")}
                      </li>
                      <li className="flex items-center">
                        <CheckCircle
                          size={14}
                          className="text-green-500 mr-2"
                        />{" "}
                        {t("profile.mentorB2")}
                      </li>
                      <li className="flex items-center">
                        <CheckCircle
                          size={14}
                          className="text-green-500 mr-2"
                        />{" "}
                        {t("profile.mentorB3")}
                      </li>
                    </ul>
                    <button
                      onClick={() => handleApplyRole("MENTOR")}
                      disabled={!canApply("MENTOR")}
                      className={`w-full py-2 border rounded font-bold transition ${!canApply("MENTOR") ? "bg-gray-100 dark:bg-slate-800 text-gray-400 cursor-not-allowed" : "border-purple-600 text-purple-600 hover:bg-purple-50 dark:hover:bg-purple-900/20"}`}
                    >
                      {btnLabel("MENTOR")}
                    </button>
                  </div>

                  {/* Creator Card */}
                  <div className="border border-gray-200 dark:border-slate-800 rounded-lg p-6 hover:shadow-md transition bg-white dark:bg-slate-900">
                    <div className="w-12 h-12 bg-orange-100 dark:bg-orange-900/30 rounded-lg flex items-center justify-center text-orange-600 dark:text-orange-400 mb-4">
                      <Award size={24} />
                    </div>
                    <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-2">
                      {t("profile.creatorCardTitle")}
                    </h3>
                    <p className="text-sm text-gray-500 dark:text-slate-400 mb-4 h-20">
                      {t("profile.creatorCardDesc")}
                    </p>
                    <ul className="text-sm text-gray-600 dark:text-slate-400 space-y-2 mb-6">
                      <li className="flex items-center">
                        <CheckCircle
                          size={14}
                          className="text-green-500 mr-2"
                        />{" "}
                        {t("profile.creatorB1")}
                      </li>
                      <li className="flex items-center">
                        <CheckCircle
                          size={14}
                          className="text-green-500 mr-2"
                        />{" "}
                        {t("profile.creatorB2")}
                      </li>
                      <li className="flex items-center">
                        <CheckCircle
                          size={14}
                          className="text-green-500 mr-2"
                        />{" "}
                        {t("profile.creatorB3")}
                      </li>
                    </ul>
                    <button
                      onClick={() => handleApplyRole("CREATOR")}
                      disabled={!canApply("CREATOR")}
                      className={`w-full py-2 border rounded font-bold transition ${!canApply("CREATOR") ? "bg-gray-100 dark:bg-slate-800 text-gray-400 cursor-not-allowed" : "border-orange-600 text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-900/20"}`}
                    >
                      {btnLabel("CREATOR")}
                    </button>
                  </div>
                </div>
            </div>
          )}

          {activeTab === "certificates" && (
            <div className="space-y-6">
              <div className="bg-green-50 dark:bg-green-900/20 p-4 rounded-lg flex items-center gap-3">
                <Award
                  className="text-green-600 dark:text-green-400"
                  size={24}
                />
                <div>
                  <h3 className="font-bold text-green-900 dark:text-green-300">
                    {t("profile.certBannerTitle")}
                  </h3>
                  <p className="text-sm text-green-700 dark:text-green-400">
                    {t("profile.certBannerDesc")}
                  </p>
                </div>
              </div>

              <div className="grid md:grid-cols-2 gap-4">
                {myCertificates.map((cert) => (
                  <div
                    key={cert.id}
                    className="border border-gray-200 dark:border-slate-800 rounded-lg p-4 bg-white dark:bg-slate-900 hover:shadow-lg transition flex gap-4"
                  >
                    <div className="w-16 h-16 bg-digitalcoop-900 rounded flex items-center justify-center text-white shadow-sm flex-shrink-0">
                      <Award size={32} />
                    </div>
                    <div className="flex-1">
                      <h4 className="font-bold text-gray-900 dark:text-white line-clamp-1">
                        {cert.courseTitle}
                      </h4>
                      <p className="text-xs text-gray-500 dark:text-slate-400 mb-2">
                        {t("profile.certIssued", { date: cert.issueDate })}
                        {cert.serial ? ` · ${cert.serial}` : ""}
                      </p>
                      <div className="flex items-center gap-2">
                        {cert.grade > 0 && (
                          <span className="text-xs font-bold bg-green-100 dark:bg-green-900 text-green-700 dark:text-green-300 px-2 py-0.5 rounded">
                            {t("profile.certGrade", { grade: cert.grade })}
                          </span>
                        )}
                        <button
                          onClick={() => setViewCert(cert)}
                          className="text-xs font-bold text-digitalcoop-600 dark:text-digitalcoop-400 hover:underline flex items-center"
                        >
                          <FileCheck size={12} className="mr-1" /> {t("profile.certViewPrint")}
                        </button>
                        {cert.pdfUrl && (
                          <a
                            href={cert.pdfUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-bold text-digitalcoop-600 dark:text-digitalcoop-400 hover:underline"
                          >
                            {t("profile.certDownloadPdf")}
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                ))}

                <div className="border border-dashed border-gray-300 dark:border-slate-700 rounded-lg p-4 flex flex-col items-center justify-center text-center text-gray-400 min-h-[120px]">
                  <p className="text-sm">
                    {certsLoading
                      ? t("profile.certLoading")
                      : myCertificates.length === 0
                        ? t("profile.certEmpty")
                        : t("profile.certMore")}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ProfileSettings;
