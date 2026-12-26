import type { StatsPeriod } from '../lib/period';
import type {
  Account,
  AccountStatus,
  ApplicationTrends,
  AuditLogEntry,
  CompanyStats,
  GlobalStats,
  HiringFunnel,
  Job,
  MarketStats,
  PaginatedResponse,
  Role,
} from '../types';
import { apiClient, isMocked } from './client';
import { mockDashboardApi } from './mock/dashboard';

export interface UserFilters {
  role?: Role | '';
  status?: AccountStatus | '';
  page?: number;
  size?: number;
}

export interface AuditFilters {
  /** ISO 8601. */
  from?: string;
  to?: string;
  actorId?: string;
  action?: string;
  page?: number;
  size?: number;
}

export interface DashboardApi {
  /** ADMIN. `period` filtre les chiffres des candidatures sur leur date de dépôt. */
  globalStats(period?: StatsPeriod): Promise<GlobalStats>;
  /** Recruteur membre de l'entreprise, ou ADMIN ; 403 sinon ; 400 si `from` > `to`. */
  companyStats(companyId: string, period?: StatsPeriod): Promise<CompanyStats>;
  /** BE-DASH-06 : une entreprise, ou toute la plateforme sans `companyId` (ADMIN). */
  trends(companyId?: string, period?: StatsPeriod): Promise<ApplicationTrends>;
  /** Recruteur membre ou ADMIN ; toutes les offres sans `jobId`. */
  funnel(companyId: string, jobId?: string): Promise<HiringFunnel>;
  /** Tendances du marché, pour tout compte connecté. */
  market(location?: string): Promise<MarketStats>;
  users(filters?: UserFilters): Promise<PaginatedResponse<Account>>;
  /** Un admin ne peut pas se désactiver lui-même (400). */
  setUserStatus(accountId: string, status: Extract<AccountStatus, 'ACTIVE' | 'DISABLED'>): Promise<Account>;
  /** Retire l'offre (MODERATED) avec un motif de 500 caractères maximum. */
  moderateJob(jobId: string, reason: string): Promise<Job>;
  /** Plus récents d'abord. */
  auditLog(filters?: AuditFilters): Promise<PaginatedResponse<AuditLogEntry>>;
}

const clean = (params: object) =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== '' && v !== undefined && v !== null));

// dashboard-service — API_CONTRACTS.md §5.
export const httpDashboardApi: DashboardApi = {
  async globalStats(period = {}) {
    return (await apiClient.get<GlobalStats>('/dashboard/stats/global', { params: clean(period) })).data;
  },
  async companyStats(companyId, period = {}) {
    return (await apiClient.get<CompanyStats>(`/dashboard/stats/company/${companyId}`, { params: clean(period) })).data;
  },
  async trends(companyId, period = {}) {
    const scope = companyId ? `company/${companyId}` : 'global';
    return (await apiClient.get<ApplicationTrends>(`/dashboard/stats/${scope}/trends`, { params: clean(period) })).data;
  },
  async funnel(companyId, jobId) {
    return (await apiClient.get<HiringFunnel>(`/dashboard/stats/company/${companyId}/funnel`, { params: clean({ jobId }) })).data;
  },
  async market(location) {
    return (await apiClient.get<MarketStats>('/dashboard/stats/market', { params: clean({ location: location?.trim() }) })).data;
  },
  async users(filters = {}) {
    return (await apiClient.get<PaginatedResponse<Account>>('/dashboard/admin/users', { params: clean(filters) })).data;
  },
  async setUserStatus(accountId, status) {
    return (await apiClient.patch<Account>(`/dashboard/admin/users/${accountId}/status`, { status })).data;
  },
  async moderateJob(jobId, reason) {
    return (await apiClient.patch<Job>(`/dashboard/admin/jobs/${jobId}/moderation`, { reason })).data;
  },
  async auditLog(filters = {}) {
    return (
      await apiClient.get<PaginatedResponse<AuditLogEntry>>('/dashboard/admin/audit-log', { params: clean(filters) })
    ).data;
  },
};

export const dashboardApi: DashboardApi = isMocked('dashboard') ? mockDashboardApi : httpDashboardApi;
