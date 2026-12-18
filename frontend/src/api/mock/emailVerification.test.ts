import { beforeEach, describe, expect, it } from 'vitest';
import { tokenStore } from '../client';
import { EMAIL, jobByTitle, loginAs, resetDb, statusOf } from '../../test/mockDb';
import { mockApplicationsApi } from './applications';
import { mockAuthApi as auth, mockVerificationLink } from './auth';
import { mockJobsApi } from './jobs';
import { db } from './store';

beforeEach(resetDb);

const tokenOf = (link: string | null) => new URLSearchParams((link ?? '').split('?')[1]).get('token') ?? '';

describe('mock email verification (BE-AUTH-08)', () => {
  it('keeps every demo account verified', () => {
    expect(db.accounts.filter((a) => a.status === 'ACTIVE').every((a) => a.emailVerified === true)).toBe(true);
  });

  it('creates an unverified account with a single-use link', async () => {
    const account = await auth.register({ email: 'nouveau@demo.tn', password: 'secret123', role: 'CANDIDATE' });
    expect(account.emailVerified).toBe(false);
    const token = tokenOf(mockVerificationLink(account.id));

    await auth.verifyEmail(token);

    expect(db.accounts.find((a) => a.id === account.id)?.emailVerified).toBe(true);
    expect(await statusOf(auth.verifyEmail(token))).toBe(410);
    expect(await statusOf(auth.verifyEmail('inconnu'))).toBe(400);
    expect(mockVerificationLink(account.id)).toBeNull();
  });

  it('answers 410 for an expired link and supersedes links on resend', async () => {
    const account = await auth.register({ email: 'lent@demo.tn', password: 'secret123', role: 'RECRUITER' });
    const first = tokenOf(mockVerificationLink(account.id));
    await auth.resendVerification('lent@demo.tn');
    const second = tokenOf(mockVerificationLink(account.id));
    expect(second).not.toBe(first);
    expect(await statusOf(auth.verifyEmail(first))).toBe(410);

    db.emailVerifications.find((v) => v.token === second)!.expiresAt = '2020-01-01T00:00:00Z';
    expect(await statusOf(auth.verifyEmail(second))).toBe(410);
  });

  it('resends for the signed-in account and answers 409 once verified', async () => {
    const account = await auth.register({ email: 'moi@demo.tn', password: 'secret123', role: 'CANDIDATE' });
    loginAs('moi@demo.tn');
    await auth.resendVerification();
    expect(await auth.me()).toMatchObject({ emailVerified: false });

    await auth.verifyEmail(tokenOf(mockVerificationLink(account.id)));
    await auth.refreshSession();
    expect(await auth.me()).toMatchObject({ emailVerified: true });
    expect(await statusOf(auth.resendVerification())).toBe(409);
  });

  it('never reveals an unknown email and needs one when signed out', async () => {
    await expect(auth.resendVerification('personne@demo.tn')).resolves.toBeUndefined();
    tokenStore.clear();
    expect(await statusOf(auth.resendVerification())).toBe(400);
  });

  it('refuses to apply or publish until the email is verified', async () => {
    const candidate = loginAs(EMAIL.candidate);
    candidate.emailVerified = false;
    expect(await statusOf(mockApplicationsApi.apply(jobByTitle('Développeur·se backend').id))).toBe(403);

    const recruiter = loginAs(EMAIL.recruiter);
    recruiter.emailVerified = false;
    const draft = jobByTitle('Stage data analyst');
    expect(await statusOf(mockJobsApi.updateStatus(draft.id, 'PUBLISHED'))).toBe(403);
    expect(await statusOf(mockJobsApi.create({} as never))).toBe(403);
  });
});
