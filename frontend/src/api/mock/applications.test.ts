import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EMAIL, jobByTitle, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { mockApplicationsApi as applications } from './applications';
import { mockCandidatesApi } from './candidates';
import { mockEventsApi } from './events';
import { db } from './store';

const backend = () => jobByTitle('Développeur·se backend');

beforeEach(resetDb);
afterEach(() => vi.useRealTimers());

describe('mock apply', () => {
  it('creates a RECEIVED application with its history and no score yet', async () => {
    const candidate = loginAs(EMAIL.candidate);
    const created = await applications.apply(backend().id);
    expect(created).toMatchObject({ status: 'RECEIVED', candidateId: candidate.id, matchScore: null });
    expect(created.statusHistory).toEqual([expect.objectContaining({ status: 'RECEIVED', changedBy: candidate.id })]);
  });

  it('scores the application in the background', async () => {
    vi.useFakeTimers();
    loginAs(EMAIL.candidate);
    const created = await applications.apply(backend().id);
    await vi.advanceTimersByTimeAsync(2000);
    const [mine] = await applications.mine();
    expect(mine.id).toBe(created.id);
    expect(mine.matchScore?.score).toBeGreaterThan(0);
    expect(mine.matchScore?.criteria.length).toBeGreaterThan(0);
  });

  it('answers 404 for an unknown offer and 409 for an offer that is not PUBLISHED', async () => {
    loginAs(EMAIL.candidate);
    expect(await statusOf(applications.apply('00000000-0000-0000-0000-000000000000'))).toBe(404);
    expect(await statusOf(applications.apply(jobByTitle('Stage data analyst').id))).toBe(409);
  });

  it('answers 422 without a profile or without a CV', async () => {
    loginAsNew('CANDIDATE');
    expect(await statusOf(applications.apply(backend().id))).toBe(422);
    const amira = loginAs(EMAIL.candidate);
    const profile = db.profiles.find((p) => p.id === amira.id);
    if (profile) profile.cvUrl = null;
    expect(await statusOf(applications.apply(backend().id))).toBe(422);
  });

  it('answers 409 for a duplicate, but allows applying again after a withdrawal', async () => {
    loginAs(EMAIL.candidate);
    const created = await applications.apply(backend().id);
    expect(await statusOf(applications.apply(backend().id))).toBe(409);
    await applications.withdraw(created.id);
    expect((await applications.apply(backend().id)).status).toBe('RECEIVED');
  });

  it('is reserved to candidates', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(applications.apply(backend().id))).toBe(403);
  });
});

