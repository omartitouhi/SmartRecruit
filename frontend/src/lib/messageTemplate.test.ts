import { expect, it } from 'vitest';
import { fillTemplate } from './messageTemplate';

it('replaces the variables and drops the unknown ones', () => {
  expect(fillTemplate('Bonjour {prenom}, au sujet de {offre}.', { prenom: 'Amine', offre: 'Dev $& Java' })).toBe('Bonjour Amine, au sujet de Dev $& Java.');
  expect(fillTemplate('Bonjour {prenom},', {})).toBe('Bonjour,');
});
