import { beforeEach, describe, expect, it } from 'vitest';
import { EMPTY_OFFER } from '../../lib/tracker';
import { EMAIL, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { mockCoachingApi } from './coaching';
import { today } from './store';
import { mockTrackerApi as tracker } from './tracker';

const PASTED = `Développeur backend
Médina Soft · Tunis (hybride)
Nous cherchons en CDI une personne qui connaît Docker et Java.
Salaire : 3 000 DT`;
const INPUT = { ...EMPTY_OFFER, title: 'Testeur', appliedOn: null };
const event = (startsAt: string) => ({ type: 'INTERVIEW' as const, title: 'Entretien', startsAt, durationMinutes: 60, location: null, remindBefore: null });

beforeEach(() => {
  resetDb();
  loginAs(EMAIL.candidate);
});

describe('mock tracker (BE-TRACK-01 to 09)', () => {
  it('reads a pasted offer, and asks for the text when there is only a link', async () => {
    const offer = await tracker.read({ url: 'https://www.linkedin.com/jobs/view/1', text: PASTED });
    expect(offer).toMatchObject({
      title: 'Développeur backend', company: 'Médina Soft', location: 'Tunis', contractType: 'CDI', workMode: 'HYBRID', salary: '3 000 DT', source: 'LinkedIn',
    });
    expect(offer.skills).toEqual(expect.arrayContaining(['Docker', 'Java']));
    expect(await statusOf(tracker.read({ url: 'https://www.linkedin.com/jobs/view/1' }))).toBe(422);
  });

  it('dates the application when it is sent, and keeps the history', async () => {
    const { id, appliedOn } = await tracker.create(INPUT);
    expect(appliedOn).toBeNull();
    const sent = await tracker.move(id, 'APPLIED');
    expect(sent.appliedOn).toBe(today());
    expect(sent.statusHistory.map((h) => h.status)).toEqual(['TO_APPLY', 'APPLIED']);
    expect((await tracker.move(id, 'APPLIED')).statusHistory).toHaveLength(2);
    expect((await tracker.update(id, { ...INPUT, title: 'Testeuse' })).status).toBe('APPLIED');
    expect(await statusOf(tracker.update(id, { ...INPUT, title: ' ' }))).toBe(400);
  });

  it('edits notes and dates, sorted by time', async () => {
    const { id } = await tracker.create(INPUT);
    const note = (await tracker.addNote(id, 'Appeler')).notes[0];
    expect((await tracker.editNote(id, note.id, 'Rappeler')).notes[0].text).toBe('Rappeler');
    expect((await tracker.list()).find((t) => t.id === id)?.notesCount).toBe(1);
    expect((await tracker.deleteNote(id, note.id)).notes).toEqual([]);
    expect(await statusOf(tracker.editNote(id, note.id, 'x'))).toBe(404);
    await tracker.addEvent(id, event('2027-02-02T09:00:00Z'));
    const [first, second] = (await tracker.addEvent(id, event('2027-02-01T09:00:00Z'))).events;
    expect(first.startsAt).toBe('2027-02-01T09:00:00Z');
    expect((await tracker.editEvent(id, first.id, event('2027-02-03T09:00:00Z'))).events.map((e) => e.id)).toEqual([second.id, first.id]);
    expect((await tracker.deleteEvent(id, first.id)).events).toHaveLength(1);
    expect(await statusOf(tracker.editEvent(id, first.id, event('2027-02-03T09:00:00Z')))).toBe(404);
  });

  it('hides an offer from everybody else, and forgets a deleted one', async () => {
    const { id } = (await tracker.list())[0];
    loginAsNew('CANDIDATE');
    expect(await tracker.list()).toEqual([]);
    expect(await statusOf(tracker.get(id))).toBe(404);
    loginAs(EMAIL.recruiter);
    expect(await statusOf(tracker.list())).toBe(403);
    loginAs(EMAIL.candidate);
    await tracker.remove(id);
    expect(await statusOf(tracker.get(id))).toBe(404);
  });

  it('compares the CV and drafts a letter (AI-TRACK-03, AI-TRACK-04)', async () => {
    const { id } = (await tracker.list()).find((t) => t.title === 'Développeur Java Spring')!;
    const { match, missingSkills } = await tracker.match(id);
    expect(match.score).toBeGreaterThan(0);
    const { letter, matchedSkills } = await tracker.draftLetter(id);
    expect(letter).toContain('Développeur Java Spring');
    expect(matchedSkills.filter((s) => missingSkills.includes(s))).toEqual([]);
    expect((await tracker.saveLetter(id, letter)).coverLetter).toBe(letter);
    expect((await tracker.saveLetter(id, ' ')).coverLetter).toBeNull();
    loginAsNew('CANDIDATE');
    expect(await statusOf(tracker.match(id))).toBe(422);
  });

  it('adapts the CV, warns, writes and negotiates (AI-TRACK-05 to 08)', async () => {
    const list = await tracker.list();
    const { id } = list.find((t) => t.title === 'Développeur Java Spring')!;
    const { skills, missingSkills } = await tracker.adaptCv(id);
    expect(skills.filter((s) => missingSkills.includes(s))).toEqual([]);
    expect((await tracker.saveCv(id, { template: 'moderne', headline: null, about: 'Java', skills })).adaptedCv?.template).toBe('moderne');
    expect(await tracker.warnings(id)).toEqual([]);
    expect((await tracker.read({ text: 'Développeur\nFrais de dossier : 30 DT, contact sur WhatsApp' })).warnings.map((w) => w.code)).toEqual(['PAYMENT', 'CONTACT']);
    const contact = (await tracker.get(id)).contacts[0];
    expect((await tracker.draftMessage(id, 'FOLLOW_UP', contact.id)).body).toContain(`Bonjour ${contact.name},`);
    expect(await statusOf(tracker.negotiation(id))).toBe(422);
    const lower = list.find((t) => t.company === 'Carthage Assurances')!;
    expect((await tracker.negotiation(lower.id))[0]).toContain('Hannibal Télécom');
    const none = { monthlySalary: null, yearlyBonus: null, remoteDays: null, commuteMinutes: null, leaveDays: null, startOn: null, answerBy: null, benefits: null };
    expect((await tracker.saveOffer(lower.id, none)).receivedOffer).toBeNull();
  });

  it('keeps contacts and what was sent (BE-TRACK-08, BE-TRACK-09)', async () => {
    const { id } = await tracker.create(INPUT);
    const karim = { name: 'Karim', role: null, email: null, phone: null };
    const [contact] = (await tracker.addContact(id, karim)).contacts;
    expect((await tracker.editContact(id, contact.id, { ...karim, role: 'CTO' })).contacts[0].role).toBe('CTO');
    expect(await statusOf(tracker.editContact(id, 'x', karim))).toBe(404);
    expect((await tracker.deleteContact(id, contact.id)).contacts).toEqual([]);
    expect(await statusOf(tracker.addDocument(id, 'CV', new File(['x'], 'cv.txt', { type: 'text/plain' })))).toBe(400);
    const [cv] = (await tracker.addDocument(id, 'CV', new File(['%PDF'], 'cv.pdf', { type: 'application/pdf' }))).documents;
    expect((await tracker.downloadDocument(id, cv.id)).size).toBe(4);
    expect(await statusOf(tracker.addLetterCopy(id))).toBe(409);
    await tracker.saveLetter(id, 'Madame');
    expect((await tracker.addLetterCopy(id)).documents[1].text).toBe('Madame');
    expect((await tracker.deleteDocument(id, cv.id)).documents).toHaveLength(1);
    expect(await statusOf(tracker.downloadDocument(id, cv.id))).toBe(404);
  });

  it('practises an interview on a tracked offer (AI-TRACK-02)', async () => {
    const { id } = (await tracker.list()).find((t) => t.title === 'Développeur Java Spring')!;
    const questions = await mockCoachingApi.practice(id, { type: 'TECHNICAL', difficulty: 'STANDARD' }, true);
    expect(questions.flatMap((q) => q.skills)).toEqual(expect.arrayContaining(['Java']));
  });
});
