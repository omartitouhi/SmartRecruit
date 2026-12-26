// Shared state and helpers of the in-browser gateway stand-in (VITE_USE_MOCKS / VITE_MOCK_MODULES). It mirrors the
// backend's rules (roles, 401/403/404/409, status transitions, CV limits) so screens behave as they will for real.

import { HttpError } from '../../lib/errors';
import { FREE_ACTIVE_OFFERS } from '../../lib/subscription';
import { type Account, type Application, type AuditLogEntry, type Job, type PaginatedResponse, type Role } from '../../types';
import type { JobSummary } from '../jobs';
import { tokenStore } from '../client';
import { createSeed, DB_VERSION, type MockDb } from './seed';

const STORAGE_KEY = 'smartrecruit_mock_db';
export const CV_PARSE_DELAY_MS = 4000;

function load(): MockDb {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as MockDb;
      if (parsed.version === DB_VERSION) {
        // A cover too large for the storage only lived in memory: its offer has none after a reload.
        for (const job of parsed.jobs) if (job.coverUrl && !parsed.covers[job.id]) job.coverUrl = null;
        // Same for a large photo of a company page.
        for (const company of parsed.companies) company.photos = company.photos?.filter((p) => !p.url.startsWith('blob:'));
        return parsed;
      }
    }
  } catch {
    // Corrupted or blocked storage: start from the seed.
  }
  return createSeed();
}

export const db: MockDb = load();
export const cvBlobs = new Map<string, Blob>();
/** Covers uploaded during the session, by job; small ones are also kept in `db.covers`. */
export const coverBlobs = new Map<string, Blob>();

export function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Storage full or blocked: changes live until the next reload.
  }
}

export function resetMockData() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
}

export const delay = (ms = 220 + Math.random() * 260) => new Promise((r) => setTimeout(r, ms));
export const now = () => new Date().toISOString();
export const uuid = () => crypto.randomUUID();
/** Largest data URL kept in localStorage; a bigger image lives until the next reload. */
export const PERSISTED_IMAGE_MAX = 300_000;

/** Content of a file as a `data:` URL, the only form a browser can keep between visits. */
export const toDataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export function dataUrlToBlob(dataUrl: string) {
  const [head, base64] = dataUrl.split(',');
  return new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: head.slice(5, head.indexOf(';')) });
}

export const clone = <T>(v: T): T => structuredClone(v);

/** With VITE_MOCK_MODULES the auth module may be real: its JWT then identifies the caller (sub, role). */
function accountFromJwt(token: string): Account | null {
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as {
      sub?: string;
      role?: Role;
      emailVerified?: boolean;
    };
    if (!payload.sub || !payload.role) return null;
    const stamp = now();
    return {
      id: payload.sub,
      email: '',
      role: payload.role,
      status: 'ACTIVE',
      emailVerified: payload.emailVerified !== false,
      createdAt: stamp,
      updatedAt: stamp,
    };
  } catch {
    return null;
  }
}

export function currentAccount(): Account {
  const token = tokenStore.access;
  if (token && !token.startsWith('mock.')) {
    const real = accountFromJwt(token);
    if (real) return real;
  }
  const id = token?.startsWith('mock.') ? token.slice(5) : null;
  const found = db.accounts.find((a) => a.id === id && a.status === 'ACTIVE');
  if (!found) throw new HttpError(401, 'Session invalide ou expirée.');
  const { password: _password, ...account } = found;
  void _password;
  return account;
}

export function requireRole(...roles: Role[]) {
  const account = currentAccount();
  if (!roles.includes(account.role)) throw new HttpError(403);
  return account;
}

/** Même règle que job-service et application-service (BE-AUTH-08) : 403 tant que l'e-mail n'est pas vérifié. */
export function requireVerifiedEmail(account: Account) {
  if (account.emailVerified === false) {
    throw new HttpError(403, 'Veuillez d’abord confirmer votre adresse e-mail (lien reçu par e-mail, ou renvoyez-le depuis votre espace).');
  }
}

export function audit(action: string, resourceType: string, resourceId: string | null, actorId: string) {
  const entry: AuditLogEntry = { id: uuid(), action, resourceType, resourceId, actorId, timestamp: now() };
  db.audit.unshift(entry);
}

export function findProfile(id: string) {
  return db.profiles.find((p) => p.id === id);
}

export function findJob(id: string) {
  const job = db.jobs.find((j) => j.id === id);
  if (!job) throw new HttpError(404, 'Offre introuvable.');
  return job;
}

