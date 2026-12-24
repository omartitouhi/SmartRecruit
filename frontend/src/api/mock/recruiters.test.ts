import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { EMPTY } from '../../pages/candidate/profile/form';
import { mockCandidatesApi as candidates } from './candidates';
import { mockRecruitersApi as recruiters } from './recruiters';

const sami = { firstName: 'Sami', lastName: 'Haddad', photoUrl: null, jobTitle: 'DRH', phone: '+216 71 000 111', linkedinUrl: null, bio: null };

beforeEach(resetDb);

describe('mock recruiter profiles (BE-COMP-08)', () => {
  it('serves the seeded profile of the demo recruiter', async () => {
    loginAs(EMAIL.recruiter);
    expect(await recruiters.getMyProfile()).toMatchObject({ firstName: 'Sami', jobTitle: 'Responsable recrutement' });
  });

  it('creates then replaces a profile, clearing blank optional fields', async () => {
    const account = loginAsNew('RECRUITER');
    expect(await statusOf(recruiters.getMyProfile())).toBe(404);
    const created = await recruiters.saveMyProfile({ ...sami, firstName: ' Sami ', bio: '  ' });
    expect(created).toMatchObject({ id: account.id, firstName: 'Sami', bio: null, phone: '+216 71 000 111' });
    const updated = await recruiters.saveMyProfile({ ...sami, phone: '' });
    expect(updated.phone).toBeNull();
    expect(updated.createdAt).toBe(created.createdAt);
  });

  it('validates names, photo, phone and LinkedIn like user-service', async () => {
    loginAsNew('RECRUITER');
    expect(await statusOf(recruiters.saveMyProfile({ ...sami, firstName: ' ' }))).toBe(400);
    expect(await statusOf(recruiters.saveMyProfile({ ...sami, lastName: 'x'.repeat(101) }))).toBe(400);
    expect(await statusOf(recruiters.saveMyProfile({ ...sami, photoUrl: 'javascript:alert(1)' }))).toBe(400);
    expect(await statusOf(recruiters.saveMyProfile({ ...sami, phone: 'abc' }))).toBe(400);
    expect(await statusOf(recruiters.saveMyProfile({ ...sami, linkedinUrl: 'https://example.com/in/x' }))).toBe(400);
    expect(await statusOf(recruiters.saveMyProfile({ ...sami, jobTitle: 'x'.repeat(101) }))).toBe(400);
    expect(await statusOf(recruiters.saveMyProfile({ ...sami, bio: 'x'.repeat(2001) }))).toBe(400);
    expect((await recruiters.saveMyProfile({ ...sami, linkedinUrl: 'https://fr.linkedin.com/in/sami' })).linkedinUrl).toBe(
      'https://fr.linkedin.com/in/sami',
    );
  });

  it('hides the phone from candidates only, and is reserved to recruiters for /me', async () => {
    const recruiter = loginAs(EMAIL.recruiter);
    loginAs(EMAIL.candidate);
    expect((await recruiters.get(recruiter.id)).phone).toBeNull();
    expect(await statusOf(recruiters.getMyProfile())).toBe(403);
    loginAs(EMAIL.otherRecruiter);
    expect((await recruiters.get(recruiter.id)).phone).toBe('+216 71 960 412');
    expect(await statusOf(recruiters.get('unknown'))).toBe(404);
  });
});

describe('mock candidate preferences (BE-USER-13)', () => {
  const prefs = {
    targetTitles: [' Tech lead ', 'Tech lead'],
    contractTypes: ['CDI' as const, 'CDI' as const],
    expectedSalary: 4000,
    remote: ['REMOTE' as const],
    locations: ['Sfax'],
    willingToRelocate: true,
    availability: 'ACTIVE' as const,
    availableFrom: '2027-02-01',
    noticePeriodWeeks: 2,
  };

  it('saves them on the profile, de-duplicated, and keeps them across a profile PUT', async () => {
    loginAs(EMAIL.candidate);
    const saved = await candidates.savePreferences(prefs);
    expect(saved.preferences).toMatchObject({ targetTitles: ['Tech lead'], contractTypes: ['CDI'], availability: 'ACTIVE' });
    const { firstName, lastName, email, phone, location, skills, experiences, education, languages } = saved;
    const again = await candidates.saveMyProfile({ ...EMPTY, firstName, lastName, email, phone, location, skills, experiences, education, languages });
    expect(again.preferences?.availability).toBe('ACTIVE');
  });

  it('validates the numbers and needs a profile', async () => {
    loginAs(EMAIL.candidate);
    expect(await statusOf(candidates.savePreferences({ ...prefs, expectedSalary: -5 }))).toBe(400);
    expect(await statusOf(candidates.savePreferences({ ...prefs, noticePeriodWeeks: 53 }))).toBe(400);
    expect(await statusOf(candidates.savePreferences({ ...prefs, targetTitles: Array.from({ length: 11 }, (_, i) => `t${i}`) }))).toBe(400);
    loginAsNew('CANDIDATE');
    expect(await statusOf(candidates.savePreferences(prefs))).toBe(404);
  });

  it('shows the availability to recruiters', async () => {
    const skander = loginAs(EMAIL.skander);
    loginAs(EMAIL.recruiter);
    const view = await candidates.getCandidate(skander.id);
    expect(!view.deleted && view.preferences?.availability).toBe('ACTIVE');
  });
});

describe('mock recruiter settings (BE-COMP-09, BE-COMP-10)', () => {
  const slot = { day: 1, start: '09:00', end: '12:00' };

  it('starts from the defaults and replaces every setting', async () => {
    loginAs(EMAIL.recruiter);
    const defaults = await recruiters.getSettings();
    expect(defaults).toMatchObject({ signature: null, availability: [], language: 'fr' });
    await recruiters.saveSettings({ ...defaults, signature: ' Sami ', availability: [slot] });
    expect(await recruiters.getSettings()).toMatchObject({ signature: 'Sami', availability: [slot] });
    loginAs(EMAIL.otherRecruiter);
    expect((await recruiters.getSettings()).signature).toBeNull();
  });

  it('refuses a reversed slot, more than 21 slots and a long signature (400), and candidates (403)', async () => {
    loginAs(EMAIL.recruiter);
    const defaults = await recruiters.getSettings();
    expect(await statusOf(recruiters.saveSettings({ ...defaults, availability: [{ ...slot, end: '08:00' }] }))).toBe(400);
    expect(await statusOf(recruiters.saveSettings({ ...defaults, availability: Array.from({ length: 22 }, () => slot) }))).toBe(400);
    expect(await statusOf(recruiters.saveSettings({ ...defaults, signature: 'x'.repeat(501) }))).toBe(400);
    loginAs(EMAIL.candidate);
    expect(await statusOf(recruiters.getSettings())).toBe(403);
  });
});
