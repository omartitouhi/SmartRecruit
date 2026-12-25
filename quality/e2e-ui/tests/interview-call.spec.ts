import { type APIRequestContext, type Browser, chromium, expect, type Page, test } from '@playwright/test';
import { ACCOUNTS } from './accounts';

// BE-INT-05 / FE-INT-06 : un vrai appel WebRTC entre deux navigateurs ; AI-INT-03 / FE-INT-07 : simulation avec l'IA.
// Caméra et micro simulés par Chrome. E2E_VOICE = fichier WAV : la réponse est alors dite, et transcrite par la plateforme.
const VOICE = process.env.E2E_VOICE;
const API = '/api/v1';

test.skip(({ browserName, isMobile }) => browserName !== 'chromium' || isMobile, 'appareils simulés : Chrome de bureau seulement');
test.describe.configure({ mode: 'serial', timeout: 90_000 });

let browser: Browser;
test.beforeAll(async () => {
  browser = await chromium.launch({
    channel: process.env.E2E_CHROME_CHANNEL,
    args: [
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      '--auto-accept-this-tab-capture',
      // Chrome's separate capture process sometimes crashes with the simulated camera, leaving a black image.
      '--enable-features=RunVideoCaptureServiceInBrowserProcess',
      ...(VOICE ? [`--use-file-for-fake-audio-capture=${VOICE}`] : []),
    ],
  });
});
test.afterAll(() => browser?.close());

async function login(request: APIRequestContext, role: 'candidate' | 'recruiter') {
  const { email, password } = ACCOUNTS[role];
  const response = await request.post(`${API}/auth/login`, { data: { email, password } });
  expect(response.ok()).toBeTruthy();
  const tokens = await response.json();
  return { tokens, headers: { Authorization: `Bearer ${tokens.accessToken}` } };
}

async function openAs({ tokens }: { tokens: { accessToken: string; refreshToken: string } }, baseURL: string, path: string) {
  const context = await browser.newContext({ baseURL, locale: 'fr-FR', viewport: { width: 1366, height: 820 } });
  await context.addInitScript(
    ([access, refresh]) => {
      if (localStorage.getItem('smartrecruit_token')) return;
      localStorage.setItem('smartrecruit_token', access);
      localStorage.setItem('smartrecruit_refresh_token', refresh);
    },
    [tokens.accessToken, tokens.refreshToken],
  );
  const page = await context.newPage();
  await page.goto(path);
  return page;
}

/** Image reçue et qui avance : la connexion transporte vraiment de la vidéo. */
async function expectLiveVideo(page: Page, name: string) {
  const video = page.locator(`video[aria-label="${name}"]`);
  await expect(video).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(100);
  const before = await video.evaluate((v: HTMLVideoElement) => v.currentTime);
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(before);
  const live = () => video.evaluate((v: HTMLVideoElement) => (v.srcObject as MediaStream).getTracks().filter((t) => !t.muted).map((t) => t.kind).sort());
  await expect.poll(live).toEqual(['audio', 'video']);
}

