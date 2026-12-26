import { HttpError } from '../../lib/errors';
import { fillTemplate } from '../../lib/messageTemplate';
import type { CampaignRecipient, CampaignsApi, CompanyMessage, CompanyMessagesApi } from '../campaigns';
import type { StoredCampaign } from './seed';
import { clone, db, delay, findProfile, now, recruiterCompany, requireRole, save, uuid } from './store';
import { findable, mockTalentPoolApi, myCompanyId, searchResult } from './talents';

const QUIET_DAYS = 7;

const all = () => (db.campaigns ??= []);

function present({ companyId: _company, recipients, ...campaign }: StoredCampaign) {
  return clone({
    ...campaign,
    recipients: recipients.length,
    read: recipients.filter((r) => r.readAt).length,
    interested: recipients.filter((r) => r.reply === 'INTERESTED').length,
    declined: recipients.filter((r) => r.reply === 'DECLINED').length,
  });
}

const rank = (r: Pick<CampaignRecipient, 'reply'>) => (r.reply === 'INTERESTED' ? 0 : r.reply === 'DECLINED' ? 1 : 2);

export const mockCampaignsApi: CampaignsApi = {
  async list() {
    await delay();
    const companyId = myCompanyId();
    return all().filter((c) => c.companyId === companyId).sort((a, b) => b.sentAt.localeCompare(a.sentAt)).map(present);
  },

  async send({ listId, tag, jobId, subject, message }) {
    const companyId = myCompanyId();
    const list = db.talentLists.find((l) => l.id === listId && l.companyId === companyId);
    if (!list) throw new HttpError(404, 'Liste introuvable.');
    const chosen = (await mockTalentPoolApi.candidates(listId)).filter((t) => !tag || t.tags.includes(tag)).map((t) => t.candidate.id);
    const since = new Date(Date.now() - QUIET_DAYS * 86_400_000).toISOString();
    const recent = new Set(all().filter((c) => c.companyId === companyId && c.sentAt > since).flatMap((c) => c.recipients.map((r) => r.candidateId)));
    const kept = chosen.filter((id) => !recent.has(id));
    if (!kept.length) {
      throw new HttpError(409, chosen.length ? 'Vous avez déjà écrit à ces candidats il y a moins de sept jours.' : 'Aucun candidat dans cette sélection.');
    }
    const campaign: StoredCampaign = {
      id: uuid(), companyId, listName: list.name, tag, jobId, subject: subject.trim(), message: message.trim(), sentAt: now(),
      recipients: kept.map((candidateId) => ({ id: uuid(), candidateId, readAt: null, reply: null, replyText: null, repliedAt: null })),
    };
    all().push(campaign);
    save();
    return { campaign: present(campaign), skipped: chosen.length - kept.length };
  },

  async recipients(campaignId) {
    await delay();
    const companyId = recruiterCompany(requireRole('RECRUITER').id)?.id;
    const campaign = all().find((c) => c.id === campaignId && c.companyId === companyId);
    if (!campaign) throw new HttpError(404, 'Message introuvable.');
    return campaign.recipients
      .map(({ candidateId, ...r }) => {
        const profile = findProfile(candidateId);
        return clone({ ...r, candidate: findable(campaign.companyId, profile) ? searchResult(profile) : null });
      })
      .sort((a, b) => rank(a) - rank(b) || (b.readAt ?? '').localeCompare(a.readAt ?? ''));
  },
};

/** What the candidate received, also in their data export. */
export function messagesOf(candidateId: string): CompanyMessage[] {
  const prenom = findProfile(candidateId)?.firstName;
  return all()
    .flatMap((c) =>
      c.recipients
        .filter((r) => r.candidateId === candidateId)
        .map(({ candidateId: _candidate, ...r }) => ({
          ...clone(r),
          companyId: c.companyId,
          company: db.companies.find((company) => company.id === c.companyId)?.name ?? null,
          subject: c.subject,
          message: fillTemplate(c.message, { prenom }),
          jobId: c.jobId,
          sentAt: c.sentAt,
        })),
    )
    .sort((a, b) => b.sentAt.localeCompare(a.sentAt));
}

export function forgetMessages(candidateId: string) {
  for (const campaign of all()) campaign.recipients = campaign.recipients.filter((r) => r.candidateId !== candidateId);
}

function mine(id: string) {
  const account = requireRole('CANDIDATE');
  const found = all().flatMap((c) => c.recipients).find((r) => r.id === id && r.candidateId === account.id);
  if (!found) throw new HttpError(404, 'Message introuvable.');
  return found;
}

export const mockCompanyMessagesApi: CompanyMessagesApi = {
  async received() {
    await delay();
    return messagesOf(requireRole('CANDIDATE').id);
  },
  async markRead(id) {
    mine(id).readAt ??= now();
    save();
  },
  async reply(id, reply, text) {
    await delay();
    const message = mine(id);
    Object.assign(message, { reply, replyText: text?.trim() || null, repliedAt: now(), readAt: message.readAt ?? now() });
    save();
  },
};
