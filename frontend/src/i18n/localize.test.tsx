import { Link, NavLink } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localize } from './localize';
import { createTranslator, startLang, translate } from './translate';

const Fragment = Symbol('fragment');
const holder = globalThis as { smartrecruitTranslate?: unknown };
const originalConfirm = window.confirm;

afterEach(() => {
  delete holder.smartrecruitTranslate;
  window.confirm = originalConfirm;
  document.documentElement.lang = 'fr';
  document.documentElement.dir = 'ltr';
});

describe('interface in French', () => {
  it('leaves every text as written', () => {
    const props = { title: 'Offres', children: 'Offres' };
    expect(localize('p', props, Fragment)).toBe(props);
    expect(translate('Offres')).toBe('Offres');
  });
});

describe('interface in English (FE-UI-01)', () => {
  const confirm = vi.fn((_message?: string) => true);
  beforeEach(async () => {
    confirm.mockClear();
    window.confirm = confirm;
    await startLang('en');
  });

  it('translates the text and the visible attributes of an element', () => {
    const props = { title: 'Offres', 'aria-label': 'Tableau de bord', className: 'Offres', tabIndex: 0, children: 'Offres' };
    expect(localize('a', props, Fragment)).toEqual({ ...props, title: 'Jobs', 'aria-label': 'Dashboard', children: 'Jobs' });
    expect(props.children).toBe('Offres');
    expect(document.documentElement.lang).toBe('en');
    expect(translate('Offres')).toBe('Jobs');
  });

  it('translates the texts among several children, and those of a fragment', () => {
    const icon = { type: 'svg' };
    expect(localize(Fragment, { children: [icon, 'Offres', 3] }, Fragment).children).toEqual([icon, 'Jobs', 3]);
    expect(localize('p', { children: icon }, Fragment).children).toBe(icon);
  });

  it('translates the children a component passes on', () => {
    expect(localize('button', { children: [null, ['Appliquer ', '4 éléments', ' et enregistrer']] }, Fragment).children).toEqual([
      null,
      ['Apply ', '4 items', ' and save'],
    ]);
  });

  it('does not take a text written by people for a short label', () => {
    expect(translate('Stage data analyst')).toBe('Stage data analyst');
    expect(translate('Dans la section sur vos données')).toBe('Dans la section sur vos données');
    expect(translate('3 sur 5')).toBe('3 out of 5');
    expect(translate('Chrome sur Windows')).toBe('Chrome on Windows');
    expect(translate('· 2 ans')).toBe('· 2 years');
    expect(translate('51 à 200 personnes · depuis 2009')).toBe('51 to 200 people · since 2009');
  });

  it('translates the links of the router, which do not use the runtime of the application', () => {
    expect(localize(Link, { to: '/', children: 'Offres' }, Fragment).children).toBe('Jobs');
    expect(localize(NavLink, { to: '/', children: 'Offres' }, Fragment).children).toBe('Jobs');
  });

  it('leaves components and translate="no" alone', () => {
    const component = { title: 'Offres' };
    expect(localize(() => null, component, Fragment)).toBe(component);
    const typed = { translate: 'no', children: 'Offres' };
    expect(localize('p', typed, Fragment)).toBe(typed);
  });

  it('translates the questions of window.confirm', () => {
    window.confirm('Déconnecter tous les autres appareils ?');
    expect(confirm).toHaveBeenLastCalledWith('Disconnect all the other devices?');
    window.confirm();
    expect(confirm).toHaveBeenLastCalledWith(undefined);
  });
});

describe('interface in Arabic', () => {
  beforeEach(() => startLang('ar'));

  it('reads from right to left', () => {
    expect(document.documentElement.lang).toBe('ar');
    expect(document.documentElement.dir).toBe('rtl');
    expect(translate('Offres')).toBe('العروض');
  });

  it('counts with the right form of the word', () => {
    expect(translate('1 offre')).toBe('عرض واحد');
    expect(translate('2 offres')).toBe('عرضان');
    expect(translate('3 offres')).toBe('3 عروض');
    expect(translate('11 offres')).toBe('11 عرضا');
    expect(translate('103 offres')).toBe('103 عروض');
    expect(translate('0 offre')).toBe('0 عروض');
    // The number is shown apart: the word stays alone.
    expect(translate('offres')).toBe('عروض');
  });

  it('counts inside a sentence', () => {
    expect(translate('2 ans')).toBe('سنتان');
    expect(translate('5 éléments')).toBe('5 عناصر');
    expect(translate('1 jour avant le premier jour')).toBe('يوم واحد قبل أول يوم عمل');
    expect(translate('12 jours après le premier jour')).toBe('12 يوما بعد أول يوم عمل');
  });

  it('leaves a single « | » in a text', () => {
    expect(translate('Les tables de l’entrée sont créées avant votre requête. Le résultat s’affiche ligne par ligne, colonnes séparées par |.')).toMatch(/ \|\.$/);
  });
});

describe('translator limits', () => {
  const t = createTranslator({ 'Bonjour {}': 'Hello {0}', 'Bonjour {} de {}': 'Hello {0} from {1}', offre: 'job' });

  it('prefers the most precise pattern', () => {
    expect(t('Bonjour Amira de Tunis')).toBe('Hello Amira from Tunis');
    expect(t('Bonjour Amira')).toBe('Hello Amira');
  });

  it('leaves blanks, unknown counted words and long texts written by people', () => {
    expect(t('  ')).toBe('  ');
    expect(t('3 inconnus')).toBe('3 inconnus');
    const long = `Bonjour ${'a'.repeat(300)}`;
    expect(t(long)).toBe(long);
  });

  it('still translates after its cache has been emptied', () => {
    for (let i = 0; i <= 5001; i++) t(`texte ${i}`);
    expect(t('2 offre')).toBe('2 job');
  });
});
