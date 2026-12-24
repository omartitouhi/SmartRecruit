import { HttpError } from '../../lib/errors';
import type { MessagesApi } from '../messages';
import { assertOwnsJob, clone, db, delay, now, recruiterCompany, requireRole, save, uuid } from './store';

function participant(applicationId: string) {
  const account = requireRole('CANDIDATE', 'RECRUITER');
  const application = db.applications.find((a) => a.id === applicationId);
  if (!application) throw new HttpError(404, 'Candidature introuvable.');
  if (account.role === 'RECRUITER') assertOwnsJob(account.id, application.jobId);
  else if (application.candidateId !== account.id) throw new HttpError(403, 'Cette candidature ne vous appartient pas.');
  return { account, open: application.status !== 'WITHDRAWN' && application.status !== 'REJECTED' };
}

function myCompanyId() {
  const company = recruiterCompany(requireRole('RECRUITER').id);
  if (!company) throw new HttpError(403, 'Rejoignez d’abord une entreprise.');
  return company.id;
}

export const mockMessagesApi: MessagesApi = {
  async thread(applicationId) {
    await delay(180);
    const { account, open } = participant(applicationId);
    return {
      open,
      messages: db.messages
        .filter((m) => m.applicationId === applicationId)
        .map(({ id, senderId, fromCandidate, content, sentAt }) => ({
          id,
          senderId: account.role === 'CANDIDATE' && !fromCandidate ? null : senderId,
          fromCandidate,
          content,
          sentAt,
        })),
    };
  },
  async send(applicationId, content) {
    await delay();
    const { account, open } = participant(applicationId);
    if (!open) throw new HttpError(409, 'Cette candidature est terminée : la conversation est en lecture seule.');
    if (!content.trim() || content.trim().length > 2000) throw new HttpError(400, 'Requête invalide', { content: 'De 1 à 2000 caractères' });
    const signature = account.role === 'RECRUITER' ? db.recruiterSettings[account.id]?.signature : null;
    const signed = signature && !content.trim().endsWith(signature) ? `${content.trim()}\n\n${signature}` : content.trim();
    const text = signed.length > 2000 ? content.trim() : signed;
    const message = { id: uuid(), senderId: account.id, fromCandidate: account.role === 'CANDIDATE', content: text, sentAt: now() };
    db.messages.push({ ...message, applicationId });
    save();
    return message;
  },
  async templates() {
    await delay(150);
    const companyId = myCompanyId();
    return clone(db.messageTemplates.filter((t) => t.companyId === companyId).sort((a, b) => a.name.localeCompare(b.name)));
  },
  async saveTemplate({ id, name, content }) {
    await delay();
    const companyId = myCompanyId();
    if (!name.trim() || !content.trim()) throw new HttpError(400, 'Le nom et le texte sont obligatoires.');
    if (name.length > 100 || content.length > 2000) throw new HttpError(400, 'Le nom est limité à 100 caractères, le texte à 2000.');
    let template = db.messageTemplates.find((t) => t.id === id && t.companyId === companyId);
    if (id && !template) throw new HttpError(404, 'Modèle introuvable.');
    if (!template) {
      if (db.messageTemplates.filter((t) => t.companyId === companyId).length >= 50) throw new HttpError(409, 'Une entreprise a 50 modèles au plus.');
      template = { id: uuid(), companyId, name: '', content: '', updatedAt: '' };
      db.messageTemplates.push(template);
    }
    Object.assign(template, { name: name.trim(), content: content.trim(), updatedAt: now() });
    save();
    return clone(template);
  },
  async removeTemplate(id) {
    await delay();
    const companyId = myCompanyId();
    if (!db.messageTemplates.some((t) => t.id === id && t.companyId === companyId)) throw new HttpError(404, 'Modèle introuvable.');
    db.messageTemplates = db.messageTemplates.filter((t) => t.id !== id);
    save();
  },
};
