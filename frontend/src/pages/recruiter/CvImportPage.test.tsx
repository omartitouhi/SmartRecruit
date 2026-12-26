import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cvImportsApi } from '../../api/cvImports';
import { makeAccount } from '../../test/fixtures';
import { EMAIL, jobByTitle, loginAs, resetDb } from '../../test/mockDb';
import { renderAt } from '../../test/render';
import { HttpError } from '../../lib/errors';
import { CvImportPage } from './CvImportPage';

vi.mock('../../api/client', async (original) => ({ ...(await original<typeof import('../../api/client')>()), isMocked: () => true }));

const show = () => renderAt(<CvImportPage />, { route: '/recruiter/imports', account: makeAccount('RECRUITER') });
const pdf = (name: string) => new File([name], name, { type: 'application/pdf' });

beforeEach(() => {
  resetDb();
  loginAs(EMAIL.recruiter);
});
afterEach(() => vi.restoreAllMocks());

describe('CV import (FE-IMPORT-01)', () => {
  it('imports a folder, skips other files and explains each failure', async () => {
    const user = userEvent.setup({ applyAccept: false });
    show();
    expect(await screen.findByText('Aucun CV importé')).toBeInTheDocument();
    const upload = vi.spyOn(cvImportsApi, 'upload');
    upload.mockRejectedValueOnce(new HttpError(422, 'Le PDF est protégé par mot de passe.'));
    // The system gives no type for this Word file.
    const word = new File(['w'], 'leila haddad.docx');
    await user.upload(screen.getByLabelText('Dossier de CV'), [pdf('secret.pdf'), pdf('sami trabelsi.pdf'), word, new File(['x'], 'notes.txt')]);
    expect(await screen.findByText('3 CV traités sur 3')).toBeInTheDocument();
    expect(screen.getByText('Nouveaux profils : 2')).toBeInTheDocument();
    expect(screen.getByText('Fichiers d’un autre format : 1')).toBeInTheDocument();
    expect(screen.getByText('Le PDF est protégé par mot de passe.')).toBeInTheDocument();
    expect(upload.mock.calls[2][0].type).toContain('wordprocessingml');
    expect(await screen.findByText('Sami Trabelsi')).toBeInTheDocument();
    expect(screen.getByText('Leila Haddad')).toBeInTheDocument();
  });

  it('ranks for an offer, writes with the link of the offer, and searches', async () => {
    const user = userEvent.setup();
    for (const name of ['sami trabelsi.pdf', 'leila haddad.pdf']) await cvImportsApi.upload(pdf(name));
    show();
    const offer = jobByTitle('Développeur·se backend');
    await screen.findByText('Sami Trabelsi');
    await user.selectOptions(screen.getByLabelText('Classer pour l’offre'), offer.id);
    expect(await screen.findByRole('columnheader', { name: 'Score' })).toBeInTheDocument();
    const link = await screen.findByRole('link', { name: 'Écrire à Sami Trabelsi' });
    expect(decodeURIComponent(link.getAttribute('href')!)).toContain(`/jobs/${offer.id}?src=invitation`);
    await user.type(screen.getByLabelText('Nom, poste ou compétence'), 'leila');
    expect(screen.queryByText('Sami Trabelsi')).not.toBeInTheDocument();
    await user.type(screen.getByLabelText('Nom, poste ou compétence'), 'zzz');
    await user.click(screen.getByRole('button', { name: 'Effacer la recherche' }));
    expect(screen.getByText('Sami Trabelsi')).toBeInTheDocument();
  });

  it('corrects the contact details and deletes the profile', async () => {
    const user = userEvent.setup();
    await cvImportsApi.upload(pdf('sami.pdf'));
    show();
    await user.click(await screen.findByRole('button', { name: 'Modifier les coordonnées de Sami' }));
    const name = screen.getByLabelText('Nom');
    await user.clear(name);
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    expect(screen.getByText('Indiquez le nom de la personne.')).toBeInTheDocument();
    await user.type(name, 'Sami T.');
    await user.type(screen.getByLabelText('E-mail'), 'sami@mail.tn');
    await user.click(screen.getByRole('button', { name: 'Enregistrer' }));
    const row = within((await screen.findByText('Sami T.')).closest('tr')!);
    expect(row.getByText('sami@mail.tn')).toBeInTheDocument();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await user.click(row.getByRole('button', { name: 'Supprimer le profil de Sami T.' }));
    await waitFor(() => expect(screen.getByText('Aucun CV importé')).toBeInTheDocument());
  });
});
