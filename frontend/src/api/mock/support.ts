import { HttpError } from '../../lib/errors';
import type { SupportRequest } from '../../types';
import type { SupportApi } from '../support';
import { audit, clone, db, delay, findJob, now, requireRole, save, uuid } from './store';

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const PAGE = 20;

/** Same maximum lengths as dashboard-service and job-service. */
function maxLength(text: string, max: number) {
  if (text.length > max) throw new HttpError(400, `${max} caractères au plus.`);
}

export const mockSupportApi: SupportApi = {
  async faq(query = '') {
    await delay(150);
    requireRole('CANDIDATE', 'RECRUITER', 'ADMIN');
    const words = fold(query).split(/\s+/).filter(Boolean);
    return clone(db.faq.filter((a) => words.every((w) => fold(`${a.question} ${a.answer}`).includes(w))).sort((a, b) => a.question.localeCompare(b.question)));
  },
  async saveArticle({ id, question, answer }) {
    await delay();
    requireRole('ADMIN');
    if (!question.trim() || !answer.trim()) throw new HttpError(400, 'La question et la réponse sont obligatoires.');
    maxLength(question, 200);
    maxLength(answer, 5000);
    let article = db.faq.find((a) => a.id === id);
    if (id && !article) throw new HttpError(404, 'Article introuvable.');
    if (!article) {
      article = { id: uuid(), question: '', answer: '', updatedAt: '' };
      db.faq.push(article);
    }
    Object.assign(article, { question: question.trim(), answer: answer.trim(), updatedAt: now() });
    save();
    return clone(article);
  },
  async removeArticle(id) {
    await delay();
    requireRole('ADMIN');
    db.faq = db.faq.filter((a) => a.id !== id);
    save();
  },
  async send(subject, message) {
    await delay();
    const account = requireRole('CANDIDATE', 'RECRUITER');
    if (!subject.trim() || !message.trim()) throw new HttpError(400, 'Le sujet et le message sont obligatoires.');
    maxLength(subject, 150);
    maxLength(message, 3000);
    if (db.supportRequests.filter((r) => r.authorId === account.id && r.status !== 'RESOLVED').length >= 10) {
      throw new HttpError(409, 'Vous avez déjà 10 demandes en cours : attendez notre réponse.');
    }
    const request: SupportRequest = {
      id: uuid(),
      authorId: account.id,
      authorRole: account.role,
      subject: subject.trim(),
      message: message.trim(),
      status: 'OPEN',
      reply: null,
      createdAt: now(),
      repliedAt: null,
    };
    db.supportRequests.unshift(request);
    save();
    return clone(request);
  },
  async mine() {
    await delay(150);
    const account = requireRole('CANDIDATE', 'RECRUITER');
    return clone(db.supportRequests.filter((r) => r.authorId === account.id));
  },
  async requests(status, page = 0) {
    await delay();
    requireRole('ADMIN');
    const rows = db.supportRequests.filter((r) => !status || r.status === status);
    return { content: clone(rows.slice(page * PAGE, (page + 1) * PAGE)), page, size: PAGE, totalElements: rows.length, totalPages: Math.ceil(rows.length / PAGE) };
  },
  async handle(id, status, reply) {
    await delay();
    const admin = requireRole('ADMIN');
    const request = db.supportRequests.find((r) => r.id === id);
    if (!request) throw new HttpError(404, 'Demande introuvable.');
    maxLength(reply, 3000);
    request.status = status;
    if (reply.trim()) Object.assign(request, { reply: reply.trim(), repliedAt: now() });
    audit('SUPPORT_REQUEST_HANDLED', 'SupportRequest', id, admin.id);
    save();
    return clone(request);
  },
  async reportJob(jobId, reason, comment) {
    await delay();
    const account = requireRole('CANDIDATE');
    maxLength(comment, 1000);
    if (findJob(jobId).status !== 'PUBLISHED') throw new HttpError(404, 'Offre introuvable.');
    if (db.jobReports.some((r) => r.jobId === jobId && r.candidateId === account.id)) throw new HttpError(409, 'Vous avez déjà signalé cette offre.');
    db.jobReports.unshift({ jobId, candidateId: account.id, reason, comment: comment.trim() || null, createdAt: now(), closed: false });
    save();
  },
  async reportedJobs() {
    await delay();
    requireRole('ADMIN');
    // Moderating an offer closes its reports, as in the backend.
    return clone(
      db.jobs
        .filter((j) => j.status !== 'MODERATED')
        .map((j) => {
          const reports = db.jobReports.filter((r) => r.jobId === j.id && !r.closed);
          return {
            jobId: j.id,
            title: j.title,
            companyId: j.companyId,
            status: j.status,
            count: reports.length,
            reports: reports.map(({ reason, comment, createdAt }) => ({ reason, comment, createdAt })),
          };
        })
        .filter((j) => j.count > 0)
        .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title)),
    );
  },
  async dismissReports(jobId) {
    await delay();
    const admin = requireRole('ADMIN');
    const open = db.jobReports.filter((r) => r.jobId === jobId && !r.closed);
    if (!open.length) throw new HttpError(404, 'Aucun signalement en attente pour cette offre.');
    open.forEach((r) => (r.closed = true));
    audit('JOB_REPORTS_DISMISSED', 'Job', jobId, admin.id);
    save();
  },
};
