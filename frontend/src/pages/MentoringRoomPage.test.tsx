import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mentoringApi, type MentoringRoomInfo } from '../api/mentoring';
import { HttpError } from '../lib/errors';
import { makeAccount } from '../test/fixtures';
import { stubMedia } from '../test/media';
import { renderAt } from '../test/render';
import type { Role } from '../types';
import { MentoringRoomPage } from './MentoringRoomPage';

const at = (minutes: number) => new Date(Date.now() + minutes * 60_000).toISOString();
const room = (starts: number): MentoringRoomInfo => ({
  id: 's1', kind: 'MOCK_INTERVIEW', otherName: 'Rim Ayadi', scheduledAt: at(starts), durationMinutes: 30, opensAt: at(starts - 15), closesAt: at(starts + 90), open: true,
});
const show = (role: Role) => renderAt(<MentoringRoomPage />, { route: '/mentoring/s1', path: '/mentoring/:sessionId', account: makeAccount(role) });

describe('mentoring room (FE-MENT-03)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('welcomes the candidate before the session', async () => {
    stubMedia();
    vi.spyOn(mentoringApi, 'roomInfo').mockResolvedValue(room(60));
    show('CANDIDATE');
    expect(await screen.findByRole('heading', { name: 'Entretien blanc' })).toBeInTheDocument();
    expect(screen.getByText('Rim Ayadi')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Entrer dans la salle' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Voir mes séances' })).toHaveAttribute('href', '/candidate/mentoring');
  });

  it('says that a session is cancelled, and offers to retry another failure', async () => {
    const info = vi.spyOn(mentoringApi, 'roomInfo').mockRejectedValue(new HttpError(409, 'Cette séance est annulée'));
    const { unmount } = show('RECRUITER');
    expect(await screen.findByText('Cette séance est annulée')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voir mes séances' })).toHaveAttribute('href', '/recruiter/mentoring');
    unmount();
    info.mockRejectedValue(new HttpError(503));
    show('RECRUITER');
    expect(await screen.findByRole('button', { name: 'Réessayer' })).toBeInTheDocument();
  });
});
