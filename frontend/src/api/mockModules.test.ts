import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Each API and the module of VITE_MOCK_MODULES that simulates it. */
async function loadApis() {
  const jobExtras = await import('./jobExtras');
  return [
    ['auth', (await import('./auth')).authApi, (await import('./auth')).httpAuthApi],
    ['candidates', (await import('./candidates')).candidatesApi, (await import('./candidates')).httpCandidatesApi],
    ['candidates', (await import('./portfolio')).portfolioApi, (await import('./portfolio')).httpPortfolioApi],
    ['companies', (await import('./companies')).companiesApi, (await import('./companies')).httpCompaniesApi],
    ['companies', (await import('./recruiters')).recruitersApi, (await import('./recruiters')).httpRecruitersApi],
    ['companies', (await import('./subscription')).subscriptionApi, (await import('./subscription')).httpSubscriptionApi],
    ['companies', (await import('./talents')).talentPoolApi, (await import('./talents')).httpTalentPoolApi],
    ['jobs', (await import('./talents')).sourcingApi, (await import('./talents')).httpSourcingApi],
    ['jobs', (await import('./jobs')).jobsApi, (await import('./jobs')).httpJobsApi],
    ['jobs', (await import('./jobAssistant')).jobAssistantApi, (await import('./jobAssistant')).httpJobAssistantApi],
    ['jobs', jobExtras.badgesApi, jobExtras.httpBadgesApi],
    ['jobs', jobExtras.alertsApi, jobExtras.httpAlertsApi],
    ['jobs', jobExtras.templatesApi, jobExtras.httpTemplatesApi],
    ['jobs', jobExtras.testsApi, jobExtras.httpTestsApi],
    ['applications', (await import('./applications')).applicationsApi, (await import('./applications')).httpApplicationsApi],
    ['applications', (await import('./calendar')).calendarApi, (await import('./calendar')).httpCalendarApi],
    ['applications', (await import('./coaching')).coachingApi, (await import('./coaching')).httpCoachingApi],
    ['applications', (await import('./career')).careerApi, (await import('./career')).httpCareerApi],
    ['applications', (await import('./cvImports')).cvImportsApi, (await import('./cvImports')).httpCvImportsApi],
    ['companies', (await import('./campaigns')).campaignsApi, (await import('./campaigns')).httpCampaignsApi],
    ['companies', (await import('./campaigns')).companyMessagesApi, (await import('./campaigns')).httpCompanyMessagesApi],
    ['applications', (await import('./copilot')).copilotApi, (await import('./copilot')).httpCopilotApi],
    ['applications', (await import('./callNotes')).callNotesApi, (await import('./callNotes')).httpCallNotesApi],
    ['applications', (await import('./references')).referencesApi, (await import('./references')).httpReferencesApi],
    ['applications', (await import('./mentoring')).mentoringApi, (await import('./mentoring')).httpMentoringApi],
    ['applications', (await import('./events')).eventsApi, (await import('./events')).httpEventsApi],
    ['applications', (await import('./firstInterviews')).firstInterviewsApi, (await import('./firstInterviews')).httpFirstInterviewsApi],
    ['applications', (await import('./offers')).offersApi, (await import('./offers')).httpOffersApi],
    ['applications', (await import('./fairness')).fairnessApi, (await import('./fairness')).httpFairnessApi],
    ['applications', (await import('./messages')).messagesApi, (await import('./messages')).httpMessagesApi],
    ['applications', (await import('./pipelines')).pipelinesApi, (await import('./pipelines')).httpPipelinesApi],
    ['applications', (await import('./reviews')).reviewsApi, (await import('./reviews')).httpReviewsApi],
    ['dashboard', (await import('./dashboard')).dashboardApi, (await import('./dashboard')).httpDashboardApi],
    ['dashboard', (await import('./control')).controlApi, (await import('./control')).httpControlApi],
    ['dashboard', (await import('./support')).supportApi, (await import('./support')).httpSupportApi],
  ] as const;
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllEnvs());

describe('choice between the backend and the demo data', () => {
  it('calls the backend everywhere by default', async () => {
    for (const [, api, http] of await loadApis()) expect(api).toBe(http);
  });

  it('simulates only the listed modules, with the APIs that depend on them', async () => {
    vi.stubEnv('VITE_MOCK_MODULES', 'jobs, companies');
    for (const [module, api, http] of await loadApis()) expect(api !== http, module).toBe(['jobs', 'companies'].includes(module));
  });

  it('simulates every module with VITE_USE_MOCKS=true', async () => {
    vi.stubEnv('VITE_USE_MOCKS', 'true');
    for (const [module, api, http] of await loadApis()) expect(api, module).not.toBe(http);
  });

  it('serves the images from the gateway when it has its own origin', async () => {
    vi.stubEnv('VITE_API_BASE_URL', 'https://api.demo.tn/api/v1');
    const { assetUrl } = await import('./client');
    expect(assetUrl('/api/v1/users/companies/c1/photos/p1')).toBe('https://api.demo.tn/api/v1/users/companies/c1/photos/p1');
    expect(assetUrl('https://cdn.tn/a.png')).toBe('https://cdn.tn/a.png');
  });
});
