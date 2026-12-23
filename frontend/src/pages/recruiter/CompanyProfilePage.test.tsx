import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeAccount, makeCompany } from '../../test/fixtures';
import { mockHttp, sentBody } from '../../test/http';
import { renderAt } from '../../test/render';
import { CompanyProfilePage } from './CompanyProfilePage';

const COMPANY = '/users/companies/company-1';
type Reply = { status?: number; data?: unknown };
let routes: Record<string, Reply>;
let calls: ReturnType<typeof mockHttp>;
const sent = (method: string, url: string) => calls.filter((c) => c.method === method && c.url === url);
const show = (route = '/recruiter/company') => renderAt(<CompanyProfilePage />, { route, account: makeAccount('RECRUITER') });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const add = (label: string, value: string) => {
  type(label, value);
  fireEvent.keyDown(screen.getByLabelText(label), { key: 'Enter' });
};
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

beforeEach(() => {
  routes = { 'get /users/companies/me': { data: makeCompany() } };
  calls = mockHttp((c) => routes[`${c.method} ${c.url}`] ?? { status: 404 });
});

describe('rich company page (FE-COMP-11 to 16)', () => {
  it('sends the brand, the facts, the links, the stack and the life of the company', async () => {
    routes[`patch ${COMPANY}`] = { data: makeCompany({ technologies: ['PostgreSQL'], foundedYear: 2012 }) };
    show();
    await screen.findByLabelText('Slogan');
    type('Slogan', ' Le fret suivi. ');
    type('Présentation', 'Transitaire à Radès.');
    type('Couleur de marque', '#1a73e8');
    type('Effectif', '11-50');
    type('Année de création', '2012');
    type('Site web', 'https://carthage.tn');
    type('LinkedIn', ' https://linkedin.com/company/cf ');
    add('Technologies', 'postgres');
    add('Valeurs', 'Entraide');
    type('Vidéo de présentation', 'https://youtu.be/abcdefghijk');
    fireEvent.click(screen.getByRole('button', { name: 'Ajouter un témoignage', hidden: true }));
    type('Prénom et nom', 'Ines Gharbi');
    type('Poste', 'Comptable');
    type('Ce que cette personne raconte', 'Une équipe soudée.');
    expect(screen.getByText('11 à 50 personnes · depuis 2012')).toBeInTheDocument();
    expect(screen.getByText('2 liens')).toBeInTheDocument();
    expect(screen.getByText('1 valeur · 1 témoignage · vidéo')).toBeInTheDocument();
    save();
    expect(await screen.findByText('Entreprise enregistrée.')).toBeInTheDocument();
    expect(sentBody(sent('patch', COMPANY)[0])).toMatchObject({
      tagline: 'Le fret suivi.',
      description: 'Transitaire à Radès.',
      brandColor: '#1a73e8',
      size: '11-50',
      foundedYear: 2012,
      website: 'https://carthage.tn',
      socialLinks: { linkedin: 'https://linkedin.com/company/cf' },
      technologies: ['postgres'],
      values: ['Entraide'],
      videoUrl: 'https://youtu.be/abcdefghijk',
      testimonials: [{ name: 'Ines Gharbi', jobTitle: 'Comptable', text: 'Une équipe soudée.' }],
      bannerUrl: null,
    });
    // The technologies come back under their catalogue name.
    expect(screen.getByRole('button', { name: 'Retirer PostgreSQL', hidden: true })).toBeInTheDocument();
  });

  it('opens the folded section of each invalid field, without calling the API', async () => {
    show();
    await screen.findByLabelText('Slogan');
    type('Adresse de la bannière', 'ftp://x');
    type('Année de création', '1500');
    type('Site web', 'http://carthage.tn');
    type('GitHub', 'github.com/cf');
    type('Vidéo de présentation', 'https://exemple.tn/video');
    add('Avantages', 'x'.repeat(61));
    save();
    expect(screen.getByLabelText('Adresse de la bannière')).toBeInvalid();
    expect(screen.getByText('60 caractères au maximum chacun.')).toBeInTheDocument();
    for (const [title, field] of [['En bref', 'Année de création'], ['Site et réseaux', 'GitHub'], ['Vie de l’entreprise', 'Vidéo de présentation']]) {
      expect(screen.getByLabelText(field)).toBeInvalid();
      expect(screen.getByText(title).closest('details')).toHaveAttribute('open');
    }
    expect(sent('patch', COMPANY)).toHaveLength(0);
  });

  it('shows the server error of an item under its list', async () => {
    routes[`patch ${COMPANY}`] = {
      status: 400,
      data: { message: 'Requête invalide.', fieldErrors: { 'technologies[0]': 'Technologie inconnue.', socialLinks: 'Réseau non pris en charge.' } },
    };
    show();
    await screen.findByLabelText('Slogan');
    add('Technologies', 'Zorglub');
    save();
    expect(await screen.findByText('Technologie inconnue.')).toBeInTheDocument();
    expect(screen.getByText('Réseau non pris en charge.')).toBeInTheDocument();
    expect(screen.getByText('Requête invalide.')).toBeInTheDocument();
    // The next submission is refused by the form itself: the old answer of the server goes away.
    type('Nom de l’entreprise', '');
    save();
    expect(screen.getByText('Le nom est obligatoire.')).toBeInTheDocument();
    expect(screen.queryByText('Requête invalide.')).not.toBeInTheDocument();
  });

  it('welcomes a new recruiter, and retries a failed load', async () => {
    routes['get /users/companies/me'] = { status: 503 };
    show('/recruiter/company?welcome=1');
    await screen.findByText('Service indisponible');
    delete routes['get /users/companies/me'];
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    expect(await screen.findByText('Bienvenue sur SmartRecruit')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Créer mon entreprise' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Photos' })).not.toBeInTheDocument();
  });

  it('updates the photos and the sites next to the form', async () => {
    routes['get /users/companies/me'] = { data: makeCompany({ photos: [{ id: 'p1', url: '/api/v1/p1' }] }) };
    routes[`delete ${COMPANY}/photos/p1`] = {};
    routes[`post ${COMPANY}/sites`] = { data: { id: 's1', name: 'Siège', address: '12 rue du Lac', city: 'Tunis' } };
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Supprimer la photo 1' }));
    await waitFor(() => expect(screen.queryByRole('img', { name: 'Photo 1' })).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Ajouter un site' }));
    type('Nom du site', 'Siège');
    type('Adresse', '12 rue du Lac');
    type('Ville', 'Tunis');
    const form = within(screen.getByLabelText('Nom du site').closest('form') ?? document.body);
    fireEvent.click(form.getAllByRole('button', { name: /Ajouter|Enregistrer/ }).at(-1)!);
    expect(await screen.findByText(/12 rue du Lac/)).toBeInTheDocument();
    expect(sentBody(sent('post', `${COMPANY}/sites`)[0])).toEqual({ name: 'Siège', address: '12 rue du Lac', city: 'Tunis' });
  });
});
