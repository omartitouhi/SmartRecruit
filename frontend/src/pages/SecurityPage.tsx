import { useState, type FormEvent } from 'react';
import { authApi } from '../api/auth';
import { isMocked } from '../api/client';
import { Button } from '../components/ui/Button';
import { TextField } from '../components/ui/Field';
import { QrCode } from '../components/ui/QrCode';
import { Alert, ErrorState, SkeletonRows } from '../components/ui/States';
import { Tag } from '../components/ui/Tag';
import { useToast } from '../components/ui/toast';
import { useAuth } from '../auth/context';
import { deviceName } from '../lib/device';
import { downloadBlob } from '../lib/download';
import { toUiError } from '../lib/errors';
import { formatDateTime, pluralize } from '../lib/format';
import { useAsync, useDocumentTitle } from '../lib/useAsync';
import type { Session, TwoFactorSetup, TwoFactorStatus } from '../types';

/** FE-AUTH-07, FE-AUTH-08 : double authentification et appareils connectés. */
export function SecurityPage() {
  useDocumentTitle('Sécurité');
  return (
    <div className="page page--doc">
      <header className="page-head">
        <h1 className="page-head__title">Sécurité</h1>
      </header>
      <div className="stack stack--lg">
        <TwoFactor />
        <Sessions />
      </div>
    </div>
  );
}

function TwoFactor() {
  const notify = useToast();
  const status = useAsync(() => authApi.twoFactor(), []);
  const [setup, setSetup] = useState<TwoFactorSetup | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[] | null>(null);
  const [disabling, setDisabling] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(false);
    }
  }

  const start = () => run(async () => setSetup(await authApi.setupTwoFactor()));

  function enable(e: FormEvent) {
    e.preventDefault();
    if (!/^\d{6}$/.test(value.replace(/\s/g, ''))) return setError('Saisissez les 6 chiffres affichés par l’application.');
    void run(async () => {
      const { backupCodes: codes } = await authApi.enableTwoFactor(value.replace(/\s/g, ''));
      setBackupCodes(codes);
      setSetup(null);
      setValue('');
      status.setData({ enabled: true, backupCodesLeft: codes.length });
      notify('Double authentification activée.');
    });
  }

  function disable(e: FormEvent) {
    e.preventDefault();
    if (!value) return setError('Saisissez votre mot de passe.');
    void run(async () => {
      await authApi.disableTwoFactor(value);
      setDisabling(false);
      setBackupCodes(null);
      setValue('');
      status.setData({ enabled: false, backupCodesLeft: 0 });
      notify('Double authentification désactivée.');
    });
  }

  function cancel() {
    setSetup(null);
    setDisabling(false);
    setValue('');
    setError(null);
  }

  return (
    <section className="panel" aria-labelledby="2fa-title">
      <h2 className="panel__title" id="2fa-title">
        Double authentification {status.data?.enabled && <Tag tone="green">Active</Tag>}
      </h2>
      <p className="panel__sub">Un code de votre téléphone s’ajoute au mot de passe : un mot de passe volé ne suffit plus.</p>
      {status.error ? (
        <ErrorState error={status.error} onRetry={status.reload} />
      ) : !status.data ? (
        <SkeletonRows rows={1} />
      ) : (
        <div className="stack">
          {backupCodes && <BackupCodes codes={backupCodes} />}
          {setup ? (
            <form className="form" onSubmit={enable} noValidate>
              <ol>
                <li>Ouvrez Google Authenticator ou une application équivalente.</li>
                <li>Scannez ce code, ou saisissez la clé à la main.</li>
                <li>Entrez le code à 6 chiffres affiché.</li>
              </ol>
              <QrCode text={setup.otpauthUrl} label="QR code à scanner avec l’application" />
              <p>
                Clé : <code>{setup.secret.match(/.{1,4}/g)!.join(' ')}</code>
              </p>
              {isMocked('auth') && <p className="field__hint">Démonstration : n’importe quel code à 6 chiffres convient.</p>}
              <TextField label="Code à 6 chiffres" inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={value} onChange={(e) => setValue(e.target.value)} error={error ?? undefined} autoFocus />
              <div className="detail-actions">
                <Button type="submit" loading={busy}>
                  Activer
                </Button>
                <Button variant="ghost" disabled={busy} onClick={cancel}>
                  Annuler
                </Button>
              </div>
            </form>
          ) : disabling ? (
            <form className="form" onSubmit={disable} noValidate>
              <TextField label="Votre mot de passe" type="password" autoComplete="current-password" value={value} onChange={(e) => setValue(e.target.value)} error={error ?? undefined} autoFocus />
              <div className="detail-actions">
                <Button type="submit" variant="danger" loading={busy}>
                  Désactiver
                </Button>
                <Button variant="ghost" disabled={busy} onClick={cancel}>
                  Annuler
                </Button>
              </div>
            </form>
          ) : (
            <Summary status={status.data} busy={busy} error={error} onEnable={start} onDisable={() => setDisabling(true)} />
          )}
        </div>
      )}
    </section>
  );
}