describe('mock applications lists', () => {
  it('lists the candidate applications newest first, withdrawn ones included', async () => {
    loginAs(EMAIL.candidate);
    const created = await applications.apply(backend().id);
    await applications.withdraw(created.id);
    const mine = await applications.mine();
    expect(mine[0].id).toBe(created.id);
    expect(mine[0].status).toBe('WITHDRAWN');
    expect(mine.map((a) => a.appliedAt)).toEqual([...mine.map((a) => a.appliedAt)].sort().reverse());
  });

  it('ranks the received applications by score, unscored last, without withdrawn ones', async () => {
    const job = backend();
    const [first] = db.applications.filter((a) => a.jobId === job.id);
    first.matchScore = null;
    db.applications.find((a) => a.jobId === job.id && a.id !== first.id)!.status = 'WITHDRAWN';
    loginAs(EMAIL.recruiter);
    const list = await applications.forJob(job.id);
    expect(list.some((a) => a.status === 'WITHDRAWN')).toBe(false);
    const firstUnscored = list.findIndex((a) => !a.matchScore);
    expect(list.slice(firstUnscored).every((a) => !a.matchScore)).toBe(true);
    expect(list.some((a) => a.id === first.id)).toBe(true);
    const scores = list.slice(0, firstUnscored).map((a) => a.matchScore?.score ?? 0);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it('answers 403 to another company and 404 for an unknown offer, and lets an admin read', async () => {
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(applications.forJob(backend().id))).toBe(403);
    loginAs(EMAIL.admin);
    expect((await applications.forJob(backend().id)).length).toBeGreaterThan(0);
    expect(await statusOf(applications.forJob('00000000-0000-0000-0000-000000000000'))).toBe(404);
    loginAs(EMAIL.candidate);
    expect(await statusOf(applications.forJob(backend().id))).toBe(403);
  });
});

describe('mock application status', () => {
  const find = (status: string) => db.applications.find((a) => a.jobId === backend().id && a.status === status)!;

  it('follows the allowed transitions and records the history and an audit event', async () => {
    const target = find('RECEIVED');
    const recruiter = loginAs(EMAIL.recruiter);
    const updated = await applications.updateStatus(target.id, 'IN_REVIEW');
    expect(updated.status).toBe('IN_REVIEW');
    expect(updated.statusHistory.at(-1)).toMatchObject({ status: 'IN_REVIEW', changedBy: recruiter.id });
    expect(db.audit[0]).toMatchObject({ action: 'APPLICATION_STATUS_CHANGED', resourceId: target.id, actorId: recruiter.id });
  });

  it('answers 400 for a skipped step, a decided application or WITHDRAWN', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(applications.updateStatus(find('RECEIVED').id, 'INTERVIEW'))).toBe(400);
    expect(await statusOf(applications.updateStatus(find('ACCEPTED').id, 'REJECTED'))).toBe(400);
    expect(await statusOf(applications.updateStatus(find('RECEIVED').id, 'WITHDRAWN'))).toBe(400);
  });

  it('answers 403 to candidates and other companies, 404 for an unknown application', async () => {
    const target = find('RECEIVED');
    loginAs(EMAIL.candidate);
    expect(await statusOf(applications.updateStatus(target.id, 'IN_REVIEW'))).toBe(403);
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(applications.updateStatus(target.id, 'IN_REVIEW'))).toBe(403);
    expect(await statusOf(applications.updateStatus('00000000-0000-0000-0000-000000000000', 'IN_REVIEW'))).toBe(404);
  });
});

describe('mock withdraw', () => {
  it('withdraws from RECEIVED or IN_REVIEW and records it', async () => {
    const amira = loginAs(EMAIL.candidate);
    const received = db.applications.find((a) => a.candidateId === amira.id && a.status === 'RECEIVED')!;
    await applications.withdraw(received.id);
    expect(received.status).toBe('WITHDRAWN');
    expect(received.statusHistory.at(-1)?.status).toBe('WITHDRAWN');
  });

  it('answers 409 once the application is further along', async () => {
    const amira = loginAs(EMAIL.candidate);
    const interview = db.applications.find((a) => a.candidateId === amira.id && a.status === 'INTERVIEW')!;
    expect(await statusOf(applications.withdraw(interview.id))).toBe(409);
  });

  it('answers 403 for somebody else application and 404 for an unknown one', async () => {
    loginAs(EMAIL.skander);
    const amira = db.accounts.find((a) => a.email === EMAIL.candidate)!;
    const hers = db.applications.find((a) => a.candidateId === amira.id)!;
    expect(await statusOf(applications.withdraw(hers.id))).toBe(403);
    expect(await statusOf(applications.withdraw('00000000-0000-0000-0000-000000000000'))).toBe(404);
  });
});

