import { beforeEach, describe, expect, it } from 'vitest';
import { tokenStore } from '../client';
import { EMAIL, loginAs, resetDb, statusOf } from '../../test/mockDb';
import { mockAuthApi as auth } from './auth';
import { skillOf } from '../../lib/jobForm';
import { toLanguage, toSkill } from '../../lib/skills';
import { computeMatch, missingSkills } from './scoring';
import { db } from './store';

beforeEach(resetDb);

describe('mock auth', () => {
  it('registers an account with the chosen role and never exposes the password', async () => {
    const account = await auth.register({ email: 'new@demo.tn', password: 'secret123', role: 'RECRUITER' });
    expect(account).toMatchObject({ email: 'new@demo.tn', role: 'RECRUITER', status: 'ACTIVE' });
    expect(account).not.toHaveProperty('password');
  });

  it('answers 409 for an email already used (case-insensitive) and 400 with field errors', async () => {
    expect(await statusOf(auth.register({ email: EMAIL.candidate.toUpperCase(), password: 'secret123', role: 'CANDIDATE' }))).toBe(409);
    const error = await auth
      .register({ email: 'bad', password: 'short', role: 'CANDIDATE' })
      .catch((e) => e as { status: number; fieldErrors: Record<string, string> });
    expect(error).toMatchObject({ status: 400, fieldErrors: { email: expect.any(String), password: expect.any(String) } });
  });

  it('logs in with the demo password and resolves the account behind the token', async () => {
    const tokens = await auth.login(EMAIL.recruiter, 'demo1234');
    expect(tokens).toMatchObject({ tokenType: 'Bearer', expiresIn: 3600 });
    tokenStore.set(tokens);
    expect(await auth.me()).toMatchObject({ email: EMAIL.recruiter, role: 'RECRUITER' });
  });

  it('answers 401 for a wrong password, an unknown email and a disabled account', async () => {
    expect(await statusOf(auth.login(EMAIL.recruiter, 'wrong'))).toBe(401);
    expect(await statusOf(auth.login('ghost@demo.tn', 'demo1234'))).toBe(401);
    db.accounts.find((a) => a.email === EMAIL.recruiter)!.status = 'DISABLED';
    expect(await statusOf(auth.login(EMAIL.recruiter, 'demo1234'))).toBe(401);
  });

  it('answers 401 for me() without a valid token', async () => {
    expect(await statusOf(auth.me())).toBe(401);
    tokenStore.set({ accessToken: 'mock.unknown', refreshToken: 'r' });
    expect(await statusOf(auth.me())).toBe(401);
  });

  it('reads the caller from a real JWT when auth is not simulated', async () => {
    const payload = btoa(JSON.stringify({ sub: 'abc', role: 'ADMIN' })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    tokenStore.set({ accessToken: `header.${payload}.sig`, refreshToken: 'r' });
    const { mockDashboardApi } = await import('./dashboard');
    expect((await mockDashboardApi.globalStats()).totalApplications).toBe(db.applications.length);
  });

  it('shows the GDPR retention to admins only (BE-SEC-06)', async () => {
    loginAs(EMAIL.admin);
    expect(await auth.gdprRetention()).toMatchObject({ retentionMonths: 24, warningMonths: 23, noticeDays: 30 });
    loginAs(EMAIL.candidate);
    expect(await statusOf(auth.gdprRetention())).toBe(403);
  });

  it('validates the password reset like the backend', async () => {
    expect(await statusOf(auth.resetPassword('tok', 'short'))).toBe(400);
    expect(await statusOf(auth.resetPassword('', 'longenough1'))).toBe(400);
    await expect(auth.resetPassword('tok', 'longenough1')).resolves.toBeUndefined();
  });
});

describe('mock scoring', () => {
  const amira = () => db.profiles.find((p) => p.firstName === 'Amira')!;
  const backend = () => db.jobs.find((j) => j.title.startsWith('Développeur·se backend'))!;

  it('explains the score criterion by criterion with weights summing to 1', () => {
    const match = computeMatch(amira(), backend());
    expect(match.criteria.map((c) => c.label)).toEqual(['Compétences techniques', 'Expérience', 'Formation', 'Langues']);
    expect(match.criteria.reduce((sum, c) => sum + c.weight, 0)).toBeCloseTo(1);
    expect(match.score).toBeCloseTo(match.criteria.reduce((sum, c) => sum + c.contribution, 0), 1);
    expect(match.score).toBeLessThanOrEqual(100);
    expect(match.criteria.every((c) => c.contribution <= c.weight * 100)).toBe(true);
  });

  it('scores 100 for a profile covering everything', () => {
    const job = { ...backend(), requiredSkills: ['Java'].map(skillOf), experienceLevel: 'INTERMEDIATE' as const };
    const profile = {
      ...amira(),
      skills: [toSkill('java')],
      languages: ['Français', 'Anglais'].map(toLanguage),
      education: [{ degree: 'Master Génie Logiciel', institution: 'ESPRIT', year: 2021 }],
      experiences: [{ title: 'Dev', company: 'X', startDate: '2022-01', endDate: '2025-01', description: '' }],
    };
    expect(computeMatch(profile, job).score).toBe(100);
  });

  it('lists missing skills ignoring case and accents', () => {
    const job = { ...backend(), requiredSkills: ['JAVA', 'Kubernetes', 'Gestion d’équipe'].map(skillOf) };
    const profile = { ...amira(), skills: ['java', 'gestion d’equipe'].map(toSkill) };
    expect(missingSkills(profile, job)).toEqual(['Kubernetes']);
  });
});

describe('mock second factor (BE-AUTH-09)', () => {
  it('is set up, enabled with a code, then asked for at sign-in', async () => {
    loginAs(EMAIL.candidate);
    expect(await statusOf(auth.enableTwoFactor('123456'))).toBe(409);
    const { secret, otpauthUrl } = await auth.setupTwoFactor();
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(otpauthUrl).toContain(`secret=${secret}`);
    expect(await auth.twoFactor()).toEqual({ enabled: false, backupCodesLeft: 0 });
    expect(await statusOf(auth.login(EMAIL.candidate, 'demo1234'))).toBeNull();

    expect(await statusOf(auth.enableTwoFactor('12'))).toBe(400);
    const { backupCodes } = await auth.enableTwoFactor('123 456');
    expect(backupCodes).toHaveLength(10);
    // Neither call may replace the backup codes of an active second factor.
    expect(await statusOf(auth.enableTwoFactor('123456'))).toBe(409);
    expect(await statusOf(auth.setupTwoFactor())).toBe(409);

    expect(await statusOf(auth.login(EMAIL.candidate, 'demo1234'))).toBe(428);
    expect(await statusOf(auth.login(EMAIL.candidate, 'demo1234', 'nope'))).toBe(401);
    expect(await statusOf(auth.login(EMAIL.candidate, 'demo1234', '123456'))).toBeNull();
    expect(await statusOf(auth.login(EMAIL.candidate, 'demo1234', backupCodes[0].toLowerCase()))).toBeNull();
    expect(await statusOf(auth.login(EMAIL.candidate, 'demo1234', backupCodes[0]))).toBe(401);
    expect(await auth.twoFactor()).toEqual({ enabled: true, backupCodesLeft: 9 });
  });

  it('is disabled with the password only', async () => {
    loginAs(EMAIL.candidate);
    await auth.setupTwoFactor();
    await auth.enableTwoFactor('123456');
    expect(await statusOf(auth.disableTwoFactor('wrong'))).toBe(400);
    await auth.disableTwoFactor('demo1234');
    expect((await auth.twoFactor()).enabled).toBe(false);
  });
});

describe('mock sessions (BE-AUTH-10)', () => {
  it('lists the devices and signs the others out, for a signed-in user', async () => {
    expect(await statusOf(auth.revokeOtherSessions())).toBe(401);
    expect(await statusOf(auth.revokeSession('demo-phone'))).toBe(401);
    loginAs(EMAIL.candidate);
    const sessions = await auth.sessions();
    expect(sessions.map((s) => s.current)).toEqual([true, false]);
    await auth.revokeSession(sessions[1].id);
    expect(await auth.sessions()).toHaveLength(1);
    expect(await statusOf(auth.revokeSession(sessions[1].id))).toBe(404);
    await auth.revokeOtherSessions();
    expect(await auth.sessions()).toHaveLength(1);
  });
});

describe('mock sign-in without a provider', () => {
  it('offers no provider (BE-AUTH-07), and signing out or asking for a new password always succeeds', async () => {
    expect(await auth.oauthProviders()).toEqual([]);
    expect(await statusOf(auth.oauthAuthorization('google', null))).toBe(503);
    expect(await statusOf(auth.oauthCallback('google', 'c', 's'))).toBe(503);
    expect(await statusOf(auth.logout('r'))).toBeNull();
    // The answer never tells whether the address is known.
    expect(await statusOf(auth.forgotPassword('ghost@demo.tn'))).toBeNull();
    expect(await statusOf(auth.refreshSession())).toBeNull();
  });

  it('refuses a new password over 72 characters', async () => {
    expect(await statusOf(auth.resetPassword('tok', 'x'.repeat(73)))).toBe(400);
  });
});
