import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_LETTER, draftFromJob, toTerms } from '../../lib/offers';
import { isoDay } from '../../lib/format';
import { EMAIL, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { mockCandidatesApi } from './candidates';
import { mockOffersApi as offers } from './offers';
import { buildPersonalDataArchive } from './personalData';
import { db } from './store';

beforeEach(resetDb);

const terms = () => ({ ...toTerms(draftFromJob(db.jobs[0])), salary: 3600 });

/** The candidate of the demo, accepted by the demo company. */
function accepted() {
  const me = db.accounts.find((a) => a.email === EMAIL.candidate)!;
  const application = db.applications.find((a) => a.candidateId === me.id && a.status === 'RECEIVED')!;
  Object.assign(application, { status: 'ACCEPTED', jobId: db.jobs[0].id });
  return application;
}

async function sent() {
  const application = accepted();
  loginAs(EMAIL.recruiter);
  const draft = await offers.create(application.id, { terms: terms(), content: DEFAULT_LETTER });
  return offers.submit(draft.id, 1);
}

async function signed() {
  const letter = await sent();
  loginAs(EMAIL.candidate);
  await offers.accept(letter.id, 1);
  return offers.sign(letter.id, 1, 'Amira Test');
}

describe('mock offer letters (BE-OFFER-01 to 03)', () => {
  it('shares templates in the company', async () => {
    loginAs(EMAIL.recruiter);
    expect(await offers.templates()).toHaveLength(1);
    const saved = await offers.saveTemplate({ name: ' CDD ', content: 'Bonjour' });
    expect(await offers.saveTemplate({ ...saved, name: 'CDD court' })).toMatchObject({ id: saved.id, name: 'CDD court' });
    expect(await statusOf(offers.saveTemplate({ name: '', content: 'x' }))).toBe(400);
    expect(await statusOf(offers.saveTemplate({ id: 'nope', name: 'x', content: 'x' }))).toBe(404);
    await offers.removeTemplate(saved.id);
    expect(await offers.templates()).toHaveLength(1);
    loginAsNew('RECRUITER');
    expect(await statusOf(offers.templates())).toBe(403);
    expect(await offers.letters()).toEqual([]);
    expect(await offers.onboardings()).toEqual([]);
  });

  it('makes one offer at a time to an accepted candidate', async () => {
    const application = accepted();
    loginAs(EMAIL.recruiter);
    const other = db.applications.find((a) => a.status === 'INTERVIEW' && a.jobId === db.jobs[0].id)!;
    expect(await statusOf(offers.create(other.id, { terms: terms(), content: 'x' }))).toBe(409);
    expect(await statusOf(offers.create('nope', { terms: terms(), content: 'x' }))).toBe(404);
    const draft = await offers.create(application.id, { terms: terms(), content: 'Bonjour {prime}' });
    expect(await statusOf(offers.create(application.id, { terms: terms(), content: 'x' }))).toBe(409);
    expect(await statusOf(offers.submit(draft.id, 1))).toBe(400);
    expect(await statusOf(offers.pdf(draft.id))).toBe(409);
    expect(await statusOf(offers.withdraw(draft.id, 'x'))).toBe(409);
    await offers.edit(draft.id, { terms: { ...terms(), answerBy: isoDay(-1) }, content: 'Bonjour' });
    expect(await statusOf(offers.submit(draft.id, 1))).toBe(409);
    expect(await statusOf(offers.submit(draft.id, 2))).toBe(409);
    loginAs(EMAIL.candidate);
    expect(await offers.mine()).toEqual([]);
    expect(await statusOf(offers.accept(draft.id, 1))).toBe(404);
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(offers.remove(draft.id))).toBe(403);
    loginAs(EMAIL.recruiter);
    await offers.remove(draft.id);
    expect(await offers.letters(application.id)).toEqual([]);
  });

  it('asks an owner before a member sends', async () => {
    const application = accepted();
    const company = db.companies.find((c) => c.id === db.jobs[0].companyId)!;
    const member = loginAsNew('RECRUITER');
    company.members.push(member.id);
    company.owners = [db.accounts.find((a) => a.email === EMAIL.recruiter)!.id];
    const draft = await offers.create(application.id, { terms: terms(), content: DEFAULT_LETTER });
    expect((await offers.submit(draft.id, 1)).status).toBe('PENDING_APPROVAL');
    expect(await statusOf(offers.approve(draft.id, 1, true))).toBe(403);
    expect(await statusOf(offers.saveChecklist([]))).toBe(403);
    loginAs(EMAIL.recruiter);
    expect(await statusOf(offers.approve(draft.id, 1, false))).toBe(400);
    expect((await offers.approve(draft.id, 1, false, 'Salaire ?')).status).toBe('DRAFT');
    expect(await statusOf(offers.approve(draft.id, 1, true))).toBe(409);
    await offers.submit(draft.id, 1);
    loginAs(EMAIL.candidate);
    const [mine] = await offers.mine();
    expect(mine.history.map((e) => [e.type, e.actorId])).toEqual([['SENT', null]]);
  });

  it('negotiates, revises, keeps or withdraws', async () => {
    const letter = await sent();
    expect(await statusOf(offers.reply(letter.id, 'x'))).toBe(409);
    expect(await statusOf(offers.remove(letter.id))).toBe(409);
    loginAs(EMAIL.candidate);
    const wish = { message: 'Plus tard ?', salary: 4000, startDate: null };
    expect(await statusOf(offers.negotiate(letter.id, 1, { ...wish, message: ' ' }))).toBe(400);
    expect((await offers.negotiate(letter.id, 1, wish)).status).toBe('NEGOTIATING');
    loginAs(EMAIL.recruiter);
    expect((await offers.reply(letter.id, 'Non')).status).toBe('SENT');
    await offers.edit(letter.id, { terms: { ...terms(), salary: 4000 }, content: DEFAULT_LETTER });
    loginAs(EMAIL.candidate);
    expect((await offers.mine())[0]).toMatchObject({ status: 'REVISING', terms: { salary: 3600 } });
    expect(await statusOf(offers.accept(letter.id, 1))).toBe(409);
    loginAs(EMAIL.recruiter);
    await offers.submit(letter.id, 2);
    loginAs(EMAIL.candidate);
    expect(await statusOf(offers.accept(letter.id, 1))).toBe(409);
    expect((await offers.accept(letter.id, 2)).status).toBe('ACCEPTED');
    expect(await statusOf(offers.accept(letter.id, 2))).toBe(409);
    loginAs(EMAIL.recruiter);
    expect(await statusOf(offers.edit(letter.id, { terms: terms(), content: 'x' }))).toBe(409);
    expect((await offers.withdraw(letter.id, 'Poste supprimé')).status).toBe('WITHDRAWN');
    expect(await statusOf(offers.withdraw(letter.id, 'x'))).toBe(409);
    loginAs(EMAIL.candidate);
    expect(await statusOf(offers.decline(letter.id, ''))).toBe(409);
  });

  it('refuses an expired offer, which can still be declined', async () => {
    const letter = await sent();
    db.offerLetters.find((l) => l.id === letter.id)!.sent!.terms.answerBy = isoDay(-1);
    loginAs(EMAIL.candidate);
    expect((await offers.mine())[0].expired).toBe(true);
    expect(await statusOf(offers.accept(letter.id, 1))).toBe(409);
    expect((await offers.decline(letter.id, 'Trop tard')).status).toBe('DECLINED');
  });
});