describe('mock match preview', () => {
  it('returns the explained score once the CV is analysed', async () => {
    loginAs(EMAIL.candidate);
    const match = await applications.matchPreview(backend().id);
    expect(match.score).toBeGreaterThan(0);
    expect(match.criteria.map((c) => c.label)).toContain('Compétences techniques');
  });

  it('answers 422 until the CV is analysed, 404 for an unknown offer', async () => {
    const amira = loginAs(EMAIL.candidate);
    const profile = db.profiles.find((p) => p.id === amira.id)!;
    profile.cvAnalysisStatus = 'PENDING';
    expect(await statusOf(applications.matchPreview(backend().id))).toBe(422);
    profile.cvAnalysisStatus = 'DONE';
    expect(await statusOf(applications.matchPreview('00000000-0000-0000-0000-000000000000'))).toBe(404);
    loginAsNew('CANDIDATE');
    expect(await statusOf(applications.matchPreview(backend().id))).toBe(422);
  });

  it('lists the skills the candidate lacks', async () => {
    const amira = loginAs(EMAIL.candidate);
    const gap = await applications.skillGap(amira.id, backend().id);
    expect(gap.missingSkills).toEqual(expect.arrayContaining(['Kubernetes', 'GraphQL']));
    expect(gap.missingSkills).not.toContain('Java');
  });
});

const HOUR = 3_600_000;
const inHours = (n: number) => new Date(Date.now() + n * HOUR).toISOString();
/** The application of Skander: at the INTERVIEW stage, with a confirmed interview. */
const planned = () => db.applications.find((a) => a.jobId === backend().id && a.status === 'INTERVIEW')!;
const inReview = () => db.applications.find((a) => a.jobId === backend().id && a.status === 'IN_REVIEW')!;
const received = () => db.applications.find((a) => a.jobId === backend().id && a.status === 'RECEIVED')!;

describe('mock screening questions (BE-JOB-09)', () => {
  const question = { required: true, options: [] as string[], expectedAnswer: null };

  it('checks the answers and marks those out of criteria, for the team only', async () => {
    backend().screeningQuestions = [
      { ...question, id: 'q1', text: 'Permis ?', type: 'YES_NO', expectedAnswer: 'YES' },
      { ...question, id: 'q2', text: 'Ville ?', type: 'CHOICE', options: ['Tunis', 'Sfax'], required: false },
      { ...question, id: 'q3', text: 'Pourquoi ?', type: 'TEXT', required: false },
    ];
    loginAs(EMAIL.candidate);
    const apply = (answers: { questionId: string; answer: string }[]) => applications.apply(backend().id, undefined, answers);
    expect(await statusOf(apply([]))).toBe(400);
    expect(await statusOf(apply([{ questionId: 'q1', answer: 'MAYBE' }]))).toBe(400);
    expect(await statusOf(apply([{ questionId: 'q1', answer: 'YES' }, { questionId: 'q2', answer: 'Paris' }]))).toBe(400);
    const mine = await apply([{ questionId: 'q1', answer: 'NO' }, { questionId: 'q3', answer: ' Envie ' }]);
    expect(mine.outOfCriteria).toBeNull();
    expect(mine.screeningAnswers!.map((a) => [a.answer, a.matches])).toEqual([['NO', null], [null, null], ['Envie', null]]);
    loginAs(EMAIL.recruiter);
    const seen = (await applications.forJob(backend().id)).find((a) => a.id === mine.id)!;
    expect(seen.outOfCriteria).toBe(true);
    expect(seen.screeningAnswers![0].matches).toBe(false);
  });

  it('refuses a cover letter over 5000 characters (400)', async () => {
    loginAs(EMAIL.candidate);
    expect(await statusOf(applications.apply(backend().id, 'x'.repeat(5001)))).toBe(400);
  });
});

