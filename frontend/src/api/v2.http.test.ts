import axios from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mockHttp, sentBody } from '../test/http';
import { httpApplicationsApi } from './applications';
import { httpAuthApi } from './auth';
import { httpCalendarApi, isCalendarProvider, openAuthorizationUrl } from './calendar';
import { fullName, httpCandidatesApi, isAvailable, type CandidateIdentity } from './candidates';
import { apiClient, assetUrl, tokenStore } from './client';
import { httpCoachingApi } from './coaching';
import { httpCompaniesApi, isOwner } from './companies';
import { httpDashboardApi } from './dashboard';
import { httpEventsApi } from './events';
import { httpJobAssistantApi, type RatedJob } from './jobAssistant';
import { httpAlertsApi, httpBadgesApi, httpTemplatesApi, httpTestsApi } from './jobExtras';
import { httpJobsApi } from './jobs';
import { httpMessagesApi } from './messages';
import { notificationsApi } from './notifications';
import { httpPortfolioApi } from './portfolio';
import { httpRecruitersApi, recruiterName } from './recruiters';
import { httpReviewsApi } from './reviews';
import { httpSubscriptionApi } from './subscription';
import { httpSupportApi } from './support';
import { httpSourcingApi, httpTalentPoolApi as pool } from './talents';

afterEach(() => {
  vi.restoreAllMocks();
  tokenStore.clear();
});

/** One call: [what is called, "method url", JSON body if any, query params if any]. */
type Case = [call: () => Promise<unknown>, request: string, body?: unknown, params?: unknown];

const check = (cases: Case[]) => async () => {
  for (const [call, request, body, params] of cases) {
    const calls = mockHttp();
    await call();
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([request]);
    if (body === undefined) expect(calls[0].data, request).toBeUndefined();
    else expect(sentBody(calls[0]), request).toEqual(body);
    // Undefined params are not sent.
    expect(JSON.parse(JSON.stringify(calls[0].params ?? {})), request).toEqual(params ?? {});
  }
};