describe('mock arrivals (BE-OFFER-04)', () => {
  it('collects documents and tasks after the signature', async () => {
    const letter = await signed();
    expect(await statusOf(offers.sign(letter.id, 1, 'Amira Test'))).toBe(409);
    expect((await offers.pdf(letter.id)).type).toBe('application/pdf');
    const [arrival] = await offers.myOnboardings();
    expect(arrival.items).toHaveLength(3);
    const [first] = arrival.items;
    expect(await statusOf(offers.download(first.id))).toBe(404);
    expect(await statusOf(offers.complete(first.id, true))).toBe(409);
    const file = new File(['%PDF-1.4'], 'cin.pdf', { type: 'application/pdf' });
    expect(await offers.upload(first.id, file)).toMatchObject({ status: 'SUBMITTED', fileName: 'cin.pdf' });
    expect(buildPersonalDataArchive(db.offerLetters.at(-1)!.candidateId, null)).toMatchObject({ offerLetters: [{ status: 'SIGNED' }], onboardings: [{ items: [{}, {}, {}] }] });

    loginAs(EMAIL.recruiter);
    const [team] = await offers.onboardings(letter.applicationId);
    expect(team).toMatchObject({ canReadDocuments: true });
    expect((await offers.download(first.id)).type).toBe('application/pdf');
    expect(await statusOf(offers.review(first.id, false))).toBe(400);
    expect(await offers.review(first.id, false, 'Illisible')).toMatchObject({ status: 'TODO', comment: 'Illisible', fileName: null });
    expect(await statusOf(offers.review(first.id, true))).toBe(409);
    const task = team.items.find((i) => !i.forCandidate)!;
    expect((await offers.complete(task.id, true)).status).toBe('DONE');
    expect((await offers.complete(task.id, false)).completedAt).toBeNull();

    const request = { kind: 'TASK' as const, title: 'Déjeuner', description: null, forCandidate: false, assigneeId: null, dueOn: isoDay(30) };
    const added = await offers.addItem(team.id, request);
    expect(added.forCandidate).toBe(false);
    expect((await offers.addItem(team.id, { ...request, kind: 'DOCUMENT' })).forCandidate).toBe(true);
    expect(await statusOf(offers.addItem(team.id, { ...request, title: ' ' }))).toBe(400);
    expect(await statusOf(offers.addItem('nope', request))).toBe(404);
    loginAs(EMAIL.candidate);
    expect(await statusOf(offers.complete(added.id, true))).toBe(404);
    await offers.upload(first.id, file);
    loginAs(EMAIL.recruiter);
    expect((await offers.review(first.id, true)).status).toBe('DONE');
    loginAs(EMAIL.candidate);
    expect(await statusOf(offers.upload(first.id, file))).toBe(409);
    loginAs(EMAIL.recruiter);
    await offers.removeItem(first.id);
    expect(db.hiringFiles).toEqual({});
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(offers.removeItem(added.id))).toBe(403);
  });

  it('follows the checklist of the company', async () => {
    loginAs(EMAIL.recruiter);
    const standard = await offers.checklist();
    expect(standard).toHaveLength(6);
    expect(await statusOf(offers.saveChecklist([{ ...standard[0], title: '' }]))).toBe(400);
    await offers.saveChecklist([{ ...standard[0], forCandidate: false }, { ...standard[3], dueDays: 2 }]);
    expect((await offers.checklist())[0].forCandidate).toBe(true);
    const letter = await signed();
    loginAs(EMAIL.recruiter);
    const [{ items, startDate }] = await offers.onboardings();
    expect(items.map((i) => i.dueOn > startDate)).toEqual([false, true]);
    loginAs(EMAIL.candidate);
    await mockCandidatesApi.deleteMyAccount();
    expect(db.offerLetters.some((l) => l.id === letter.id)).toBe(false);
    expect(db.onboardings).toEqual([]);
  });
});