describe('mock anonymous offer (BE-APP-09)', () => {
  it('hides the name and the letter until the interview, then audits the reveal', async () => {
    backend().anonymous = true;
    loginAs(EMAIL.recruiter);
    const event = await mockEventsApi.save(undefined, {
      title: 'Forum', description: null, startsAt: new Date(Date.now() + 86400000).toISOString(), location: 'Tunis', onlineUrl: null, capacity: 5, jobIds: [],
    });
    loginAs(EMAIL.candidate);
    await mockEventsApi.register(event.id);
    await mockCandidatesApi.saveVisibility({ phone: true, location: true, expectedSalary: true, searchable: true });
    const { id } = await applications.apply(backend().id, 'Signé Amira');
    loginAs(EMAIL.recruiter);
    const inSearch = async () => (await mockCandidatesApi.search({})).content.some((c) => c.firstName === 'Amira');
    const registered = async () => (await mockEventsApi.registrations(event.id))[0];
    expect(await inSearch()).toBe(false);
    expect(await registered()).toMatchObject({ anonymous: true, candidateId: null, candidateName: null });
    const seen = async () => (await applications.forJob(backend().id)).find((a) => a.id === id)!;
    expect(await seen()).toMatchObject({ anonymous: true, coverLetter: null });
    expect(await (await applications.exportCsv(backend().id)).text()).not.toContain('Amira');
    await applications.updateStatus(id, 'IN_REVIEW');
    await applications.updateStatus(id, 'INTERVIEW');
    expect(await seen()).toMatchObject({ anonymous: false, coverLetter: 'Signé Amira' });
    expect(await inSearch()).toBe(true);
    expect(await registered()).toMatchObject({ anonymous: false, candidateName: 'Amira Trabelsi' });
    expect(db.audit.some((e) => e.action === 'IDENTITY_REVEALED' && e.resourceId === id)).toBe(true);
  });
});

describe('mock CSV export (BE-DASH-04)', () => {
  it('writes one line per application, erased accounts included, and is audited', async () => {
    received().matchScore = null;
    const { id } = loginAs(EMAIL.recruiter);
    const csv = await (await applications.exportCsv(backend().id)).text();
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toContain('Nom;Statut;Score;Date de candidature');
    expect(lines).toHaveLength(1 + (await applications.forJob(backend().id)).length);
    expect(csv).toContain('Skander Jaziri');
    expect(csv).toContain('Compte supprimé');
    expect(db.audit[0]).toMatchObject({ action: 'APPLICATIONS_EXPORTED', actorId: id, resourceId: backend().id });
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(applications.exportCsv(backend().id))).toBe(403);
  });
});

describe('mock referral (BE-APP-10)', () => {
  it('invites once per offer and is credited when the person applies', async () => {
    const { id } = loginAs(EMAIL.recruiter);
    expect(await applications.refer(backend().id, ` ${EMAIL.candidate.toUpperCase()} `)).toMatchObject({ email: EMAIL.candidate, referrerId: id });
    expect(await statusOf(applications.refer(backend().id, EMAIL.candidate))).toBe(409);
    const candidate = loginAs(EMAIL.candidate);
    expect((await applications.apply(backend().id)).referredBy).toBeNull();
    loginAs(EMAIL.recruiter);
    expect((await applications.forJob(backend().id)).find((a) => a.candidateId === candidate.id)?.referredBy).toBe(id);
  });

  it('checks the address and message (400), the offer (409) and its company (403)', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(applications.refer(backend().id, 'nope'))).toBe(400);
    expect(await statusOf(applications.refer(backend().id, 'a@b.tn', 'x'.repeat(1001)))).toBe(400);
    expect(await statusOf(applications.refer(jobByTitle('Stage data analyst').id, 'a@b.tn'))).toBe(409);
    expect(await statusOf(applications.refer(jobByTitle('Data engineer').id, 'a@b.tn'))).toBe(403);
  });
});