describe('application-service calls', () => {
  const interview = { scheduledAt: '2027-01-04T09:00:00Z', mode: 'PHONE' as const };
  const proposal = { slots: ['2027-01-04T09:00:00Z'], mode: 'VIDEO' as const };
  const evaluation = {
    scores: { TECHNICAL_SKILLS: 4, COMMUNICATION: 4, MOTIVATION: 4, CULTURE_FIT: 4 },
    opinion: 'Solide',
    recommendation: 'FAVORABLE' as const,
  };
  const answers = [{ questionId: 'q1', answer: 'YES' }];

  it(
    'applies with a trimmed letter and the screening answers, and refers someone',
    check([
      [() => httpApplicationsApi.apply('j1', '  Bonjour ', answers), 'post /applications', { jobId: 'j1', coverLetter: 'Bonjour', answers }],
      [() => httpApplicationsApi.apply('j1', '  ', []), 'post /applications', { jobId: 'j1' }],
      [() => httpApplicationsApi.refer('j1', 'a@b.tn', ' Salut '), 'post /applications/referrals', { jobId: 'j1', email: 'a@b.tn', message: 'Salut' }],
      [() => httpApplicationsApi.refer('j1', 'a@b.tn'), 'post /applications/referrals', { jobId: 'j1', email: 'a@b.tn', message: null }],
    ]),
  );

  it(
    'sends the message, the interview and the reason of a status change only when given',
    check([
      [
        () => httpApplicationsApi.updateStatus('a1', 'INTERVIEW', { message: ' Venez ', interview }),
        'patch /applications/a1/status',
        { status: 'INTERVIEW', message: 'Venez', interview },
      ],
      [
        () => httpApplicationsApi.updateStatus('a1', 'REJECTED', { message: ' ', rejectionReason: 'SKILLS' }),
        'patch /applications/a1/status',
        { status: 'REJECTED', rejectionReason: 'SKILLS' },
      ],
    ]),
  );

  it(
    'plans, proposes, confirms and cancels interviews (BE-INT-01, BE-INT-02, BE-INT-05)',
    check([
      [() => httpApplicationsApi.scheduleInterview('a1', interview), 'put /applications/a1/interview', interview],
      [() => httpApplicationsApi.proposeInterview('a1', proposal), 'post /applications/a1/interview', proposal],
      [() => httpApplicationsApi.confirmInterview('a1', 's1'), 'post /applications/a1/interview/confirm', { slotId: 's1' }],
      [() => httpApplicationsApi.cancelInterview('a1'), 'delete /applications/a1/interview'],
      [() => httpApplicationsApi.upcomingInterviews(), 'get /applications/interviews/upcoming'],
      [() => httpApplicationsApi.suggestSlots('a1'), 'get /applications/a1/interview/suggestions', undefined, { durationMinutes: 60 }],
      [() => httpApplicationsApi.suggestSlots('a1', 30), 'get /applications/a1/interview/suggestions', undefined, { durationMinutes: 30 }],
    ]),
  );

  it(
    'handles the team notes and evaluations (EXT-APP-03, BE-INT-03)',
    check([
      [() => httpApplicationsApi.notes('a1'), 'get /applications/a1/notes'],
      [() => httpApplicationsApi.addNote('a1', { content: 'Bien', rating: 4 }), 'post /applications/a1/notes', { content: 'Bien', rating: 4 }],
      [() => httpApplicationsApi.updateNote('a1', 'n1', { content: 'Mieux' }), 'put /applications/a1/notes/n1', { content: 'Mieux' }],
      [() => httpApplicationsApi.deleteNote('a1', 'n1'), 'delete /applications/a1/notes/n1'],
      [() => httpApplicationsApi.evaluations('a1'), 'get /applications/a1/evaluations'],
      [() => httpApplicationsApi.saveEvaluation('a1', evaluation), 'put /applications/a1/evaluations/me', evaluation],
    ]),
  );

  it('downloads the CSV export and the calendar file as blobs', async () => {
    const calls = mockHttp();
    await httpApplicationsApi.exportCsv('j1');
    await httpApplicationsApi.interviewCalendar('a1');
    expect(calls[0]).toMatchObject({ method: 'get', url: '/applications/export', params: { jobId: 'j1' }, responseType: 'blob' });
    expect(calls[1]).toMatchObject({ method: 'get', url: '/applications/a1/interview.ics', responseType: 'blob' });
  });

  it(
    'asks ai-service for the letter, the questions and the summary',
    check([
      [() => httpApplicationsApi.coverLetter('c1', 'j1'), 'post /ai/cover-letter', { candidateId: 'c1', jobId: 'j1' }],
      [() => httpApplicationsApi.interviewQuestions('c1', 'j1'), 'post /ai/interview/questions', { candidateId: 'c1', jobId: 'j1' }],
      [() => httpApplicationsApi.summary('c1', 'j1'), 'post /ai/applications/summary', { candidateId: 'c1', jobId: 'j1' }],
    ]),
  );

  it(
    'reads and writes messages and templates (BE-MSG-01, BE-COMP-04)',
    check([
      [() => httpMessagesApi.thread('a1'), 'get /applications/a1/messages'],
      [() => httpMessagesApi.send('a1', 'Bonjour'), 'post /applications/a1/messages', { content: 'Bonjour' }],
      [() => httpMessagesApi.templates(), 'get /applications/message-templates'],
      [() => httpMessagesApi.saveTemplate({ name: 'N', content: 'C' }), 'post /applications/message-templates', { name: 'N', content: 'C' }],
      [() => httpMessagesApi.saveTemplate({ id: 't1', name: 'N', content: 'C' }), 'put /applications/message-templates/t1', { name: 'N', content: 'C' }],
      [() => httpMessagesApi.removeTemplate('t1'), 'delete /applications/message-templates/t1'],
    ]),
  );

  const event = { title: 'Forum', description: null, startsAt: '2027-01-04T09:00:00Z', location: 'Tunis', onlineUrl: null, capacity: 10, jobIds: [] };
  it(
    'handles recruiting events (BE-EVT-01)',
    check([
      [() => httpEventsApi.upcoming(), 'get /events'],
      [() => httpEventsApi.ofCompany(), 'get /events/company'],
      [() => httpEventsApi.save(undefined, event), 'post /events', event],
      [() => httpEventsApi.save('e1', event), 'put /events/e1', event],
      [() => httpEventsApi.cancel('e1'), 'post /events/e1/cancellation'],
      [() => httpEventsApi.register('e1'), 'put /events/e1/registration'],
      [() => httpEventsApi.unregister('e1'), 'delete /events/e1/registration'],
      [() => httpEventsApi.registrations('e1'), 'get /events/e1/registrations'],
    ]),
  );

  it('returns the authorization address, not the envelope, and handles the calendars (BE-INT-04)', async () => {
    const calls = mockHttp(() => ({ data: { authorizationUrl: 'https://accounts.example/auth' } }));
    expect(await httpCalendarApi.authorize('google')).toBe('https://accounts.example/auth');
    await httpCalendarApi.connections();
    await httpCalendarApi.complete('outlook', 'code', 'state');
    await httpCalendarApi.disconnect('google');
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'post /calendar/google/authorize',
      'get /calendar/connections',
      'post /calendar/outlook/callback',
      'delete /calendar/google',
    ]);
    expect(sentBody(calls[2])).toEqual({ code: 'code', state: 'state' });
  });

  it(
    'reads and updates the notifications (BE-NOTIF-01)',
    check([
      [() => notificationsApi.list(), 'get /notifications', undefined, { size: 10 }],
      [() => notificationsApi.list(50), 'get /notifications', undefined, { size: 50 }],
      [() => notificationsApi.markRead('n1'), 'patch /notifications/n1/read'],
      [() => notificationsApi.readAll(), 'post /notifications/read-all'],
    ]),
  );

  it(
    'sends a moderation reason only when there is one',
    check([
      [() => httpReviewsApi.moderate('r1', 'HIDDEN', ' Insulte '), 'patch /applications/reviews/r1/moderation', { status: 'HIDDEN', reason: 'Insulte' }],
      [() => httpReviewsApi.moderate('r1', 'PUBLISHED'), 'patch /applications/reviews/r1/moderation', { status: 'PUBLISHED' }],
    ]),
  );
});

