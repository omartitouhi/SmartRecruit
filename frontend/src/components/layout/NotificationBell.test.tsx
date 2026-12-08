import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { notificationsApi } from '../../api/notifications';
import { NotificationBell } from './NotificationBell';

vi.mock('../../api/notifications', () => ({
  notificationsApi: { list: vi.fn(), markRead: vi.fn(), readAll: vi.fn() },
}));

const item = {
  id: 'n1',
  type: 'APPLICATION_STATUS_CHANGED',
  message: 'Votre candidature est passée au statut INTERVIEW',
  link: '/candidate/applications',
  read: false,
  createdAt: '2026-01-01T10:00:00Z',
};

describe('NotificationBell', () => {
  beforeEach(() => {
    vi.mocked(notificationsApi.list).mockResolvedValue({ content: [item], unreadCount: 1, totalElements: 1 });
    vi.mocked(notificationsApi.markRead).mockResolvedValue();
    vi.mocked(notificationsApi.readAll).mockResolvedValue();
  });

  it('shows the unread count and marks a notification read when opened', async () => {
    render(
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>,
    );
    const button = await screen.findByRole('button', { name: 'Notifications, 1 non lues' });
    await userEvent.click(button);
    await userEvent.click(await screen.findByRole('menuitem', { name: /statut INTERVIEW/ }));
    await waitFor(() => expect(notificationsApi.markRead).toHaveBeenCalledWith('n1'));
  });

  it('marks everything as read from the menu', async () => {
    render(
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>,
    );
    await userEvent.click(await screen.findByRole('button', { name: /Notifications/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Tout marquer comme lu' }));
    await waitFor(() => expect(notificationsApi.readAll).toHaveBeenCalled());
  });

  it('shows an empty state without breaking when the call fails', async () => {
    vi.mocked(notificationsApi.list).mockRejectedValue(new Error('down'));
    render(
      <MemoryRouter>
        <NotificationBell />
      </MemoryRouter>,
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications' }));
    expect(await screen.findByText('Aucune notification.')).toBeTruthy();
  });
});