describe('mock status change details', () => {
  it('ends the message with the signature of the recruiter, when it fits (BE-COMP-09)', async () => {
    const { id } = loginAs(EMAIL.recruiter);
    db.recruiterSettings[id] = { signature: 'Sami Haddad', availability: [], mutedInApp: [], mutedEmail: [], language: 'fr', timeZone: 'Africa/Tunis' };
    const messageAfter = async (message?: string) => {
      const application = received();
      const { statusHistory } = await applications.updateStatus(application.id, 'IN_REVIEW', { message });
      db.applications.find((a) => a.id === application.id)!.status = 'RECEIVED';
      return statusHistory.at(-1)!.message;
    };
    expect(await messageAfter('Merci.')).toBe('Merci.\n\nSami Haddad');
    expect(await messageAfter('Merci. Sami Haddad')).toBe('Merci. Sami Haddad');
    expect(await messageAfter('x'.repeat(1995))).toHaveLength(1995);
    expect(await messageAfter()).toBeNull();
    expect(await statusOf(applications.updateStatus(received().id, 'IN_REVIEW', { message: 'x'.repeat(2001) }))).toBe(400);
  });

  it('records the reason of a refusal, with the missing skills when they are the reason (BE-APP-08)', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(applications.updateStatus(received().id, 'IN_REVIEW', { rejectionReason: 'SKILLS' }))).toBe(400);
    const refused = await applications.updateStatus(planned().id, 'REJECTED', { rejectionReason: 'SKILLS' });
    expect(refused.statusHistory.at(-1)).toMatchObject({ rejectionReason: 'SKILLS', missingSkills: expect.any(Array) });
    inReview().status = 'INTERVIEW';
    const other = await applications.updateStatus(planned().id, 'REJECTED', { rejectionReason: 'OTHER' });
    expect(other.statusHistory.at(-1)).not.toHaveProperty('missingSkills');
  });
});

describe('mock interview slots (BE-INT-01, BE-INT-02)', () => {
  const proposal = (hours: number[]) => ({ slots: hours.map(inHours), mode: 'PHONE' as const });

  it('is proposed by the company, confirmed once by the candidate, then exported to a calendar', async () => {
    const recruiter = loginAs(EMAIL.recruiter);
    const { interview } = await applications.proposeInterview(planned().id, proposal([50, 26]));
    expect(interview).toMatchObject({ status: 'PROPOSED', scheduledAt: null, durationMinutes: 60, location: null, proposedBy: recruiter.id });
    const [first] = interview!.slots!;
    expect(first.startsAt < interview!.slots![1].startsAt).toBe(true);
    expect(await statusOf(applications.interviewCalendar(planned().id))).toBe(409);

    loginAs(EMAIL.candidate);
    expect(await statusOf(applications.confirmInterview(planned().id, first.id))).toBe(403);
    expect(await statusOf(applications.interviewCalendar(planned().id))).toBe(403);
    loginAs(EMAIL.skander);
    expect(await statusOf(applications.confirmInterview(planned().id, 'nope'))).toBe(409);
    expect((await applications.confirmInterview(planned().id, first.id)).interview).toMatchObject({ status: 'CONFIRMED', scheduledAt: first.startsAt });
    expect(db.audit[0].action).toBe('INTERVIEW_CONFIRMED');
    expect(await statusOf(applications.confirmInterview(planned().id, first.id))).toBe(409);
    expect(await (await applications.interviewCalendar(planned().id)).text()).toContain('BEGIN:VEVENT');
    loginAs(EMAIL.recruiter);
    expect((await applications.interviewCalendar(planned().id)).type).toContain('text/calendar');
  });

  it('refuses a passed slot and an application without proposal (409)', async () => {
    loginAs(EMAIL.recruiter);
    const { interview } = await applications.proposeInterview(planned().id, proposal([26]));
    planned().interview!.slots![0].startsAt = inHours(-1);
    loginAs(EMAIL.skander);
    expect(await statusOf(applications.confirmInterview(planned().id, interview!.slots![0].id))).toBe(409);
    planned().interview = null;
    expect(await statusOf(applications.confirmInterview(planned().id, 's'))).toBe(409);
  });

  it('proposes at the interview stage only (409), with valid slots (400)', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(applications.proposeInterview(received().id, proposal([26])))).toBe(409);
    expect(await statusOf(applications.proposeInterview(planned().id, proposal([])))).toBe(400);
    expect(await statusOf(applications.proposeInterview(planned().id, proposal([-1])))).toBe(400);
  });

  it('cancels an interview once (409 after)', async () => {
    loginAs(EMAIL.recruiter);
    expect((await applications.cancelInterview(planned().id)).interview).toMatchObject({ status: 'CANCELLED', scheduledAt: null });
    expect(await statusOf(applications.cancelInterview(planned().id))).toBe(409);
    expect(await statusOf(applications.cancelInterview(received().id))).toBe(409);
  });

  it('lists the upcoming interviews of the company, soonest first', async () => {
    const sooner = inReview();
    Object.assign(sooner, { status: 'INTERVIEW', interview: { ...planned().interview!, scheduledAt: inHours(1) } });
    loginAs(EMAIL.recruiter);
    const upcoming = await applications.upcomingInterviews();
    expect(upcoming.map((i) => i.applicationId)[0]).toBe(sooner.id);
    expect(upcoming).toHaveLength(2);
    expect(upcoming[0]).toMatchObject({ jobId: backend().id, scheduledAt: sooner.interview!.scheduledAt });
    loginAsNew('RECRUITER');
    expect(await applications.upcomingInterviews()).toEqual([]);
  });
});