describe('auth-service calls', () => {
  it(
    'signs in with a second factor or a provider (BE-AUTH-07, BE-AUTH-09)',
    check([
      [() => httpAuthApi.login('a@b.tn', 'secret123', '123456'), 'post /auth/login', { email: 'a@b.tn', password: 'secret123', code: '123456' }],
      [() => httpAuthApi.oauthProviders(), 'get /auth/oauth/providers'],
      [() => httpAuthApi.oauthAuthorization('google', 'CANDIDATE'), 'get /auth/oauth/google/authorization', undefined, { role: 'CANDIDATE' }],
      [() => httpAuthApi.oauthAuthorization('google', null), 'get /auth/oauth/google/authorization'],
      [() => httpAuthApi.oauthCallback('linkedin', 'c', 's'), 'post /auth/oauth/linkedin/callback', { code: 'c', state: 's' }],
    ]),
  );

  it(
    'manages the second factor and the sessions (BE-AUTH-09, BE-AUTH-10)',
    check([
      [() => httpAuthApi.twoFactor(), 'get /auth/2fa'],
      [() => httpAuthApi.setupTwoFactor(), 'post /auth/2fa/setup'],
      [() => httpAuthApi.enableTwoFactor('123456'), 'post /auth/2fa/enable', { code: '123456' }],
      [() => httpAuthApi.disableTwoFactor('secret123'), 'post /auth/2fa/disable', { password: 'secret123' }],
      [() => httpAuthApi.sessions(), 'get /auth/sessions'],
      [() => httpAuthApi.revokeSession('s1'), 'delete /auth/sessions/s1'],
      [() => httpAuthApi.revokeOtherSessions(), 'delete /auth/sessions'],
    ]),
  );

  it('exchanges the refresh token for a new pair', async () => {
    tokenStore.set({ accessToken: 'old', refreshToken: 'r1' });
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { accessToken: 'new', refreshToken: 'r2' } });
    await httpAuthApi.refreshSession();
    expect(post).toHaveBeenCalledWith('/api/v1/auth/refresh', { refreshToken: 'r1' });
    expect(tokenStore.access).toBe('new');
    expect(tokenStore.refresh).toBe('r2');
  });
});

