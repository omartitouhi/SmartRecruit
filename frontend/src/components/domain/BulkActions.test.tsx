import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applicationsApi } from '../../api/applications';
import { messagesApi } from '../../api/messages';
import { HttpError } from '../../lib/errors';
import { placesOf, standardPipeline } from '../../lib/pipeline';
import { makeApplication } from '../../test/fixtures';
import { renderAt } from '../../test/render';
import { BulkActions } from './BulkActions';

const a = makeApplication({ id: 'a' });
const b = makeApplication({ id: 'b' });
const rows = [
  { application: a, name: 'Amel Ben Ali', firstName: 'Amel' },
  { application: b, name: 'Candidat n°2', firstName: null },
];
const onMoved = vi.fn();
const onClear = vi.fn();
const show = () =>
  renderAt(<BulkActions rows={rows} places={placesOf(standardPipeline())} jobTitle="Développeur" onMoved={onMoved} onClear={onClear} />);

beforeEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  vi.spyOn(messagesApi, 'templates').mockResolvedValue([]);
});

describe('actions on several applications (BE-PIPE-05)', () => {
  it('needs a reason to refuse, then reports each failure', async () => {
    const user = userEvent.setup();
    const bulkMove = vi.spyOn(applicationsApi, 'bulkMove').mockResolvedValue({ updated: [a], failed: [{ applicationId: 'b', error: 'Transition impossible' }] });
    show();
    await user.selectOptions(screen.getByLabelText('Action'), 'Passer à « Non retenue »');
    await user.click(screen.getByRole('button', { name: 'Refuser 2 candidatures' }));
    expect(screen.getByText(/Choisissez un motif/)).toBeInTheDocument();
    expect(bulkMove).not.toHaveBeenCalled();
    await user.selectOptions(screen.getByLabelText('Motif du refus'), 'POSITION_FILLED');
    await user.click(screen.getByRole('button', { name: 'Refuser 2 candidatures' }));
    expect(bulkMove).toHaveBeenCalledWith({ applicationIds: ['a', 'b'], status: 'REJECTED', rejectionReason: 'POSITION_FILLED' });
    expect(await screen.findByText(/Transition impossible/)).toHaveTextContent('Candidat n°2 : Transition impossible');
    expect(onMoved).toHaveBeenCalledWith([a]);
    expect(onClear).toHaveBeenCalledWith(['a']);
  });

  it('writes to each candidate in their own conversation, with their first name when it is known', async () => {
    const user = userEvent.setup();
    const send = vi.spyOn(messagesApi, 'send').mockRejectedValue(new HttpError(409, 'Conversation terminée'));
    show();
    await user.selectOptions(screen.getByLabelText('Action'), 'Envoyer un message');
    await user.type(screen.getByLabelText('Message aux candidats'), 'Bonjour {{prenom}, au sujet de {{offre}.');
    await user.click(screen.getByRole('button', { name: 'Envoyer' }));
    expect(send.mock.calls).toEqual([
      ['a', 'Bonjour Amel, au sujet de Développeur.'],
      ['b', 'Bonjour, au sujet de Développeur.'],
    ]);
    expect(await screen.findAllByText(/Conversation terminée/)).toHaveLength(2);
    expect(onClear).toHaveBeenCalledWith([]);
  });
});