function Summary({ status, busy, error, onEnable, onDisable }: { status: TwoFactorStatus; busy: boolean; error: string | null; onEnable: () => void; onDisable: () => void }) {
  return (
    <>
      {status.enabled && (
        <p>
          {pluralize(status.backupCodesLeft, 'code')} de secours {status.backupCodesLeft > 1 ? 'restants' : 'restant'}.
          {status.backupCodesLeft < 3 && ' Pour en obtenir de nouveaux, désactivez puis réactivez la double authentification.'}
        </p>
      )}
      {error && <Alert tone="error">{error}</Alert>}
      <div>
        {status.enabled ? (
          <Button variant="ghost" onClick={onDisable}>
            Désactiver
          </Button>
        ) : (
          <Button loading={busy} onClick={onEnable}>
            Activer la double authentification
          </Button>
        )}
      </div>
    </>
  );
}

function BackupCodes({ codes }: { codes: string[] }) {
  return (
    <Alert
      tone="warning"
      title="Vos codes de secours"
      action={
        <Button variant="ghost" onClick={() => downloadBlob('smartrecruit-codes-de-secours.txt', new Blob([codes.join('\n')], { type: 'text/plain' }))}>
          Télécharger
        </Button>
      }
    >
      Gardez-les en lieu sûr : chacun remplace une fois votre téléphone, et ils ne seront plus affichés.
      <ul>
        {codes.map((c) => (
          <li key={c}>
            <code>{c}</code>
          </li>
        ))}
      </ul>
    </Alert>
  );
}

function Sessions() {
  const { logout } = useAuth();
  const notify = useToast();
  const sessions = useAsync(() => authApi.sessions(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(key: string, action: () => Promise<void>, kept: (s: Session) => boolean, done: string) {
    setBusy(key);
    setError(null);
    try {
      await action();
      sessions.setData((list) => (list ?? []).filter(kept));
      notify(done);
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  function revoke(session: Session) {
    if (!window.confirm(`Déconnecter ${deviceName(session.userAgent)} ?`)) return;
    void run(session.id, () => authApi.revokeSession(session.id), (s) => s.id !== session.id, 'Appareil déconnecté.');
  }

  function revokeOthers() {
    if (!window.confirm('Déconnecter tous les autres appareils ?')) return;
    void run('all', () => authApi.revokeOtherSessions(), (s) => s.current, 'Autres appareils déconnectés.');
  }

  return (
    <section className="panel" aria-labelledby="sessions-title">
      <h2 className="panel__title" id="sessions-title">
        Appareils connectés
      </h2>
      <p className="panel__sub">Un appareil déconnecté perd l’accès en une heure au plus. Si vous n’en reconnaissez pas un, changez aussi votre mot de passe.</p>
      {sessions.error ? (
        <ErrorState error={sessions.error} onRetry={sessions.reload} />
      ) : !sessions.data ? (
        <SkeletonRows rows={2} />
      ) : (
        <div className="stack">
          <ul className="member-list">
            {sessions.data.map((s) => (
              <li key={s.id} className="member">
                <span className="member__who">
                  <span className="cell-strong">
                    {deviceName(s.userAgent)} {s.current && <Tag tone="green">Cet appareil</Tag>}
                  </span>
                  <span className="muted">
                    {[s.ip, `connecté le ${formatDateTime(s.startedAt)}`, `actif le ${formatDateTime(s.lastSeenAt)}`].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {s.current ? (
                  <Button variant="quiet" disabled={busy !== null} onClick={() => void logout()}>
                    Se déconnecter
                  </Button>
                ) : (
                  <Button variant="quiet" loading={busy === s.id} disabled={busy !== null} onClick={() => revoke(s)} aria-label={`Déconnecter ${deviceName(s.userAgent)}`}>
                    Déconnecter
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {error && <Alert tone="error">{error}</Alert>}
          {sessions.data.some((s) => !s.current) && (
            <div>
              <Button variant="ghost" loading={busy === 'all'} disabled={busy !== null} onClick={revokeOthers}>
                Déconnecter les autres appareils
              </Button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
