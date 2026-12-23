import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockHttp } from '../../test/http';
import { renderAt } from '../../test/render';
import type { PublicPortfolio } from '../../types';
import { PortfolioPage } from './PortfolioPage';

const full: PublicPortfolio = {
  slug: 'amira', firstName: 'Amira', lastName: 'Trabelsi', headline: 'Développeuse Java', location: 'Tunis', about: 'J’aime les API.',
  githubUrl: 'https://github.com/amira', linkedinUrl: 'https://www.linkedin.com/in/amira', websiteUrl: 'https://amira.tn',
  projects: [
    { title: 'Suivi de colis', description: 'Une API.', url: 'https://colis.tn', technologies: ['Java'] },
    { title: 'Sans lien', description: null, url: null, technologies: [] },
  ],
  skills: ['Kubernetes'],
  experiences: [
    { title: 'Dev', company: 'Carthage Fret', startDate: '2022-01', endDate: '2023-06', description: 'Backend.' },
    { title: 'Lead', company: 'Kerkennah Data', startDate: '2023-07', endDate: null, description: '' },
  ],
  education: [
    { degree: 'Master', institution: 'ESPRIT', year: 2021 },
    { degree: 'Licence', institution: 'ISI', year: 0 },
  ],
  certifications: [{ name: 'CKA', issuer: 'CNCF', issuedAt: '2025-01-01', expiresAt: null, credentialUrl: null }],
  languages: [{ language: 'Français', level: 'NATIVE' }, { language: 'Anglais', level: 'B2' }, { language: 'Arabe', level: null }],
};
const bare: PublicPortfolio = {
  ...full, headline: null, location: null, about: null, githubUrl: null, linkedinUrl: null, websiteUrl: null, projects: [],
  skills: null, experiences: null, education: [], certifications: null, languages: null,
};

let reply: { status?: number; data?: unknown };
let calls: ReturnType<typeof mockHttp>;
const show = () => renderAt(<PortfolioPage />, { route: '/p/amira', path: '/p/:slug' });
const section = (name: string) => within(screen.getByRole('region', { name }));

beforeEach(() => {
  reply = { data: full };
  calls = mockHttp(() => reply);
});

describe('public portfolio (FE-USER-07)', () => {
  it('shows a visitor everything the candidate shares', async () => {
    show();
    expect(await screen.findByRole('heading', { level: 1, name: 'Amira Trabelsi' })).toBeInTheDocument();
    expect(calls[0].url).toBe('/users/portfolios/amira');
    await waitFor(() => expect(document.title).toBe('Amira Trabelsi · SmartRecruit'));
    expect(screen.getByText('Développeuse Java')).toBeInTheDocument();
    const github = screen.getByRole('link', { name: 'GitHub' });
    expect(github).toHaveAttribute('href', 'https://github.com/amira');
    expect(github).toHaveAttribute('rel', 'noopener noreferrer nofollow');

    expect(section('Présentation').getByText('J’aime les API.')).toBeInTheDocument();
    expect(section('Projets').getByRole('link', { name: 'Suivi de colis' })).toHaveAttribute('href', 'https://colis.tn');
    expect(section('Projets').queryByRole('link', { name: 'Sans lien' })).not.toBeInTheDocument();
    expect(section('Compétences').getByText('Kubernetes')).toBeInTheDocument();
    expect(section('Expériences').getByText(/– aujourd’hui/)).toBeInTheDocument();
    expect(section('Formation').getByText('Master, ESPRIT (2021)')).toBeInTheDocument();
    expect(section('Formation').getByText('Licence, ISI')).toBeInTheDocument();
    expect(section('Certifications').getByText('CKA, CNCF')).toBeInTheDocument();
    expect(['Français', 'Anglais (B2)', 'Arabe'].every((l) => section('Langues').getByText(l))).toBe(true);
  });

  it('hides the parts that are not shared', async () => {
    reply = { data: bare };
    show();
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryAllByRole('region')).toHaveLength(0);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
  });

  it('says when the link does not exist any more', async () => {
    reply = { status: 404 };
    show();
    expect(await screen.findByText('Portfolio introuvable')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Réessayer' })).not.toBeInTheDocument();
  });

  it('offers a retry on another failure', async () => {
    reply = { status: 503 };
    show();
    const retry = await screen.findByRole('button', { name: 'Réessayer' });
    reply = { data: full };
    fireEvent.click(retry);
    expect(await screen.findByRole('heading', { level: 1, name: 'Amira Trabelsi' })).toBeInTheDocument();
  });
});
