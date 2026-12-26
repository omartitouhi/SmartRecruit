import { HttpError } from '../../lib/errors';
import { FUNNEL_STATUSES, type Account, type Application, type ApplicationTrends, type ApplicationsByStatus, type Job, type Role } from '../../types';
import type { StatsPeriod } from '../../lib/period';
import type { DashboardApi } from '../dashboard';
import { audit, clone, closeExpiredJobs, db, delay, findJob, now, recruiterCompany, requireRole, save, today, paginate } from './store';

const publicAccount = ({ password: _password, ...account }: Account & { password: string }): Account => {
  void _password;
  return account;
};

const average = (scores: number[]) =>
  scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null;

const DAY_MS = 86400000;

/** EXT-DASH-01: the funnel, every non-withdrawn application by status. */
function byStatus(applications: Application[]): ApplicationsByStatus {
  const counts = Object.fromEntries(FUNNEL_STATUSES.map((s) => [s, 0])) as ApplicationsByStatus;
  applications.forEach((a) => {
    if (a.status !== 'WITHDRAWN') counts[a.status] += 1;
  });
  return counts;
}

/** Mean days between applying and the first ACCEPTED/REJECTED entry of the history, one decimal. */
function averageDecisionDays(applications: Application[]) {
  const days = applications.flatMap((a) => {
    const decision = a.statusHistory.find((h) => h.status === 'ACCEPTED' || h.status === 'REJECTED');
    return decision ? [(new Date(decision.changedAt).getTime() - new Date(a.appliedAt).getTime()) / DAY_MS] : [];
  });
  return average(days);
}

/** Published offers whose deadline falls within the next 7 days, today included. */
function closingSoon(jobs: Job[]) {
  const from = today();
  const to = new Date(Date.now() + 7 * DAY_MS).toISOString().slice(0, 10);
  return jobs.filter((j) => j.status === 'PUBLISHED' && j.applicationDeadline && j.applicationDeadline >= from && j.applicationDeadline <= to).length;
}

/** Candidatures déposées dans la période (dates incluses) ; 400 si elle est inversée. */
function inPeriod(applications: Application[], { from, to }: StatsPeriod = {}) {
  if (from && to && from > to) throw new HttpError(400, 'La date de début doit précéder la date de fin.');
  return applications.filter((a) => (!from || a.appliedAt.slice(0, 10) >= from) && (!to || a.appliedAt.slice(0, 10) <= to));
}

const isoDate = (time: number) => new Date(time).toISOString().slice(0, 10);

/** The day, the Monday or the first of the month (UTC). */
function periodStart(day: string, unit: ApplicationTrends['unit']) {
  if (unit === 'MONTH') return `${day.slice(0, 7)}-01`;
  const time = Date.parse(day);
  return unit === 'DAY' ? day : isoDate(time - ((new Date(time).getUTCDay() + 6) % 7) * DAY_MS);
}

function trendsOf(applications: Application[], { from, to }: StatsPeriod): ApplicationTrends {
  const last = to ?? today();
  const yearAgo = new Date(`${last.slice(0, 7)}-01`);
  yearAgo.setUTCMonth(yearAgo.getUTCMonth() - 11);
  const first = from ?? isoDate(yearAgo.getTime());
  const days = Math.round((Date.parse(last) - Date.parse(first)) / DAY_MS) + 1;
  const unit = days <= 14 ? 'DAY' : days <= 184 ? 'WEEK' : 'MONTH';
  const kept = applications.filter((a) => a.status !== 'WITHDRAWN');
  const made = inPeriod(kept, { from: first, to: last });
  const counts = new Map<string, number>();
  for (let time = Date.parse(first); time <= Date.parse(last); time += DAY_MS) counts.set(periodStart(isoDate(time), unit), 0);
  made.forEach((a) => {
    const start = periodStart(a.appliedAt.slice(0, 10), unit);
    counts.set(start, (counts.get(start) ?? 0) + 1);
  });
  const steps = (['RECEIVED', 'IN_REVIEW', 'INTERVIEW'] as const).map((status) => {
    const spent = made.flatMap((a) => {
      const entered = a.statusHistory.findIndex((h) => h.status === status);
      const left = a.statusHistory.slice(entered + 1).find((h) => h.status !== status);
      return entered >= 0 && left ? [(Date.parse(left.changedAt) - Date.parse(a.statusHistory[entered].changedAt)) / DAY_MS] : [];
    });
    return { status, averageDays: average(spent), left: spent.length };
  });
  const sources = [...new Set(made.map((a) => a.source ?? null))].map((source) => {
    const from = made.filter((a) => (a.source ?? null) === source);
    return {
      source,
      received: from.length,
      interviews: from.filter((a) => a.statusHistory.some((h) => h.status === 'INTERVIEW')).length,
      hired: from.filter((a) => a.status === 'ACCEPTED').length,
      averageScore: average(from.flatMap((a) => (a.matchScore ? [a.matchScore.score] : []))),
    };
  });
  return {
    from: first,
    to: last,
    unit,
    received: made.length,
    previousReceived: inPeriod(kept, { from: isoDate(Date.parse(first) - days * DAY_MS), to: isoDate(Date.parse(first) - DAY_MS) }).length,
    points: [...counts].map(([start, received]) => ({ start, received })),
    steps,
    sources: sources.sort((a, b) => b.received - a.received),
  };
}