describe('mock slot suggestions (BE-INT-05)', () => {
  const available = (id: string, availability: { day: number; start: string; end: string }[]) => {
    db.recruiterSettings[id] = { signature: null, availability, mutedInApp: [], mutedEmail: [], language: 'fr', timeZone: 'Africa/Tunis' };
  };
  const everyDay = [1, 2, 3, 4, 5, 6, 7].map((day) => ({ day, start: '09:00', end: '11:30' }));

  it('fills the weekly availability from tomorrow on, 10 slots at most', async () => {
    const { id } = loginAs(EMAIL.recruiter);
    expect(await applications.suggestSlots(planned().id)).toEqual([]);
    available(id, everyDay);
    planned().interview = null;
    const slots = await applications.suggestSlots(planned().id);
    expect(slots).toHaveLength(10);
    expect(slots.slice(0, 2).map((s) => new Date(s).getHours())).toEqual([9, 10]);
    expect(new Date(slots[0]).toDateString()).toBe(new Date(Date.now() + 24 * HOUR).toDateString());
    // One day a week: three weeks are searched.
    available(id, [{ day: 1, start: '09:00', end: '10:00' }]);
    expect(await applications.suggestSlots(planned().id)).toHaveLength(3);
  });

  it('avoids the interviews this recruiter planned, not those of a colleague', async () => {
    const { id } = loginAs(EMAIL.recruiter);
    available(id, everyDay);
    const [first] = await applications.suggestSlots(planned().id);
    const interview = planned().interview!;
    Object.assign(interview, { status: 'CONFIRMED', scheduledAt: first, proposedBy: 'colleague' });
    expect(await applications.suggestSlots(planned().id)).toContain(first);
    interview.proposedBy = id;
    expect(await applications.suggestSlots(planned().id)).not.toContain(first);
  });

  it('needs the interview stage (409) and 15 to 480 minutes (400)', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(applications.suggestSlots(received().id))).toBe(409);
    expect(await statusOf(applications.suggestSlots(planned().id, 10))).toBe(400);
    expect(await statusOf(applications.suggestSlots(planned().id, 481))).toBe(400);
  });
});

