import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { stateFile } from './accounts';

// Accessibilité (FE-UI-04, ISO 25010 – facilité d'utilisation) : axe-core, règles WCAG 2.1 A/AA, sur tous les écrans,
// en thème clair et sombre. Échec sur toute violation "critical" ou "serious".
// `evidence` : résultat aussi écrit dans quality/reports/a11y (dossier de preuves ISO 25010).
test.describe.configure({ mode: 'parallel' });
// La trace d'un échec dure plus longtemps que le test ; le message donne déjà l'élément et sa mesure.
test.use({ trace: 'off', screenshot: 'only-on-failure' });

type Screen = { name: string; url: string; evidence?: boolean };

const SCREENS: Record<string, Screen[]> = {
  visitor: [
    { name: 'connexion', url: '/login', evidence: true },
    { name: 'inscription', url: '/register', evidence: true },
    { name: 'mot-de-passe-oublie', url: '/forgot-password' },
    { name: 'page-inconnue', url: '/cette-page-nexiste-pas' },
  ],
  candidate: [
    { name: 'tableau-de-bord-candidat', url: '/candidate' },
    { name: 'recommandations', url: '/candidate/recommendations' },
    { name: 'profil-candidat', url: '/candidate/profile' },
    { name: 'recherche-offres', url: '/candidate/jobs', evidence: true },
    { name: 'candidatures', url: '/candidate/applications', evidence: true },
    { name: 'evenements', url: '/candidate/events' },
    { name: 'marche', url: '/candidate/market' },
    { name: 'mes-entrainements', url: '/candidate/practice' },
    { name: 'favoris', url: '/candidate/saved' },
    { name: 'aide', url: '/help' },
    { name: 'securite', url: '/security' },
  ],
  recruiter: [
    { name: 'tableau-de-bord-recruteur', url: '/recruiter', evidence: true },
    { name: 'offres-recruteur', url: '/recruiter/jobs' },
    { name: 'nouvelle-offre', url: '/recruiter/jobs/new' },
    { name: 'cvtheque', url: '/recruiter/talents' },
    { name: 'vivier', url: '/recruiter/talent-pool' },
    { name: 'entreprise', url: '/recruiter/company' },
    { name: 'equipe', url: '/recruiter/team' },
    { name: 'profil-recruteur', url: '/recruiter/profile' },
    { name: 'evenements-recruteur', url: '/recruiter/events' },
    { name: 'abonnement', url: '/recruiter/subscription' },
    { name: 'modeles-messages', url: '/recruiter/templates' },
    { name: 'validation-offres', url: '/recruiter/approvals' },
    { name: 'equite', url: '/recruiter/fairness' },
    { name: 'propositions', url: '/recruiter/offers' },
    { name: 'modeles-propositions', url: '/recruiter/offers/templates' },
  ],
  admin: [
    { name: 'tableau-de-bord-admin', url: '/admin' },
    { name: 'utilisateurs', url: '/admin/users' },
    { name: 'offres-admin', url: '/admin/jobs' },
    { name: 'avis', url: '/admin/reviews' },
    { name: 'equite-admin', url: '/admin/fairness' },
    { name: 'support', url: '/admin/support' },
    { name: 'journal-audit', url: '/admin/audit-log', evidence: true },
  ],
};

