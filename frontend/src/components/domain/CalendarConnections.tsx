import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { calendarApi, openAuthorizationUrl } from '../../api/calendar';
import type { CalendarConnection, CalendarProviderId } from '../../types';
import { toUiError } from '../../lib/errors';
import { formatDate } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import { Button } from '../ui/Button';
import { Alert, ErrorState, SkeletonRows } from '../ui/States';
import { Tag } from '../ui/Tag';
import { useToast } from '../ui/toast';

const CONNECT_LABEL: Record<CalendarProviderId, string> = {
  google: 'Connecter Google Agenda',
  outlook: 'Connecter Outlook',
};

/**
 * FE-INT-04 — section « Agenda » du profil recruteur : connecter Google Agenda ou Outlook pour y retrouver
 * automatiquement les entretiens confirmés (BE-INT-04).
 */
export function CalendarConnections() {
  const connections = useAsync(() => calendarApi.connections(), []);
  const notify = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<CalendarProviderId | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function connect(provider: CalendarProviderId) {
    setBusy(provider);
    setError(null);
    try {
      openAuthorizationUrl(await calendarApi.authorize(provider), navigate);
    } catch (err) {
      setError(toUiError(err).message);
      setBusy(null);
    }
  }

  async function disconnect(connection: CalendarConnection) {
    setBusy(connection.provider);
    setError(null);
    try {
      await calendarApi.disconnect(connection.provider);
      connections.setData((list = []) =>
        list.map((c) => (c.provider === connection.provider
          ? { ...c, status: 'DISCONNECTED', accountEmail: null, connectedAt: null }
          : c)),
      );
      notify(`${connection.label} déconnecté.`);
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel" aria-labelledby="calendar-title" style={{ marginTop: 'var(--space-5)' }}>
      <h2 className="panel__title" id="calendar-title">
        Agenda
      </h2>
      <p className="muted">
        Les entretiens confirmés s’ajoutent à votre agenda, puis sont mis à jour ou retirés s’ils changent.
      </p>
      {error && <Alert tone="error">{error}</Alert>}
      {connections.error ? (
        <ErrorState error={connections.error} onRetry={connections.reload} />
      ) : connections.loading ? (
        <SkeletonRows rows={2} />
      ) : (
        <ul className="member-list" aria-label="Agendas">
          {(connections.data ?? []).map((connection) => (
            <CalendarRow
              key={connection.provider}
              connection={connection}
              busy={busy === connection.provider}
              disabled={busy !== null}
              onConnect={() => connect(connection.provider)}
              onDisconnect={() => disconnect(connection)}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function CalendarRow({ connection, busy, disabled, onConnect, onDisconnect }: {
  connection: CalendarConnection;
  busy: boolean;
  disabled: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
}) {
  const { status } = connection;
  return (
    <li className="member" aria-label={connection.label} style={{ flexWrap: 'wrap' }}>
      <span className="member__who">
        <span>
          <span className="cell-strong">{connection.label}</span> <StatusTag connection={connection} />
        </span>
        <span className="muted">{describe(connection)}</span>
      </span>
      <span className="toolbar" style={{ marginInlineStart: 'auto' }}>
        {status === 'CONNECTED' && (
          <Button variant="ghost" loading={busy} disabled={disabled} onClick={onDisconnect}>
            Déconnecter
          </Button>
        )}
        {status === 'NEEDS_RECONNECT' && (
          <>
            <Button variant="quiet" disabled={disabled} onClick={onDisconnect}>
              Déconnecter
            </Button>
            <Button loading={busy} disabled={disabled} onClick={onConnect}>
              Reconnecter
            </Button>
          </>
        )}
        {(status === 'DISCONNECTED' || status === 'UNAVAILABLE') && (
          <Button
            variant="ghost"
            loading={busy}
            disabled={disabled || status === 'UNAVAILABLE'}
            onClick={onConnect}
          >
            {CONNECT_LABEL[connection.provider]}
          </Button>
        )}
      </span>
    </li>
  );
}

function StatusTag({ connection }: { connection: CalendarConnection }) {
  switch (connection.status) {
    case 'CONNECTED':
      return <Tag tone="green">Connecté</Tag>;
    case 'NEEDS_RECONNECT':
      return <Tag tone="yellow">À reconnecter</Tag>;
    case 'UNAVAILABLE':
      return <Tag>Non configuré</Tag>;
    default:
      return <Tag>Non connecté</Tag>;
  }
}

function describe(connection: CalendarConnection) {
  switch (connection.status) {
    case 'CONNECTED':
      return `${connection.accountEmail ?? 'Compte connecté'} · depuis le ${formatDate(connection.connectedAt)}`;
    case 'NEEDS_RECONNECT':
      return 'L’accès a expiré ou a été retiré : reconnectez l’agenda pour reprendre la synchronisation.';
    case 'UNAVAILABLE':
      return 'Pas encore activé sur cette plateforme : contactez votre administrateur.';
    default:
      return 'Aucun agenda connecté.';
  }
}
