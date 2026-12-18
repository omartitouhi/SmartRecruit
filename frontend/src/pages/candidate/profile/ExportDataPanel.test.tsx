import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { candidatesApi } from '../../../api/candidates';
import { HttpError } from '../../../lib/errors';
import { renderAt } from '../../../test/render';
import { ExportDataPanel } from './ExportDataPanel';

vi.mock('../../../api/candidates', async (original) => ({
  ...(await original<typeof import('../../../api/candidates')>()),
  candidatesApi: { exportMyData: vi.fn() },
}));

const api = vi.mocked(candidatesApi);

beforeEach(() => {
  vi.resetAllMocks();
  URL.createObjectURL = vi.fn(() => 'blob:export');
  URL.revokeObjectURL = vi.fn();
});

describe('ExportDataPanel (FE-USER-04)', () => {
  it('downloads the archive and confirms it', async () => {
    const user = userEvent.setup();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const file = new Blob(['{}'], { type: 'application/json' });
    api.exportMyData.mockResolvedValue({ file, filename: 'smartrecruit-export-2026-12-19.json' });
    renderAt(<ExportDataPanel />);

    await user.click(screen.getByRole('button', { name: 'Télécharger mes données' }));

    expect(await screen.findByText(/téléchargées dans le fichier smartrecruit-export-2026-12-19\.json/)).toBeInTheDocument();
    expect(URL.createObjectURL).toHaveBeenCalledWith(file);
    expect(click).toHaveBeenCalledTimes(1);
    click.mockRestore();
  });

  it('shows the error when the export fails', async () => {
    const user = userEvent.setup();
    api.exportMyData.mockRejectedValue(new HttpError(500, 'Export impossible pour le moment.'));
    renderAt(<ExportDataPanel />);

    await user.click(screen.getByRole('button', { name: 'Télécharger mes données' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/.+/);
    expect(screen.queryByText(/téléchargées/)).not.toBeInTheDocument();
  });
});