/** Écrans dont l'adresse contient un identifiant : atteints par le premier lien correspondant d'une liste. */
const LINKED: Record<string, { name: string; from: string; link: RegExp; to?: (href: string) => string }[]> = {
  candidate: [
    { name: 'detail-offre', from: '/candidate/jobs', link: /^\/candidate\/jobs\/[0-9a-f-]+$/ },
    {
      name: 'score-compatibilite',
      from: '/candidate/jobs',
      link: /^\/candidate\/jobs\/[0-9a-f-]+$/,
      to: (href) => href.replace('/jobs/', '/match/'),
    },
    {
      name: 'simulation-entretien',
      from: '/candidate/jobs',
      link: /^\/candidate\/jobs\/[0-9a-f-]+$/,
      to: (href) => href.replace('/jobs/', '/practice/'),
    },
  ],
  recruiter: [
    { name: 'classement-candidats', from: '/recruiter/jobs', link: /^\/recruiter\/jobs\/[0-9a-f-]+\/candidates/ },
    {
      name: 'modifier-offre',
      from: '/recruiter/jobs',
      link: /^\/recruiter\/jobs\/[0-9a-f-]+\/candidates/,
      to: (href) => href.replace(/\/candidates.*/, '/edit'),
    },
    {
      name: 'test-technique',
      from: '/recruiter/jobs',
      link: /^\/recruiter\/jobs\/[0-9a-f-]+\/candidates/,
      to: (href) => href.replace(/\/candidates.*/, '/test'),
    },
    {
      name: 'premier-entretien',
      from: '/recruiter/jobs',
      link: /^\/recruiter\/jobs\/[0-9a-f-]+\/candidates/,
      to: (href) => href.replace(/\/candidates.*/, '/first-interview'),
    },
  ],
};

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  // Les données chargées, et non l'écran d'attente.
  await page.waitForLoadState('networkidle');
}

async function firstLink(page: Page, pattern: RegExp) {
  const hrefs = await page.locator('main a[href]').evaluateAll((links) => links.map((a) => a.getAttribute('href') ?? ''));
  const href = hrefs.find((h) => pattern.test(h));
  expect(href, `aucun lien ${pattern}`).toBeTruthy();
  return href as string;
}

/**
 * Contraste mesuré à l'écran. axe-core ne juge pas un texte posé sur un dégradé ou un panneau translucide (« incomplete ») :
 * l'écran est photographié sans ses textes, et chaque texte est comparé aux pixels qui se trouvent derrière lui.
 */