describe('mock team notes (EXT-APP-03)', () => {
  it('lets only the author change or remove a note, within the same limits as a new one', async () => {
    loginAs(EMAIL.recruiter);
    const note = await applications.addNote(received().id, { content: ' Solide ', rating: 4 });
    expect(note).toMatchObject({ content: 'Solide', rating: 4 });
    expect(await applications.updateNote(received().id, note.id, { content: ' Très solide ' })).toMatchObject({ content: 'Très solide', rating: null });
    for (const bad of [{ content: ' ' }, { content: 'x'.repeat(2001) }, { content: 'x', rating: 6 }, { content: 'x', rating: 0 }]) {
      expect(await statusOf(applications.addNote(received().id, bad))).toBe(400);
      expect(await statusOf(applications.updateNote(received().id, note.id, bad))).toBe(400);
    }
    expect(await statusOf(applications.updateNote(received().id, 'nope', { content: 'x' }))).toBe(404);
    expect(await statusOf(applications.deleteNote(received().id, 'nope'))).toBe(404);

    const colleague = loginAsNew('RECRUITER');
    db.companies[0].members.push(colleague.id);
    expect(await applications.notes(received().id)).toHaveLength(1);
    expect(await statusOf(applications.updateNote(received().id, note.id, { content: 'x' }))).toBe(403);
    expect(await statusOf(applications.deleteNote(received().id, note.id))).toBe(403);
    loginAs(EMAIL.admin);
    expect(await applications.notes(received().id)).toHaveLength(1);
    expect(await statusOf(applications.addNote(received().id, { content: 'x' }))).toBe(403);
    loginAs(EMAIL.recruiter);
    await applications.deleteNote(received().id, note.id);
    expect(await applications.notes(received().id)).toEqual([]);
  });
});

describe('mock writing help', () => {
  it('drafts a letter from the skills the candidate has (AI-APP-01)', async () => {
    const { id } = loginAs(EMAIL.candidate);
    const { letter, matchedSkills } = await applications.coverLetter(id, backend().id);
    expect(matchedSkills).toHaveLength(5);
    expect(letter).toContain(backend().title);
    expect(letter).toContain(matchedSkills.join(', '));
    backend().requiredSkills = [{ name: 'Cobol', mandatory: true, weight: 3, minLevel: null }];
    expect(await applications.coverLetter(id, backend().id)).toMatchObject({ matchedSkills: [], letter: expect.not.stringContaining('Cobol') });
    expect(await statusOf(applications.coverLetter('someone', backend().id))).toBe(403);
    db.profiles.find((p) => p.id === id)!.cvUrl = null;
    expect(await statusOf(applications.coverLetter(id, backend().id))).toBe(422);
  });

  it('sums an application up for recruiters, once the CV is analysed (AI-APP-02)', async () => {
    const profile = db.profiles.find((p) => p.email === 'amira.trabelsi@demo.tn')!;
    loginAs(EMAIL.recruiter);
    const summary = await applications.summary(profile.id, backend().id);
    expect(summary.profile).toBe('Développeuse backend chez Medina Soft.');
    expect(summary.strengths).toContain('Java');
    expect(summary.concerns).toContain('GraphQL');
    profile.experiences = [];
    backend().requiredSkills = [{ name: 'Cobol', mandatory: true, weight: 3, minLevel: null }];
    expect(await applications.summary(profile.id, backend().id)).toMatchObject({
      profile: expect.stringMatching(/sans expérience/),
      strengths: expect.stringMatching(/Aucune compétence/),
    });
    backend().requiredSkills[0].name = 'Java';
    expect((await applications.summary(profile.id, backend().id)).concerns).toMatch(/Aucun écart/);
    profile.cvAnalysisStatus = 'PENDING';
    expect(await statusOf(applications.summary(profile.id, backend().id))).toBe(422);
    loginAs(EMAIL.candidate);
    expect(await statusOf(applications.summary(profile.id, backend().id))).toBe(403);
  });

  it('keeps the skill gap of a candidate from the other candidates (403) and needs an analysed CV (404)', async () => {
    const { id } = loginAs(EMAIL.candidate);
    expect((await applications.skillGap(id, backend().id)).missingSkills).toContain('GraphQL');
    loginAs(EMAIL.skander);
    expect(await statusOf(applications.skillGap(id, backend().id))).toBe(403);
    loginAs(EMAIL.recruiter);
    db.profiles.find((p) => p.id === id)!.cvAnalysisStatus = 'FAILED';
    expect(await statusOf(applications.skillGap(id, backend().id))).toBe(404);
  });
});
