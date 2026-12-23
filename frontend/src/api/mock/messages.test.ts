import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, jobByTitle, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { mockMessagesApi as messages } from './messages';
import { db } from './store';

const interview = () => db.applications.find((a) => a.jobId === jobByTitle('Développeur·se backend').id && a.status === 'INTERVIEW')!;

beforeEach(resetDb);

describe('mock conversation of an application (BE-MSG-01)', () => {
  it('is shared by the candidate and the company, the recruiter staying unnamed', async () => {
    const recruiter = loginAs(EMAIL.recruiter);
    await messages.send(interview().id, ' Bonjour ');
    const candidate = loginAs(EMAIL.skander);
    await messages.send(interview().id, 'Merci');
    const thread = await messages.thread(interview().id);
    expect(thread.open).toBe(true);
    expect(thread.messages).toEqual([
      expect.objectContaining({ content: 'Bonjour', fromCandidate: false, senderId: null }),
      expect.objectContaining({ content: 'Merci', fromCandidate: true, senderId: candidate.id }),
    ]);
    loginAs(EMAIL.recruiter);
    expect((await messages.thread(interview().id)).messages[0].senderId).toBe(recruiter.id);
  });

  it('answers 403 to anyone else and 404 for an unknown application', async () => {
    for (const email of [EMAIL.candidate, EMAIL.otherRecruiter, EMAIL.admin]) {
      loginAs(email);
      expect(await statusOf(messages.thread(interview().id))).toBe(403);
    }
    loginAs(EMAIL.recruiter);
    expect(await statusOf(messages.thread('nope'))).toBe(404);
  });

  it('is read-only once the application is over (409) and takes 1 to 2000 characters (400)', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(messages.send(interview().id, ' '))).toBe(400);
    expect(await statusOf(messages.send(interview().id, 'x'.repeat(2001)))).toBe(400);
    for (const status of ['REJECTED', 'WITHDRAWN'] as const) {
      const application = db.applications[0];
      application.status = status;
      expect(await statusOf(messages.send(application.id, 'Bonjour'))).toBe(409);
      expect((await messages.thread(application.id)).open).toBe(false);
    }
  });
});

describe('mock message templates (BE-COMP-04)', () => {
  it('creates, renames and removes a template of the company', async () => {
    loginAs(EMAIL.recruiter);
    const created = await messages.saveTemplate({ name: ' Accueil ', content: ' Bonjour ' });
    expect(created).toMatchObject({ name: 'Accueil', content: 'Bonjour' });
    await messages.saveTemplate({ id: created.id, name: 'Zone', content: 'Salut' });
    expect((await messages.templates()).at(-1)).toMatchObject({ id: created.id, name: 'Zone', content: 'Salut' });

    loginAs(EMAIL.otherRecruiter);
    expect(await messages.templates()).toEqual([]);
    expect(await statusOf(messages.saveTemplate({ id: created.id, name: 'A', content: 'B' }))).toBe(404);
    expect(await statusOf(messages.removeTemplate(created.id))).toBe(404);

    loginAs(EMAIL.recruiter);
    await messages.removeTemplate(created.id);
    expect((await messages.templates()).some((t) => t.id === created.id)).toBe(false);
  });

  it('checks the lengths (400), the 50 templates (409) and the company (403)', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(messages.saveTemplate({ name: ' ', content: 'x' }))).toBe(400);
    expect(await statusOf(messages.saveTemplate({ name: 'x'.repeat(101), content: 'x' }))).toBe(400);
    expect(await statusOf(messages.saveTemplate({ name: 'x', content: 'x'.repeat(2001) }))).toBe(400);
    while ((await messages.templates()).length < 50) await messages.saveTemplate({ name: 'x', content: 'x' });
    expect(await statusOf(messages.saveTemplate({ name: 'x', content: 'x' }))).toBe(409);
    loginAsNew('RECRUITER');
    expect(await statusOf(messages.templates())).toBe(403);
  });
});
