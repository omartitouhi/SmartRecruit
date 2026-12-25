import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, jobByTitle, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import type { CopilotSource } from '../copilot';
import { mockCandidatesApi as candidates } from './candidates';
import { mockCopilotApi as copilot } from './copilot';
import { db } from './store';

const job = () => jobByTitle('Développeur·se backend');
const ask = (message: string, jobId?: string, known: CopilotSource[] = [], last = '') =>
  copilot.ask({ message, jobId, known, history: last ? [{ role: 'assistant', text: last }] : [] });

beforeEach(() => {
  resetDb();
  loginAs(EMAIL.recruiter);
});

describe('mock copilot (AI-COPILOT-01)', () => {
  it('ranks the applications of an offer, with hidden identities kept hidden', async () => {
    const best = db.applications.filter((a) => a.jobId === job().id && a.status !== 'WITHDRAWN');
    for (const a of best) Object.assign(a, { status: 'RECEIVED', anonymous: true });
    const answer = await ask('Les meilleurs candidats ?', job().id);
    expect(answer.sources[0]).toMatchObject({ kind: 'OFFER', label: job().title });
    expect(answer.sources[1]).toMatchObject({ kind: 'APPLICATION', label: 'Candidat n°1', firstName: null, anonymous: true });
    expect(answer.reply).toContain(`[${answer.sources[1].ref}]`);
    db.applications = [];
    expect((await ask('Les meilleurs candidats ?', job().id)).reply).toContain('Aucune candidature');
  });

  it('prepares a refusal for those who failed the test, and changes nothing', async () => {
    const application = db.applications.find((a) => a.jobId === job().id)!;
    application.status = 'IN_REVIEW';
    db.tests[job().id] = { ...db.tests[job().id], passScore: 101 };
    db.testAttempts = [{ ...db.testAttempts[0], jobId: job().id, candidateId: application.candidateId, score: 20 }];
    const { actions } = await ask('Rédige un refus pour ceux qui ont échoué au test', job().id);
    expect(actions).toMatchObject([{ type: 'REJECT', rejectionReason: 'SKILLS', recipients: [{ applicationId: application.id }] }]);
    expect(application.status).toBe('IN_REVIEW');
    db.testAttempts = [];
    expect((await ask('Refuse', job().id)).actions).toEqual([]);
  });

  it('finds past finalists, then prepares their invitation', async () => {
    const [application] = db.applications.filter((a) => db.jobs.some((j) => j.id === a.jobId && j.companyId === job().companyId));
    const at = '2026-10-01T10:00:00Z';
    db.applications = [{ ...application, jobId: db.jobs.find((j) => j.companyId === job().companyId && j.id !== job().id)!.id, status: 'REJECTED',
      statusHistory: [{ status: 'INTERVIEW', changedAt: at, changedBy: null }, { status: 'REJECTED', changedAt: at, changedBy: null }] }];
    const found = await ask('Trouve d’anciens finalistes', job().id);
    expect(found.sources).toHaveLength(2);
    const { actions } = await ask('Invite-les', job().id, found.sources, found.reply);
    expect(actions).toMatchObject([{ type: 'INVITE', jobId: job().id, recipients: [{ candidateId: application.candidateId }] }]);
    expect((await ask('Invite-les', job().id)).actions).toEqual([]);
    db.applications = [];
    expect((await ask('Anciens finalistes', job().id)).reply).toContain('Aucun ancien finaliste');
  });

  it('searches the talents by description, there and in the talent search', async () => {
    const profile = db.profiles.find((p) => p.skills.length)!;
    db.applications = [];
    for (const p of db.profiles) p.visibility = { phone: true, location: true, expectedSalary: true, searchable: p === profile };
    const skill = profile.skills[0].name;
    const { sources } = await ask(`Cherche quelqu’un avec ${skill}`);
    expect(sources).toMatchObject([{ kind: 'TALENT', candidateId: profile.id }]);
    const page = await candidates.search({ q: skill });
    expect(page.content).toMatchObject([{ id: profile.id, match: { reason: expect.stringContaining(skill) } }]);
    expect((await candidates.search({ q: 'soudeur' })).content).toEqual([]);
    expect((await ask('Cherche un soudeur')).sources).toEqual([]);
  });

  it('asks which offer, sums up the offers, helps, and answers recruiters of a company only', async () => {
    for (const message of ['Les meilleurs ?', 'Refuse', 'Anciens finalistes']) {
      expect((await ask(message)).reply).toMatch(/^De quelle offre/);
    }
    expect((await ask('Où en sont mes offres ?')).reply).toMatch(/^Vos offres publiées/);
    expect((await ask('Bonjour')).reply).toContain('Je peux :');
    expect(await copilot.status()).toEqual({ engine: 'rules', limitation: 'RULES_ENGINE' });
    loginAsNew('RECRUITER');
    expect(await statusOf(ask('Bonjour'))).toBe(403);
    loginAs(EMAIL.candidate);
    expect(await statusOf(copilot.status())).toBe(403);
  });
});
