import { expect, test, type Locator, type Page } from '@playwright/test';

// FE-UI-04 : inscription, recherche et candidature faites au clavier seul (aucun clic, aucun focus forcé par le test).
const MAILHOG = process.env.MAILHOG_URL ?? 'http://localhost:8025';

/** Avance avec Tab jusqu'à l'élément voulu ; son nom doit être celui que lit un lecteur d'écran, et le focus être visible. */
async function tabTo(page: Page, role: 'link' | 'button' | 'textbox' | 'radio', name: RegExp) {
  await tabToElement(page, page.getByRole(role, { name }).first(), `${role} ${name}`);
}

async function tabToElement(page: Page, target: Locator, name: string) {
  await target.waitFor({ state: 'attached' });
  for (let i = 0; i < 120; i++) {
    if (await target.evaluate((element) => element === document.activeElement)) {
      const visible = await target.evaluate((element) => {
        // Une case radio ou un choix de fichier est dessiné par son étiquette.
        return [element, element.closest('label')].some((e) => {
          if (!e) return false;
          const style = getComputedStyle(e);
          return (style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none';
        });
      });
      expect(visible, `focus invisible sur ${name}`).toBe(true);
      return;
    }
    await page.keyboard.press('Tab');
  }
  throw new Error(`${name} jamais atteint avec Tab`);
}

async function verificationPath(page: Page, email: string) {
  let link: string | undefined;
  await expect
    .poll(async () => {
      const { items } = await (await page.request.get(`${MAILHOG}/api/v2/search?kind=to&query=${encodeURIComponent(email)}`)).json();
      for (const item of items) {
        const raw: string = item.Content.Body;
        const body = [raw.replace(/=\r?\n/g, '').replace(/=3D/g, '='), Buffer.from(raw, 'base64').toString('utf8')].join('\n');
        link ??= /\/verify-email\?token=[\w.~-]+/.exec(body)?.[0];
      }
      return link;
    }, { timeout: 20_000 })
    .toBeTruthy();
  return link as string;
}

async function resume(page: Page) {
  const sheet = await page.context().newPage();
  await sheet.setContent('<h1>Camille Clavier</h1><p>Développeuse Java, 5 ans. Compétences : Java, Spring Boot, SQL, Git.</p>');
  const pdf = await sheet.pdf();
  await sheet.close();
  return pdf;
}

test('inscription, recherche et candidature au clavier seul', async ({ page }, info) => {
  test.skip(info.project.name !== 'chromium', 'parcours clavier exécuté une fois (chromium)');
  test.setTimeout(120_000);
  const email = `clavier-${Date.now()}@smartrecruit.test`;

  await page.goto('/register');
  await tabTo(page, 'radio', /Candidat/);
  await tabTo(page, 'textbox', /Email/);
  await page.keyboard.type(email);
  await page.keyboard.press('Tab');
  await page.keyboard.type('Motdepasse123');
  await page.keyboard.press('Enter');
  await expect(page).not.toHaveURL(/\/register/);

  await page.goto(await verificationPath(page, email));
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/vérifié|confirmé/i);

  await page.goto('/login');
  // Le premier champ a déjà le focus.
  await expect(page.getByLabel('Email')).toBeFocused();
  await page.keyboard.type(email);
  await page.keyboard.press('Tab');
  await page.keyboard.type('Motdepasse123');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/candidate/);

  await page.goto('/candidate');
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  // Le lien d'évitement mène au contenu sans parcourir le menu.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Aller au contenu' })).toBeFocused();
  await tabTo(page, 'link', /^Mon profil$/);
  await page.keyboard.press('Enter');
  await tabTo(page, 'textbox', /^Prénom/);
  await page.keyboard.type('Camille');
  await tabTo(page, 'textbox', /^Nom/);
  await page.keyboard.type('Clavier');
  await tabTo(page, 'textbox', /^Email de contact/);
  await page.keyboard.type(email);
  await page.keyboard.press('Enter');
  const cv = page.locator('.dropzone input[type="file"]');
  await expect(cv).toBeEnabled();
  await tabToElement(page, cv, 'choix du CV');
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  // La fenêtre de choix appartient au système : seul le fichier est donné par le test.
  await (await chooser).setFiles({ name: 'cv.pdf', mimeType: 'application/pdf', buffer: await resume(page) });
  await expect(page.getByText('Remplacer le CV')).toBeVisible({ timeout: 20_000 });

  await tabTo(page, 'link', /^Offres$/);
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/candidate\/jobs/);

  await tabTo(page, 'textbox', /Ville/);
  await page.keyboard.type('Tunis');
  // L'adresse change avant la liste : attendre les offres filtrées, sinon le titre lu est celui d'une offre qui disparaît.
  const filtered = page.waitForResponse((r) => r.url().includes('/api/v1/jobs?') && r.url().includes('Tunis'));
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/Tunis/);
  await filtered;
  await expect(page.locator('main a[href^="/candidate/jobs/"]').first()).toContainText('Tunis');
  const offer = page.locator('main a[href^="/candidate/jobs/"]').first();
  const title = (await offer.innerText()).split('\n')[0].trim();
  await tabTo(page, 'link', new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/candidate\/jobs\/[0-9a-f-]+$/);

  await tabTo(page, 'button', /^Postuler$/);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: 'Suivre ma candidature' })).toBeVisible();
});