/** The caller, or null outside a session (no role-dependent field then). */
export function viewer(): Account | null {
  try {
    return currentAccount();
  } catch {
    return null;
  }
}

const questionsFor = (job: Job, team: boolean) =>
  (job.screeningQuestions ?? []).map((q) => (team ? clone(q) : { ...clone(q), expectedAnswer: null }));

export function summary(jobId: string, withCount = false): JobSummary {
  const job = findJob(jobId);
  const caller = viewer();
  return {
    ...clone(job),
    // BE-JOB-08: only the owner and admins learn why an offer was moderated.
    moderationReason: caller ? job.moderationReason : null,
    // BE-JOB-09: the expected answers stay within the company.
    screeningQuestions: questionsFor(job, Boolean(caller) && (caller!.role === 'ADMIN' || recruiterCompany(caller!.id)?.id === job.companyId)),
    companyName: db.companies.find((c) => c.id === job.companyId)?.name ?? null,
    applicationsCount: withCount ? db.applications.filter((a) => a.jobId === jobId && a.status !== 'WITHDRAWN').length : null,
    // EXT-SAVED-01: only candidates get a saved flag.
    saved: caller?.role === 'CANDIDATE' ? db.savedJobs.some((s) => s.candidateId === caller.id && s.jobId === jobId) : null,
  };
}

/** `YYYY-MM-DD` of today (UTC), the reference of application deadlines. */
export const today = () => new Date().toISOString().slice(0, 10);

/** A deadline is the last day one may apply: it is passed from the next day on. */
export const deadlinePassed = (deadline: string | null) => Boolean(deadline && deadline < today());

/** BE-SUB-01: a free company already has all the online offers it may have. */
export const quotaReached = (companyId: string) =>
  db.companies.find((c) => c.id === companyId)?.plan !== 'PREMIUM' &&
  db.jobs.filter((j) => j.companyId === companyId && j.status === 'PUBLISHED').length >= FREE_ACTIVE_OFFERS;

/** What the scheduled jobs of job-service do: publish the offers whose date has come (BE-JOB-14), close those past their deadline. */
export function closeExpiredJobs() {
  let changed = false;
  for (const job of db.jobs) {
    if (job.status === 'DRAFT' && job.publishAt && job.publishAt <= now() && !job.pendingApproval) {
      job.publishAt = null;
      if (!deadlinePassed(job.applicationDeadline) && !quotaReached(job.companyId)) {
        job.status = 'PUBLISHED';
        job.publishedAt ??= now();
      }
      job.updatedAt = now();
      changed = true;
    }
    if (job.status === 'PUBLISHED' && deadlinePassed(job.applicationDeadline)) {
      job.status = 'CLOSED';
      job.updatedAt = now();
      changed = true;
    }
  }
  if (changed) save();
}

/** BE-APP-09: the hiring team learns who the candidate is from the interview on. */
export const identityHidden = (application: Application) =>
  Boolean(application.anonymous) &&
  application.status !== 'INTERVIEW' &&
  application.status !== 'ACCEPTED' &&
  // Refused before any interview: the team never learns who it was.
  !(application.status === 'REJECTED' && application.statusHistory.some((h) => h.status === 'INTERVIEW'));

/** Hidden from a company by one application, unless another one already made the candidate known. */
export function hiddenFromCompany(companyId: string, candidateId: string) {
  const jobIds = new Set(db.jobs.filter((j) => j.companyId === companyId).map((j) => j.id));
  const made = db.applications.filter((a) => a.candidateId === candidateId && jobIds.has(a.jobId));
  return made.some(identityHidden) && !made.some((a) => !identityHidden(a) && a.status !== 'WITHDRAWN');
}

export function recruiterCompany(accountId: string) {
  return db.companies.find((c) => c.members.includes(accountId));
}

/** A recruiter only sees and changes what belongs to their own company. */
export function assertOwnsJob(accountId: string, jobId: string) {
  const company = recruiterCompany(accountId);
  if (!company || findJob(jobId).companyId !== company.id) throw new HttpError(403);
}

export function paginate<T>(rows: T[], page = 0, size = 20): PaginatedResponse<T> {
  const pageSize = Math.min(Math.max(size, 1), 50);
  return {
    content: clone(rows.slice(page * pageSize, (page + 1) * pageSize)),
    page,
    size: pageSize,
    totalElements: rows.length,
    totalPages: Math.ceil(rows.length / pageSize),
  };
}
