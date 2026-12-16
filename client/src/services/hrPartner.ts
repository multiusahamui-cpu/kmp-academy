import api from './api';
import type { HrPartnerStatus } from '@shared/hr-partner';

export interface HrPartner {
  id: string; status: HrPartnerStatus; companyName: string; nib: string; website: string; picName: string; picTitle: string; phone: string;
  workEmail: string; workEmailVerified: boolean; hasDoc: boolean; submittedAt: string | null; reviewNote: string | null; reviewedAt: string | null;
}
export interface HrPartnerAdminRow extends HrPartner { accountName: string; accountEmail: string | null; accountStatus: string }
export type HrDecision = 'VERIFY' | 'REJECT' | 'SUSPEND' | 'REACTIVATE';

export const hrPartnerApi = {
  me: async () => (await api.get('/hr-partners/me')).data.data as { partner: HrPartner | null; smtp: boolean },
  emailCode: (workEmail: string, website: string) => api.post('/hr-partners/me/email-code', { workEmail, website }),
  verify: async (code: string) => (await api.post('/hr-partners/me/email-verify', { code })).data.data as { partner: HrPartner },
  submit: async (form: FormData) => (await api.post('/hr-partners/me', form)).data.data as { partner: HrPartner },
  adminList: async (status: string) => (await api.get('/admin/hr-partners', { params: { status } })).data.data as { items: HrPartnerAdminRow[]; pending: number },
  adminDocUrl: (id: string) => `${api.defaults.baseURL}/admin/hr-partners/${id}/doc`,
  adminDecide: (id: string, decision: HrDecision, note: string) => api.post(`/admin/hr-partners/${id}/decision`, { decision, note }),
};