describe('job-service calls', () => {
  const alert = { keyword: 'java' };
  const test = { durationMinutes: 20, passScore: 60, skill: 'Java', questions: [{ text: 'Q', options: ['a', 'b'], correct: 0 }] };

  it(
    'handles alerts, templates and badges (BE-JOB-07, BE-JOB-12, BE-JOB-13)',
    check([
      [() => httpAlertsApi.list(), 'get /jobs/alerts'],
      [() => httpAlertsApi.create(alert), 'post /jobs/alerts', alert],
      [() => httpAlertsApi.remove('a1'), 'delete /jobs/alerts/a1'],
      [() => httpTemplatesApi.list(), 'get /jobs/templates'],
      [() => httpTemplatesApi.create('j1', 'Dev'), 'post /jobs/j1/template', { name: 'Dev' }],
      [() => httpTemplatesApi.remove('t1'), 'delete /jobs/templates/t1'],
      [() => httpBadgesApi.list(), 'get /jobs/badges/me'],
      [() => httpBadgesApi.list('c1'), 'get /jobs/badges/candidates/c1'],
    ]),
  );

  it(
    'handles technical tests (BE-JOB-11)',
    check([
      [() => httpTestsApi.save('j1', test), 'put /jobs/j1/test', test],
      [() => httpTestsApi.remove('j1'), 'delete /jobs/j1/test'],
      [() => httpTestsApi.results('j1'), 'get /jobs/j1/test/results'],
      [() => httpTestsApi.mine(['j1', 'j2']), 'get /jobs/tests/me', undefined, { jobIds: 'j1,j2' }],
      [() => httpTestsApi.start('j1'), 'post /jobs/j1/test/start'],
      [() => httpTestsApi.submit('j1', { q1: 0 }), 'post /jobs/j1/test/submit', { answers: { q1: 0 } }],
    ]),
  );

  it('sends nothing to list the tests of no offer', async () => {
    const calls = mockHttp();
    expect(await httpTestsApi.mine([])).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('reads an offer without test (404) as null, but lets other errors through', async () => {
    let status = 200;
    // Unlike mockHttp, follows validateStatus as axios does.
    apiClient.defaults.adapter = async (config) => {
      if (!config.validateStatus?.(status)) throw Object.assign(new Error(), { config, response: { status } });
      return { data: test, status, statusText: '', headers: {}, config };
    };
    expect(await httpTestsApi.get('j1')).toEqual(test);
    status = 404;
    expect(await httpTestsApi.get('j1')).toBeNull();
    status = 403;
    await expect(httpTestsApi.get('j1')).rejects.toMatchObject({ response: { status: 403 } });
  });

  it(
    'handles approvals, copies, favourites and the quota (BE-JOB-15, EXT-SAVED-01, BE-SUB-01)',
    check([
      [() => httpJobsApi.recommendations(), 'get /jobs/recommendations', undefined, { limit: 10 }],
      [() => httpJobsApi.duplicate('j1'), 'post /jobs/j1/duplicate'],
      [() => httpJobsApi.pendingApproval(), 'get /jobs/pending-approval'],
      [() => httpJobsApi.decideApproval('j1', true), 'post /jobs/j1/approval', { approved: true }],
      [() => httpJobsApi.decideApproval('j1', false, 'Salaire'), 'post /jobs/j1/approval', { approved: false, reason: 'Salaire' }],
      [() => httpJobsApi.remove('j1'), 'delete /jobs/j1'],
      [() => httpJobsApi.save('j1'), 'put /jobs/j1/saved'],
      [() => httpJobsApi.unsave('j1'), 'delete /jobs/j1/saved'],
      [() => httpJobsApi.saved(), 'get /jobs/saved'],
      [() => httpSubscriptionApi.quota(), 'get /jobs/quota'],
    ]),
  );

  it('asks for a cover without a version when the offer has none', async () => {
    const calls = mockHttp();
    await httpJobsApi.getCover({ id: 'j1', coverUrl: null });
    expect(calls[0].params).toEqual({ v: undefined });
  });
});

describe('user-service calls', () => {
  const settings = { signature: null, availability: [], mutedInApp: [], mutedEmail: [], language: 'fr' as const, timeZone: 'Africa/Tunis' };
  const profile = { firstName: 'Sami', lastName: 'Haddad', photoUrl: null, jobTitle: null, phone: null, linkedinUrl: null, bio: null };
  const site = { name: 'Siège', address: 'Rue du Lac', city: 'Tunis' };

  it(
    'reads and saves the recruiter profile and settings (BE-COMP-08 to 10)',
    check([
      [() => httpRecruitersApi.getMyProfile(), 'get /users/recruiters/me'],
      [() => httpRecruitersApi.saveMyProfile(profile), 'put /users/recruiters/me', profile],
      [() => httpRecruitersApi.get('r1'), 'get /users/recruiters/r1'],
      [() => httpRecruitersApi.getSettings(), 'get /users/recruiters/me/settings'],
      [() => httpRecruitersApi.saveSettings(settings), 'put /users/recruiters/me/settings', settings],
    ]),
  );

  it(
    'manages the members, sites and photo order of a company',
    check([
      [() => httpCompaniesApi.changeRole('c1', 'm1', 'OWNER'), 'patch /users/companies/c1/members/m1', { role: 'OWNER' }],
      [() => httpCompaniesApi.removeMember('c1', 'm1'), 'delete /users/companies/c1/members/m1'],
      [() => httpCompaniesApi.addSite('c1', site), 'post /users/companies/c1/sites', site],
      [() => httpCompaniesApi.updateSite('c1', 's1', site), 'put /users/companies/c1/sites/s1', site],
      [() => httpCompaniesApi.deleteSite('c1', 's1'), 'delete /users/companies/c1/sites/s1'],
      [() => httpCompaniesApi.reorderPhotos('c1', ['p2', 'p1']), 'put /users/companies/c1/photos/order', { photoIds: ['p2', 'p1'] }],
    ]),
  );

  it(
    'manages the plan and the API keys (BE-SUB-01, BE-API-01) and the webhook (BE-API-02)',
    check([
      [() => httpSubscriptionApi.changePlan('c1', 'PREMIUM'), 'put /users/companies/c1/plan', { plan: 'PREMIUM' }],
      [() => httpSubscriptionApi.keys('c1'), 'get /users/companies/c1/api-keys'],
      [() => httpSubscriptionApi.createKey('c1', 'Site'), 'post /users/companies/c1/api-keys', { name: 'Site' }],
      [() => httpSubscriptionApi.revokeKey('c1', 'k1'), 'delete /users/companies/c1/api-keys/k1'],
      [() => httpSubscriptionApi.webhook(), 'get /webhooks/me'],
      [() => httpSubscriptionApi.setWebhook('https://a.tn/h'), 'put /webhooks/me', { url: 'https://a.tn/h' }],
      [() => httpSubscriptionApi.removeWebhook(), 'delete /webhooks/me'],
      [() => httpSubscriptionApi.deliveries(), 'get /webhooks/me/deliveries'],
    ]),
  );

  const portfolio = { slug: 'amira', published: true, githubUrl: null, linkedinUrl: null, websiteUrl: null, projects: [], sections: [] };
  it(
    'reads and saves the portfolio, escaping the public address (BE-USER-07)',
    check([
      [() => httpPortfolioApi.mine(), 'get /users/candidates/me/portfolio'],
      [() => httpPortfolioApi.save(portfolio), 'put /users/candidates/me/portfolio', portfolio],
      [() => httpPortfolioApi.publicPage('../me'), 'get /users/portfolios/..%2Fme'],
    ]),
  );

  it('downloads the generated resume as a blob (BE-USER-08)', async () => {
    const calls = mockHttp();
    await httpPortfolioApi.resume('classique');
    expect(calls[0]).toMatchObject({ method: 'get', url: '/users/candidates/me/resume.pdf', params: { template: 'classique' }, responseType: 'blob' });
  });

  it('names the exported archive from the header, else from the date (BE-USER-05)', async () => {
    let headers: Record<string, string> = { 'content-disposition': 'attachment; filename="mine.json"' };
    apiClient.defaults.adapter = async (config) => ({ data: new Blob(['{}']), status: 200, statusText: '', headers, config });
    expect((await httpCandidatesApi.exportMyData()).filename).toBe('mine.json');
    headers = {};
    expect((await httpCandidatesApi.exportMyData()).filename).toMatch(/^smartrecruit-export-\d{4}-\d{2}-\d{2}\.json$/);
  });

  it('replaces the preferences (BE-USER-13)', async () => {
    const calls = mockHttp();
    await httpCandidatesApi.savePreferences({ targetTitles: ['Dev'] } as never);
    expect(calls[0]).toMatchObject({ method: 'put', url: '/users/candidates/me/preferences' });
    expect(sentBody(calls[0])).toEqual({ targetTitles: ['Dev'] });
  });

  it('still shows a public portfolio once the session is lost (BE-USER-07)', async () => {
    tokenStore.set({ accessToken: 'old', refreshToken: 'old' });
    vi.spyOn(axios, 'post').mockRejectedValue(new Error('401'));
    const calls = mockHttp((c) => (c.headers.Authorization ? { status: 401 } : { data: { slug: 'amira-t' } }));
    expect(await httpPortfolioApi.publicPage('amira-t')).toEqual({ slug: 'amira-t' });
    expect(calls).toHaveLength(2);
  });
});

describe('talent pool and sourcing calls', () => {
  it(
    'handles the lists and their candidates (BE-COMP-07)',
    check([
      [() => pool.lists(), 'get /users/talent-lists'],
      [() => pool.create('Java'), 'post /users/talent-lists', { name: 'Java' }],
      [() => pool.rename('l1', 'Kotlin'), 'patch /users/talent-lists/l1', { name: 'Kotlin' }],
      [() => pool.remove('l1'), 'delete /users/talent-lists/l1'],
      [() => pool.candidates('l1'), 'get /users/talent-lists/l1/candidates'],
      [() => pool.put('l1', 'c1', ['senior']), 'put /users/talent-lists/l1/candidates/c1', { tags: ['senior'] }],
      [() => pool.removeCandidate('l1', 'c1'), 'delete /users/talent-lists/l1/candidates/c1'],
    ]),
  );

  it(
    'recommends and invites candidates (BE-REC-02)',
    check([
      [() => httpSourcingApi.recommended('j1'), 'get /jobs/j1/recommended-candidates'],
      [() => httpSourcingApi.invite('j1', 'c1'), 'put /jobs/j1/invitations/c1'],
    ]),
  );
});

describe('dashboard-service calls', () => {
  it(
    'handles the FAQ and the support requests (BE-SUP-01)',
    check([
      [() => httpSupportApi.faq(), 'get /support/faq'],
      [() => httpSupportApi.faq('score'), 'get /support/faq', undefined, { q: 'score' }],
      [() => httpSupportApi.saveArticle({ question: 'Q', answer: 'A' }), 'post /support/faq', { question: 'Q', answer: 'A' }],
      [() => httpSupportApi.saveArticle({ id: 'f1', question: 'Q', answer: 'A' }), 'put /support/faq/f1', { question: 'Q', answer: 'A' }],
      [() => httpSupportApi.removeArticle('f1'), 'delete /support/faq/f1'],
      [() => httpSupportApi.send('S', 'M'), 'post /support/requests', { subject: 'S', message: 'M' }],
      [() => httpSupportApi.mine(), 'get /support/requests/me'],
      [() => httpSupportApi.requests(''), 'get /support/requests', undefined, { page: 0 }],
      [() => httpSupportApi.requests('OPEN', 2), 'get /support/requests', undefined, { status: 'OPEN', page: 2 }],
      [() => httpSupportApi.handle('s1', 'RESOLVED', 'Fait'), 'patch /support/requests/s1', { status: 'RESOLVED', reply: 'Fait' }],
    ]),
  );

  it(
    'reports offers and closes the reports (BE-ADMIN-04)',
    check([
      [() => httpSupportApi.reportJob('j1', 'SCAM', 'Faux'), 'post /jobs/j1/reports', { reason: 'SCAM', comment: 'Faux' }],
      [() => httpSupportApi.reportedJobs(), 'get /dashboard/admin/jobs/reports'],
      [() => httpSupportApi.dismissReports('j1'), 'post /dashboard/admin/jobs/j1/reports/dismissal'],
    ]),
  );

  it(
    'filters the funnel and the market, dropping blank filters, and lists without filters',
    check([
      [() => httpDashboardApi.funnel('c1'), 'get /dashboard/stats/company/c1/funnel'],
      [() => httpDashboardApi.funnel('c1', 'j1'), 'get /dashboard/stats/company/c1/funnel', undefined, { jobId: 'j1' }],
      [() => httpDashboardApi.trends(), 'get /dashboard/stats/global/trends'],
      [() => httpDashboardApi.trends('c1', { from: '2026-01-01' }), 'get /dashboard/stats/company/c1/trends', undefined, { from: '2026-01-01' }],
      [() => httpDashboardApi.market(' Tunis '), 'get /dashboard/stats/market', undefined, { location: 'Tunis' }],
      [() => httpDashboardApi.market('  '), 'get /dashboard/stats/market'],
      [() => httpDashboardApi.users(), 'get /dashboard/admin/users'],
      [() => httpDashboardApi.auditLog(), 'get /dashboard/admin/audit-log'],
    ]),
  );
});

describe('ai-service calls', () => {
  it('unwraps the practice questions and the learning goals (AI-INT-02, AI-REC-03)', async () => {
    const calls = mockHttp(() => ({ data: { questions: ['q'], goals: ['g'] } }));
    expect(await httpCoachingApi.practice('j1', { type: 'HR', difficulty: 'EASY' })).toEqual(['q']);
    expect(await httpCoachingApi.plan('c1', 'j1')).toEqual(['g']);
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['post /ai/interview/practice', 'get /ai/skill-gap/candidates/c1/jobs/j1/plan']);
    expect(sentBody(calls[0])).toEqual({ jobId: 'j1', type: 'HR', difficulty: 'EASY' });
  });

  it('asks the next question and handles the reports (AI-INT-04)', async () => {
    const calls = mockHttp(() => ({ data: { question: null } }));
    const options = { type: 'HR', difficulty: 'EASY' } as const;
    const said = { category: 'EXPERIENCE', question: 'Q', skills: [], followUp: false, answer: 'A' } as const;
    const exchange = { ...said, skills: [], score: 1, strengths: [], improvements: [], seconds: null, presence: null };
    expect(await httpCoachingApi.nextQuestion('j1', options, [exchange])).toBeNull();
    // Only the dialogue is sent, not the marks.
    expect(sentBody(calls[0])).toEqual({ jobId: 'j1', ...options, exchanges: [said] });
    const session = { ...options, jobId: 'j1', mode: 'WRITTEN' as const, exchanges: [exchange] };
    await httpCoachingApi.practiceReport(session, true);
    expect(sentBody(calls[1])).toEqual({ ...session, save: true });
    await httpCoachingApi.savedReports();
    await httpCoachingApi.savedReport('r1');
    await httpCoachingApi.deleteReport('r1');
    const reports = '/ai/interview/practice/reports';
    expect(calls.slice(1).map((c) => `${c.method} ${c.url}`)).toEqual([`post ${reports}`, `get ${reports}`, `get ${reports}/r1`, `delete ${reports}/r1`]);
  });

  const answers = [{ question: 'Q', skills: [], followUp: false, answer: 'A' }];
  const draft = { title: 'Dev', skills: ['Java'], experienceLevel: 'JUNIOR' as const, contractType: 'CDI' as const };
  const salary = { skills: ['Java'], city: 'Tunis', experienceLevel: 'JUNIOR' as const };
  it(
    'sends practice answers, chat messages, drafts and salary requests',
    check([
      [() => httpCoachingApi.feedback('j1', answers), 'post /ai/interview/practice/feedback', { jobId: 'j1', answers }],
      [() => httpCoachingApi.chat('Salaire ?', 'j1'), 'post /ai/assistant/chat', { message: 'Salaire ?', jobId: 'j1' }],
      [() => httpCoachingApi.chat('Mon profil ?'), 'post /ai/assistant/chat', { message: 'Mon profil ?' }],
      [() => httpJobAssistantApi.draft(draft), 'post /ai/job-analysis/draft', draft],
      [() => httpJobAssistantApi.estimateSalary(salary), 'post /ai/salary/estimate', salary],
    ]),
  );

  it('unwraps the biased wordings (AI-JOB-03)', async () => {
    const calls = mockHttp(() => ({ data: { findings: ['f'] } }));
    expect(await httpJobAssistantApi.bias('équipe jeune')).toEqual(['f']);
    expect(calls[0].url).toBe('/ai/job-analysis/bias');
    expect(sentBody(calls[0])).toEqual({ text: 'équipe jeune' });
  });

  it('sends counts, not lists, to rate an offer, and its description for lack of missions (AI-JOB-04)', async () => {
    const calls = mockHttp();
    const skill = { name: 'Java', mandatory: true, weight: 3, minLevel: null };
    const job: RatedJob = {
      title: 'Dev',
      description: 'Texte',
      missions: '',
      profile: null,
      offer: null,
      requiredSkills: [skill, { ...skill, name: 'Go', mandatory: false }],
      salaryMin: 1,
      salaryMax: 2,
      workMode: 'REMOTE',
    };
    await httpJobAssistantApi.attractiveness(job);
    await httpJobAssistantApi.attractiveness({ ...job, missions: 'Missions', benefits: ['Mutuelle'], recruitmentSteps: [{ name: 'Appel', duration: null, stage: 'IN_REVIEW' }] });
    expect(calls[0].url).toBe('/ai/job-analysis/attractiveness');
    expect(sentBody(calls[0])).toEqual({
      title: 'Dev',
      missions: 'Texte',
      profile: null,
      offer: null,
      skillsCount: 2,
      mandatorySkillsCount: 1,
      salaryMin: 1,
      salaryMax: 2,
      workMode: 'REMOTE',
      benefitsCount: 0,
      recruitmentStepsCount: 0,
    });
    expect(sentBody(calls[1])).toMatchObject({ missions: 'Missions', benefitsCount: 1, recruitmentStepsCount: 1 });
  });
});

describe('helpers next to the calls', () => {
  it('names a candidate, unless anonymous or deleted', () => {
    const amira = { firstName: 'Amira', lastName: 'Trabelsi' } as CandidateIdentity;
    expect(fullName(amira)).toBe('Amira Trabelsi');
    expect(fullName({ ...amira, anonymous: true } as CandidateIdentity)).toBe('Candidat anonyme');
    expect(fullName({ id: 'c1', deleted: true } as CandidateIdentity)).toBe('Compte supprimé');
    expect(recruiterName({ firstName: 'Sami', lastName: 'Haddad' })).toBe('Sami Haddad');
  });

  it('shows as available only an active search', () => {
    const view = (availability: string) => ({ preferences: { availability } }) as never;
    expect(isAvailable(view('ACTIVE'))).toBe(true);
    expect(isAvailable(view('OPEN'))).toBe(false);
    expect(isAvailable({ deleted: true } as never)).toBe(false);
    expect(isAvailable(null)).toBe(false);
  });

  it('makes every member an owner while a company names none', () => {
    expect(isOwner({ members: ['a', 'b'] }, 'b')).toBe(true);
    expect(isOwner({ members: ['a', 'b'], owners: ['a'] }, 'b')).toBe(false);
    expect(isOwner({ members: ['a'] }, undefined)).toBe(false);
  });

  it('keeps an image path as is on the same origin', () => {
    expect(assetUrl('/api/v1/users/companies/c1/photos/p1')).toBe('/api/v1/users/companies/c1/photos/p1');
    expect(assetUrl('https://cdn.tn/a.png')).toBe('https://cdn.tn/a.png');
  });

  it('recognises the calendar providers and stays in the application for a relative address', () => {
    expect(['google', 'outlook', 'apple', undefined].map(isCalendarProvider)).toEqual([true, true, false, false]);
    const navigate = vi.fn();
    openAuthorizationUrl('/recruiter/calendar/callback/google', navigate);
    expect(navigate).toHaveBeenCalledWith('/recruiter/calendar/callback/google');
    // jsdom cannot navigate: a fragment is the one address it follows.
    openAuthorizationUrl(`${window.location.href}#provider`, navigate);
    expect(window.location.hash).toBe('#provider');
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it('keeps working without a session when the storage is blocked', () => {
    const blocked = () => {
      throw new Error('blocked');
    };
    const storage = localStorage;
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked, clear: () => {} });
    expect(() => tokenStore.set({ accessToken: 'a', refreshToken: 'b' })).not.toThrow();
    expect(tokenStore.access).toBeNull();
    vi.stubGlobal('localStorage', storage);
  });
});