export const mockDashboardApi: DashboardApi = {
  async globalStats(period) {
    await delay();
    requireRole('ADMIN');
    closeExpiredJobs();
    const users = db.accounts.filter((a) => a.status !== 'DELETED');
    const count = (role: Role) => users.filter((a) => a.role === role).length;
    const applications = inPeriod(db.applications, period);
    return {
      activeJobs: db.jobs.filter((j) => j.status === 'PUBLISHED').length,
      totalApplications: applications.length,
      totalUsers: users.length,
      usersByRole: { CANDIDATE: count('CANDIDATE'), RECRUITER: count('RECRUITER'), ADMIN: count('ADMIN') },
      averageMatchScore: average(applications.flatMap((a) => (a.matchScore ? [a.matchScore.score] : []))),
      applicationsByStatus: byStatus(applications),
      averageDecisionDays: averageDecisionDays(applications),
      jobsClosingSoon: closingSoon(db.jobs),
    };
  },

  async companyStats(companyId, period) {
    await delay();
    const account = requireRole('RECRUITER', 'ADMIN');
    if (account.role === 'RECRUITER' && recruiterCompany(account.id)?.id !== companyId) throw new HttpError(403);
    closeExpiredJobs();
    const jobIds = new Set(db.jobs.filter((j) => j.companyId === companyId).map((j) => j.id));
    const received = inPeriod(db.applications, period).filter((a) => jobIds.has(a.jobId) && a.status !== 'WITHDRAWN');
    const accepted = received.filter((a) => a.status === 'ACCEPTED').length;
    const decided = accepted + received.filter((a) => a.status === 'REJECTED').length;
    return {
      publishedJobs: db.jobs.filter((j) => j.companyId === companyId && j.status === 'PUBLISHED').length,
      applicationsReceived: received.length,
      acceptedApplications: accepted,
      acceptanceRate: decided ? accepted / decided : null,
      applicationsByStatus: byStatus(received),
      averageDecisionDays: averageDecisionDays(received),
      upcomingInterviews: received.filter(
        (a) => a.status === 'INTERVIEW' && a.interview?.scheduledAt && new Date(a.interview.scheduledAt).getTime() >= Date.now(),
      ).length,
      jobsClosingSoon: closingSoon(db.jobs.filter((j) => j.companyId === companyId)),
    };
  },

  async trends(companyId, period = {}) {
    await delay();
    const account = requireRole(...(companyId ? (['RECRUITER', 'ADMIN'] as const) : (['ADMIN'] as const)));
    if (account.role === 'RECRUITER' && recruiterCompany(account.id)?.id !== companyId) throw new HttpError(403);
    if (period.from && period.to && period.from > period.to) throw new HttpError(400, 'La date de début doit précéder la date de fin.');
    const jobIds = new Set(db.jobs.filter((j) => !companyId || j.companyId === companyId).map((j) => j.id));
    return trendsOf(db.applications.filter((a) => jobIds.has(a.jobId)), period);
  },

  async funnel(companyId, jobId) {
    await delay();
    const account = requireRole('RECRUITER', 'ADMIN');
    if (account.role === 'RECRUITER' && recruiterCompany(account.id)?.id !== companyId) throw new HttpError(403);
    const jobIds = new Set(db.jobs.filter((j) => j.companyId === companyId && (!jobId || j.id === jobId)).map((j) => j.id));
    const applications = db.applications.filter((a) => jobIds.has(a.jobId) && a.status !== 'WITHDRAWN');
    const order = ['RECEIVED', 'IN_REVIEW', 'INTERVIEW', 'ACCEPTED'] as const;
    // An application counts in every step up to the furthest one of its history.
    const furthest = applications.map((a) => Math.max(0, ...a.statusHistory.map((h) => order.findIndex((s) => s === h.status))));
    const reached = order.map((_, i) => furthest.filter((n) => n >= i).length);
    return {
      steps: order.map((step, i) => ({ status: step, reached: reached[i], conversionRate: i && reached[i - 1] ? reached[i] / reached[i - 1] : null })),
      rejected: applications.filter((a) => a.status === 'REJECTED').length,
      averageTimeToHireDays: averageDecisionDays(applications.filter((a) => a.status === 'ACCEPTED')),
    };
  },

  async market(location) {
    await delay();
    requireRole('CANDIDATE', 'RECRUITER', 'ADMIN');
    const place = location?.trim().toLowerCase() ?? '';
    // The dates of the demo offers are fixed: the 90-day window of the backend is not applied here.
    const jobs = db.jobs.filter((j) => (j.status === 'PUBLISHED' || j.status === 'CLOSED') && j.location.toLowerCase().includes(place));
    const top = (values: string[]) => {
      const totals = new Map<string, number>();
      values.forEach((v) => totals.set(v, (totals.get(v) ?? 0) + 1));
      return [...totals].map(([name, offers]) => ({ name, offers })).sort((a, b) => b.offers - a.offers || a.name.localeCompare(b.name)).slice(0, 20);
    };
    return {
      offers: jobs.length,
      skills: top(jobs.flatMap((j) => j.requiredSkills.map((s) => s.name))),
      contracts: top(jobs.map((j) => j.contractType)),
      cities: top(jobs.map((j) => j.location.split(/[,(]/)[0].trim())),
    };
  },

  async users({ role, status, page, size } = {}) {
    await delay();
    requireRole('ADMIN');
    const rows = db.accounts
      .filter((a) => (!role || a.role === role) && (!status || a.status === status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map(publicAccount);
    return paginate(rows, page, size);
  },

  async setUserStatus(accountId, status) {
    await delay();
    const admin = requireRole('ADMIN');
    if (status !== 'ACTIVE' && status !== 'DISABLED') throw new HttpError(400, 'Statut invalide.');
    const target = db.accounts.find((a) => a.id === accountId);
    if (!target) throw new HttpError(404, 'Compte introuvable.');
    if (target.id === admin.id) throw new HttpError(400, 'Vous ne pouvez pas désactiver votre propre compte.');
    if (target.status === 'DELETED') throw new HttpError(409, 'Ce compte a été supprimé.');
    target.status = status;
    target.updatedAt = now();
    audit('USER_STATUS_CHANGED', 'Account', target.id, admin.id);
    save();
    return clone(publicAccount(target));
  },

  async moderateJob(jobId, reason) {
    await delay();
    const admin = requireRole('ADMIN');
    const job = findJob(jobId);
    if (!reason.trim() || reason.length > 500) {
      throw new HttpError(400, 'Requête invalide', { reason: 'Le motif est obligatoire (500 caractères maximum)' });
    }
    job.status = 'MODERATED';
    job.moderationReason = reason.trim();
    job.updatedAt = now();
    audit('JOB_MODERATED', 'Job', job.id, admin.id);
    save();
    return clone(job);
  },

  async auditLog({ from, to, actorId, action, page, size } = {}) {
    await delay();
    requireRole('ADMIN');
    const rows = db.audit
      .filter((e) => {
        const t = new Date(e.timestamp).getTime();
        if (from && t < new Date(from).getTime()) return false;
        if (to && t > new Date(to).getTime()) return false;
        return (!actorId || e.actorId === actorId) && (!action || e.action === action);
      })
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    return paginate(rows, page, size);
  },
};