async function lowContrast(page: Page, targets: string[]) {
  const texts = await page.evaluate((selectors) => {
    const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const rgba = (css: string) => {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = css;
      canvas.fillRect(0, 0, 1, 1);
      return [...canvas.getImageData(0, 0, 1, 1).data];
    };
    return selectors.flatMap((selector) => {
      const element = document.querySelector(selector);
      if (!element || element.closest(':disabled, [aria-disabled="true"]')) return [];
      const style = getComputedStyle(element);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      return [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
        .flatMap((node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return [...range.getClientRects()].map((r) => ({
            selector, color: rgba(style.color), 
            // Un dessin fait de caractères (étoiles d'une note) suit la règle des images : 3:1.
            required: large || element.closest('[role="img"]') ? 3 : 4.5,
            box: [r.x + scrollX, r.y + scrollY, r.width, r.height],
            // Caché par le défilement d'un parent : rien à lire à cet endroit.
            visible: r.width > 1 && r.height > 1 && document.elementsFromPoint(r.x + r.width / 2, r.y + r.height / 2).includes(element),
          }));
        });
    });
  }, targets);
  const style = await page.addStyleTag({ content: '*, *::before, *::after, *::placeholder { color: transparent !important; transition: none !important; }' });
  const image = (await page.screenshot({ fullPage: false })).toString('base64');
  await style.evaluate((node) => (node as Element).remove());

  const blank = await page.context().newPage();
  const low = await blank.evaluate(async ({ image, texts }) => {
    const picture = new Image();
    picture.src = `data:image/png;base64,${image}`;
    await picture.decode();
    const canvas = new OffscreenCanvas(picture.width, picture.height).getContext('2d', { willReadFrequently: true })!;
    canvas.drawImage(picture, 0, 0);
    const luminance = (rgb: number[]) => {
      const [r, g, b] = rgb.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    return texts.filter((t) => t.visible).flatMap(({ selector, color, required, box: [x, y, w, h] }) => {
      const { data } = canvas.getImageData(Math.ceil(x), Math.ceil(y), Math.max(1, Math.floor(w)), Math.max(1, Math.floor(h)));
      const ratios: number[] = [];
      for (let i = 0; i < data.length; i += 4) {
        if (!data[i + 3]) continue; // hors de la photo : une ligne coupée par le bord de l'écran
        const back = [data[i], data[i + 1], data[i + 2]];
        const front = back.map((v, c) => (color[c] * color[3] + v * (255 - color[3])) / 255);
        const [a, b] = [luminance(front), luminance(back)];
        ratios.push((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05));
      }
      // 5e centile : le plus mauvais fond, sans les quelques pixels d'un trait ou d'une bordure.
      const worst = ratios.sort((a, b) => a - b)[Math.floor(ratios.length * 0.05)];
      return worst !== undefined && worst < required ? [`${selector} ${worst.toFixed(2)}:1 au lieu de ${required}:1`] : [];
    });
  }, { image, texts });
  await blank.close();
  return low;
}

/** Attend que la page ne change plus de hauteur pendant une seconde : des données arrivent encore après le premier affichage. */
async function settled(page: Page) {
  let height = -1;
  let same = 0;
  for (let i = 0; i < 40 && same < 4; i++) {
    const now = await page.evaluate(() => document.documentElement.scrollHeight);
    same = now === height ? same + 1 : 0;
    height = now;
    await page.waitForTimeout(250);
  }
  return height;
}

async function audit(page: Page, name: string, evidence: boolean) {
  // L'écran entier est affiché d'un coup, pour mesurer aussi le bas des pages.
  const height = await settled(page);
  await page.setViewportSize({ width: 1280, height: Math.min(Math.max(height, 720), 6000) });
  await settled(page);
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const unsure = result.incomplete.filter((r) => r.id === 'color-contrast').flatMap((r) => r.nodes);
  // Un élément qui bouge entre le relevé et la photo donne un faux écart ; un vrai défaut se retrouve à chaque mesure.
  let low = await lowContrast(page, unsure.map((n) => n.target.join(' ')));
  for (let retry = 0; low.length && retry < 2; retry++) {
    await settled(page);
    const again = await lowContrast(page, unsure.map((n) => n.target.join(' ')));
    low = low.filter((text) => again.includes(text));
  }
  if (evidence) {
    const dir = path.join(__dirname, '..', '..', 'reports', 'a11y');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify(result.violations, null, 2));
  }
  expect.soft([...new Set(low)], 'contrastes mesurés à l’écran').toEqual([]);
  const blocking = result.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious');
  expect(
    blocking.map((v) => `${v.id} (${v.impact}) : ${v.nodes.map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? ''}`).join(' | ')}`),
  ).toEqual([]);
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const [role, screens] of Object.entries(SCREENS)) {
    test.describe(`accessibilité WCAG A/AA, ${role}, thème ${colorScheme === 'light' ? 'clair' : 'sombre'}`, () => {
      // Sans animation : un texte à moitié apparu fausserait la mesure des contrastes.
      test.use({ colorScheme, contextOptions: { reducedMotion: 'reduce' }, ...(role === 'visitor' ? {} : { storageState: stateFile(role) }) });
      test.beforeEach(({}, info) => {
        test.skip(info.project.name !== 'chromium', 'audit axe exécuté une fois (chromium)');
      });

      for (const screen of screens) {
        test(screen.name, async ({ page }) => {
          await open(page, screen.url);
          await audit(page, screen.name, Boolean(screen.evidence) && colorScheme === 'light');
        });
      }
      for (const screen of LINKED[role] ?? []) {
        test(screen.name, async ({ page }) => {
          await open(page, screen.from);
          const href = await firstLink(page, screen.link);
          await open(page, screen.to ? screen.to(href) : href);
          await audit(page, screen.name, false);
        });
      }
    });
  }
}
