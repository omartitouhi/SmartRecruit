import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { notificationsApi, type AppNotification } from '../../api/notifications';
import { USE_MOCKS } from '../../api/client';
import { LOCALE } from '../../i18n/lang';
import { forgetOtherAccount } from '../../lib/push';
import { PushToggle } from './PushToggle';

const POLL_MS = 60_000;

/** FE-NOTIF-01: bell with the unread count and the latest notifications. Refreshes every minute. */
export function NotificationBell({ accountId }: { accountId?: string }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    try {
      const page = await notificationsApi.list();
      setItems(page.content);
      setUnread(page.unreadCount);
    } catch {
      // a failing notification call must never disturb the page
    }
  }, []);

  useEffect(() => {
    if (USE_MOCKS) return;
    void refresh();
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (accountId) void forgetOtherAccount(accountId).catch(() => undefined);
  }, [accountId]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  if (USE_MOCKS) return null;

  async function openItem(item: AppNotification) {
    setOpen(false);
    if (!item.read) {
      await notificationsApi.markRead(item.id).catch(() => undefined);
      void refresh();
    }
    if (item.link) navigate(item.link);
  }

  async function readAll() {
    await notificationsApi.readAll().catch(() => undefined);
    void refresh();
  }

  return (
    <div className="bell" ref={ref}>
      <button
        type="button"
        className="btn btn--quiet bell__button"
        aria-label={unread > 0 ? `Notifications, ${unread} non lues` : 'Notifications'}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M6 9a6 6 0 0112 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 004 0" />
        </svg>
        {unread > 0 && <span className="bell__badge">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="account__menu bell__menu">
          <div className="bell__head">
            <b>Notifications</b>
            {unread > 0 && (
              <button type="button" className="btn btn--quiet" onClick={() => void readAll()}>
                Tout marquer comme lu
              </button>
            )}
          </div>
          {items.length === 0 ? (
            <p className="muted bell__empty">Aucune notification.</p>
          ) : (
            items.map((item) => (
              <button
                key={item.id}
                type="button"
                className="account__item bell__item"
                data-unread={!item.read}
                onClick={() => void openItem(item)}
              >
                {item.message}
                <span className="muted bell__date">{new Date(item.createdAt).toLocaleString(LOCALE)}</span>
              </button>
            ))
          )}
          {accountId && <PushToggle accountId={accountId} />}
        </div>
      )}
    </div>
  );
}
