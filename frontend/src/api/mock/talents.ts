import { HttpError } from '../../lib/errors';
import { recruiterView } from '../../lib/profile';
import type { CandidateProfile, CandidateSearchResult } from '../../types';
import type { SourcingApi, TalentPoolApi } from '../talents';
import { computeMatch } from './scoring';
import { assertOwnsJob, clone, db, delay, findJob, findProfile, hiddenFromCompany, now, recruiterCompany, requireRole, save, uuid } from './store';

const MAX_LISTS = 50;
const NOT_FINDABLE = 'Ce candidat n’est pas dans la CVthèque.';

/** What the talent search shows of a candidate: no contact details. */
export function searchResult(profile: CandidateProfile): CandidateSearchResult {
  const p = recruiterView(profile);
  return {
    id: p.id,
    firstName: p.firstName,
    lastName: p.lastName,
    headline: p.headline ?? null,
    location: p.location,
    photoUrl: p.photoUrl ?? null,
    skills: p.skills,
    targetTitles: p.preferences?.targetTitles ?? [],
    availability: p.preferences?.availability ?? null,
  };
}

export const findable = (companyId: string, profile: CandidateProfile | undefined): profile is CandidateProfile =>
  Boolean(profile?.visibility?.searchable) && !hiddenFromCompany(companyId, profile!.id);

export function myCompanyId() {
  const company = recruiterCompany(requireRole('RECRUITER').id);
  if (!company) throw new HttpError(403, 'Rattachez-vous d’abord à une entreprise.');
  return company.id;
}

function myList(listId: string) {
  const companyId = myCompanyId();
  const list = db.talentLists.find((l) => l.id === listId && l.companyId === companyId);
  if (!list) throw new HttpError(404, 'Liste introuvable.');
  return list;
}

type StoredList = (typeof db.talentLists)[number];

const visible = (list: StoredList) => list.entries.filter((e) => findable(list.companyId, findProfile(e.candidateId)));

const present = (list: StoredList) => ({
  id: list.id,
  name: list.name,
  candidates: visible(list).length,
  tags: [...new Set(visible(list).flatMap((e) => e.tags))].sort((a, b) => a.localeCompare(b)),
});

function cleanName(name: string) {
  if (!name.trim()) throw new HttpError(400, 'Requête invalide', { name: 'Le nom est obligatoire' });
  if (name.length > 80) throw new HttpError(400, 'Requête invalide', { name: '80 caractères au plus' });
  return name.trim();
}

export const mockTalentPoolApi: TalentPoolApi = {
  async lists() {
    await delay();
    const companyId = myCompanyId();
    return db.talentLists.filter((l) => l.companyId === companyId).sort((a, b) => a.name.localeCompare(b.name)).map(present);
  },
  async create(name) {
    await delay();
    const companyId = myCompanyId();
    if (db.talentLists.filter((l) => l.companyId === companyId).length >= MAX_LISTS) {
      throw new HttpError(409, `${MAX_LISTS} listes au plus : supprimez-en une.`);
    }
    const list = { id: uuid(), companyId, name: cleanName(name), entries: [] };
    db.talentLists.push(list);
    save();
    return present(list);
  },
  async rename(listId, name) {
    await delay();
    myList(listId).name = cleanName(name);
    save();
  },
  async remove(listId) {
    await delay();
    const list = myList(listId);
    db.talentLists = db.talentLists.filter((l) => l !== list);
    save();
  },
  async candidates(listId) {
    await delay();
    return visible(myList(listId))
      .sort((a, b) => b.addedAt.localeCompare(a.addedAt))
      .map((e) => clone({ candidate: searchResult(findProfile(e.candidateId)!), tags: e.tags, addedAt: e.addedAt }));
  },
  async put(listId, candidateId, tags) {
    await delay();
    const list = myList(listId);
    if (!findable(list.companyId, findProfile(candidateId))) throw new HttpError(404, NOT_FINDABLE);
    const entry = list.entries.find((e) => e.candidateId === candidateId);
    if (entry) entry.tags = [...tags];
    else list.entries.push({ candidateId, tags: [...tags], addedAt: now() });
    save();
  },
  async removeCandidate(listId, candidateId) {
    await delay();
    const list = myList(listId);
    list.entries = list.entries.filter((e) => e.candidateId !== candidateId);
    save();
  },
};

/** Out of every list as soon as the candidate opts out or deletes their account. */
export function forgetTalent(candidateId: string) {
  for (const list of db.talentLists) list.entries = list.entries.filter((e) => e.candidateId !== candidateId);
}

export const mockSourcingApi: SourcingApi = {
  async recommended(jobId) {
    await delay();
    const account = requireRole('RECRUITER');
    assertOwnsJob(account.id, jobId);
    const job = findJob(jobId);
    return db.profiles
      .filter((p) => findable(job.companyId, p) && p.cvUrl)
      .map((profile) => {
        const match = computeMatch(profile, job);
        const wanted = job.requiredSkills.map((s) => s.name.toLowerCase());
        return {
          candidate: searchResult(profile),
          score: match.score,
          matchedSkills: profile.skills.map((s) => s.name).filter((name) => wanted.includes(name.toLowerCase())),
          explanation: match.criteria[0]?.explanation ?? '',
          invited: db.jobInvitations.some((i) => i.jobId === jobId && i.candidateId === profile.id),
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 20);
  },
  async invite(jobId, candidateId) {
    await delay();
    const account = requireRole('RECRUITER');
    assertOwnsJob(account.id, jobId);
    const job = findJob(jobId);
    if (job.status !== 'PUBLISHED') throw new HttpError(409, 'Publiez l’offre avant d’inviter des candidats.');
    if (!findable(job.companyId, findProfile(candidateId))) throw new HttpError(404, NOT_FINDABLE);
    if (db.jobInvitations.some((i) => i.jobId === jobId && i.candidateId === candidateId)) {
      throw new HttpError(409, 'Ce candidat a déjà été invité à postuler à cette offre.');
    }
    db.jobInvitations.push({ jobId, candidateId, invitedAt: now() });
    save();
  },
};