test('le recruteur et le candidat se voient, discutent et partagent un écran', async ({ request, baseURL }, info) => {
  const candidate = await login(request, 'candidate');
  const recruiter = await login(request, 'recruiter');
  const jobs = await (await request.get(`${API}/jobs?companyId=me&size=50`, { headers: recruiter.headers })).json();
  const mine: { id: string; jobId: string; status: string }[] = await (await request.get(`${API}/applications/me`, { headers: candidate.headers })).json();
  const jobIds: string[] = jobs.content.filter((j: { status: string }) => j.status === 'PUBLISHED').map((j: { id: string }) => j.id);
  let application = mine.find((a) => jobIds.includes(a.jobId) && ['RECEIVED', 'IN_REVIEW', 'INTERVIEW'].includes(a.status));
  if (!application) {
    const jobId = jobIds.find((id) => !mine.some((a) => a.jobId === id));
    const created = await request.post(`${API}/applications`, { headers: candidate.headers, data: { jobId } });
    expect(created.status(), await created.text()).toBe(201);
    application = await created.json();
  }
  const { id, jobId } = application!;
  const url = `${API}/applications/${id}`;
  if (application!.status === 'RECEIVED') await request.patch(`${url}/status`, { headers: recruiter.headers, data: { status: 'IN_REVIEW' } });
  if (application!.status !== 'INTERVIEW') await request.patch(`${url}/status`, { headers: recruiter.headers, data: { status: 'INTERVIEW' } });
  const planned = await request.put(`${url}/interview`, {
    headers: recruiter.headers,
    data: { scheduledAt: new Date(Date.now() + 5 * 60_000).toISOString(), durationMinutes: 45, mode: 'VIDEO', type: 'TECHNICAL' },
  });
  expect(planned.status(), await planned.text()).toBe(200);
  const room = await (await request.get(`${url}/interview/room`, { headers: candidate.headers })).json();

  const c = await openAs(candidate, baseURL!, `/candidate/applications?id=${id}`);
  await c.getByRole('link', { name: 'Rejoindre l’entretien' }).click();
  await expect(c.getByRole('heading', { name: 'Entretien technique' })).toBeVisible();
  await c.getByRole('button', { name: 'Entrer dans la salle' }).click();
  await expect(c.getByText('Le recruteur n’est pas encore là.')).toBeVisible();

  const r = await openAs(recruiter, baseURL!, `/recruiter/jobs/${jobId}/candidates?id=${id}`);
  await r.getByRole('link', { name: 'Rejoindre l’entretien' }).click();
  await r.screenshot({ path: info.outputPath('attente.png') });
  await r.getByRole('button', { name: 'Entrer dans la salle' }).click();

  await expectLiveVideo(r, room.candidateName);
  await expectLiveVideo(c, 'Acme Tech');

  await c.getByRole('button', { name: 'Couper le micro' }).click();
  await expect(r.getByText('Micro coupé')).toBeAttached();
  await r.getByRole('button', { name: 'Discussion' }).click();
  // Les messages restent 24 h : un texte unique distingue celui de ce passage.
  const hello = `Bonjour et bienvenue ${Date.now()}`;
  await r.getByLabel('Votre message').fill(hello);
  await r.getByRole('button', { name: 'Envoyer' }).click();
  await c.getByRole('button', { name: 'Discussion' }).click();
  await expect(c.getByText(hello)).toBeVisible();
  await r.screenshot({ path: info.outputPath('appel-recruteur.png') });

  await c.getByRole('button', { name: 'Partager mon écran' }).click();
  await expect(c.getByText('Vous partagez votre écran')).toBeVisible();
  await expect(r.locator('.call__stage[data-spotlight]')).toBeVisible();
  await r.waitForTimeout(1500);
  await r.screenshot({ path: info.outputPath('partage-ecran.png') });
  await c.getByRole('button', { name: 'Arrêter le partage' }).click();

  // A reload must bring the candidate back into the same call.
  await c.reload();
  await c.getByRole('button', { name: 'Entrer dans la salle' }).click();
  await expectLiveVideo(r, room.candidateName);
  await expectLiveVideo(c, 'Acme Tech');

  await r.getByRole('button', { name: 'Questions et évaluation' }).click();
  await expect(r.getByRole('button', { name: 'Préparer l’entretien' })).toBeVisible();
  await c.getByRole('button', { name: 'Quitter l’appel' }).click();
  await expect(c.getByRole('heading', { name: 'Vous avez quitté l’entretien' })).toBeVisible();
  await expect(r.getByText('Le candidat n’est pas encore là.')).toBeVisible();
});

test('le candidat passe une simulation en vidéo et reçoit son bilan', async ({ request, baseURL }, info) => {
  // Without a graphics card, the local model takes up to a minute per answer.
  test.setTimeout(300_000);
  const candidate = await login(request, 'candidate');
  const status = await (await request.get(`${API}/ai/interview/practice/video/status`, { headers: candidate.headers })).json();
  const jobs = await (await request.get(`${API}/jobs?size=1`, { headers: candidate.headers })).json();
  const page = await openAs(candidate, baseURL!, `/candidate/practice/${jobs.content[0].id}`);
  await page.getByRole('button', { name: 'Préparer l’appel' }).click();
  await page.getByRole('button', { name: 'Commencer l’entretien' }).click();
  const done = page.getByRole('button', { name: 'J’ai terminé' });
  const spoken = Boolean(VOICE) && status.speech;
  await expect(done).toBeVisible({ timeout: 15_000 });
  if (!spoken && status.speech) await page.getByRole('button', { name: 'Écrire ma réponse' }).click();
  for (let i = 0; i < 2; i++) {
    const question = await page.locator('.call__caption').innerText();
    if (spoken) await page.waitForTimeout(13_000);
    else await page.getByLabel('Votre réponse').fill('Chez Acme, j’ai migré une API Java vers Spring Boot et réduit le délai de 30 %.');
    if (i === 0) await page.screenshot({ path: info.outputPath('simulation.png') });
    await done.click();
    await expect(page.locator('.call__caption')).not.toHaveText(question, { timeout: 100_000 });
    await expect(done).toBeEnabled({ timeout: 15_000 }).catch(() => undefined);
  }
  await page.getByRole('button', { name: 'Terminer et voir mon bilan' }).click();
  await expect(page.getByRole('heading', { name: 'Votre bilan' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'À corriger en priorité' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('bilan.png'), fullPage: true });

  await page.getByRole('button', { name: 'Enregistrer mon bilan' }).click();
  await page.getByRole('link', { name: 'Voir mes bilans' }).click();
  await page.getByRole('link', { name: jobs.content[0].title }).first().click();
  await expect(page.getByRole('heading', { name: 'Votre bilan' })).toBeVisible();
});
