import { useState, type FormEvent } from 'react';
import { controlApi, type AiFeature, type AiUsage, type Announcement, type AnnouncementAudience, type AnnouncementTone, type FeatureKey, type FeatureState } from '../../api/control';
import { BarList } from '../../components/charts/BarList';
import { ColumnChart } from '../../components/charts/ColumnChart';
import { StatTile } from '../../components/charts/StatTile';
import { Button } from '../../components/ui/Button';
import { SelectField, TextAreaField, TextField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { useToast } from '../../components/ui/toast';
import { forgetFeatureFlags, isEnabled, loadFeatureFlags } from '../../lib/featureFlags';
import { formatDateTime, formatDayShort, formatDollars, formatInt, pluralize } from '../../lib/format';
import { localInputToIso } from '../../lib/interview';
import { useAction } from '../../lib/useAction';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

const FEATURES: { title: string; items: { key: FeatureKey; label: string; hint: string }[] }[] = [
  {
    title: 'Candidats',
    items: [
      { key: 'ai-recommendation', label: 'Offres recommandées', hint: 'La page des offres proches du profil.' },
      { key: 'ai-skill-gap', label: 'Compétences manquantes', hint: 'Ce qui manque au candidat pour une offre, et comment progresser.' },
      { key: 'ai-career-path', label: 'Parcours de carrière', hint: 'Le métier visé et les étapes pour y arriver.' },
      { key: 'ai-practice', label: 'Entraînement à l’entretien', hint: 'La simulation écrite ou en vidéo, et ses bilans.' },
      { key: 'ai-assistant', label: 'Assistant du candidat', hint: 'La fenêtre de discussion en bas de l’écran.' },
      { key: 'ai-tracker', label: 'Aide de l’IA au suivi externe', hint: 'Lecture d’une offre, lettre, CV adapté. Le suivi lui-même reste ouvert.' },
    ],
  },
  {
    title: 'Recruteurs',
    items: [
      { key: 'ai-copilot', label: 'Copilote', hint: 'La fenêtre de discussion des recruteurs.' },
      { key: 'ai-offer-writing', label: 'Aide à la rédaction des offres', hint: 'Brouillon, vérification et attractivité d’une offre.' },
      { key: 'cv-import', label: 'Import de CV', hint: 'Les profils déjà importés sont gardés, mais ne se voient plus.' },
    ],
  },
  {
    title: 'Candidats et recruteurs',
    items: [
      { key: 'campaigns', label: 'Messages au vivier', hint: 'L’envoi par les entreprises et la lecture par les candidats.' },
      { key: 'mentoring', label: 'Mentorat', hint: 'Les séances déjà réservées ne pourront plus s’ouvrir.' },
      { key: 'events', label: 'Événements', hint: 'Les événements des entreprises et les inscriptions.' },
    ],
  },
];

const AI_FEATURE: Record<AiFeature, string> = {
  CV: 'Lecture des CV',
  OFFER_WRITING: 'Rédaction des offres',
  MATCHING: 'Scores et recommandations',
  PRACTICE: 'Entraînement à l’entretien',
  INTERVIEW: 'Entretiens des entreprises',
  TRACKER: 'Suivi externe',
  ASSISTANT: 'Assistant du candidat',
  COPILOT: 'Copilote',
  SEARCH: 'Recherche dans les CV',
  APPLICATION: 'Candidatures et lettres',
  OTHER: 'Autres',
};

const AUDIENCE: Record<AnnouncementAudience, string> = { ALL: 'Tout le monde', CANDIDATE: 'Candidats', RECRUITER: 'Recruteurs' };
const TONE: Record<AnnouncementTone, string> = { INFO: 'Information', WARNING: 'Avertissement' };
const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));

/** FE-CTRL-01 à 03 : fonctionnalités, annonces et consommation de l'IA, sans toucher au serveur. */
export function AdminControlPage() {
  useDocumentTitle('Centre de contrôle');
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Centre de contrôle</h1>
          <p className="page-head__text">Coupez ou rouvrez une fonctionnalité, prévenez les utilisateurs et suivez le coût de l’IA.</p>
        </div>
      </header>
      <div className="control">
        <Features />
        <Announcements />
        <AiUsagePanel />
      </div>
    </div>
  );
}

function Features() {
  const notify = useToast();
  const { busy, error, run } = useAction();
  const features = useAsync(async () => {
    const [states, flags] = await Promise.all([controlApi.features(), loadFeatureFlags()]);
    // Jamais changée à l'écran : la configuration du serveur, telle que la gateway l'applique.
    return states.map((s) => ({ ...s, enabled: s.enabled ?? isEnabled(flags, s.key) }));
  }, []);

  const change = (feature: { key: FeatureKey; label: string }, enabled: boolean) => {
    if (!enabled && !window.confirm(`Désactiver « ${feature.label} » pour tout le monde ?`)) return;
    void run(feature.key, async () => {
      const saved = await controlApi.switchFeature(feature.key, enabled);
      forgetFeatureFlags();
      features.setData((features.data ?? []).map((s) => (s.key === saved.key ? { ...saved, enabled } : s)));
      notify(enabled ? 'Fonctionnalité activée.' : 'Fonctionnalité désactivée.');
    });
  };

  return (
    <section className="panel" aria-labelledby="features-title">
      <h2 className="panel__title" id="features-title">
        Fonctionnalités
      </h2>
      <p className="panel__sub">Un changement s’applique en une dizaine de secondes. Les pages déjà ouvertes suivent au prochain chargement.</p>
      {error && <Alert tone="error">{error}</Alert>}
      {features.error ? (
        <ErrorState error={features.error} onRetry={features.reload} />
      ) : !features.data ? (
        <SkeletonRows rows={6} />
      ) : (
        <div className="control__groups">
          {FEATURES.map((group) => (
            <div key={group.title} role="group" aria-label={group.title}>
              <h3 className="section-title">{group.title}</h3>
              <ul className="control__list">
                {group.items.map((item) => (
                  <FeatureRow key={item.key} item={item} state={features.data!.find((s) => s.key === item.key)} busy={busy !== null} onChange={(enabled) => change(item, enabled)} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function FeatureRow({ item, state, busy, onChange }: {
  item: { key: FeatureKey; label: string; hint: string };
  state: FeatureState | undefined;
  busy: boolean;
  onChange: (enabled: boolean) => void;
}) {
  if (!state) return null;
  return (
    <li className="control__row">
      <label className="switch">
        <input type="checkbox" role="switch" checked={state.enabled ?? true} disabled={busy} onChange={(e) => onChange(e.target.checked)} aria-describedby={`${item.key}-hint`} />
        <span>{item.label}</span>
      </label>
      <p className="muted" id={`${item.key}-hint`}>
        {item.hint}
        {state.updatedAt && ` Modifié le ${formatDateTime(state.updatedAt)}.`}
      </p>
    </li>
  );
}

const EMPTY = { message: '', tone: 'INFO' as AnnouncementTone, audience: 'ALL' as AnnouncementAudience, startsAt: '', endsAt: '' };

function phaseOf(a: Announcement) {
  const now = new Date().toISOString();
  if (a.startsAt > now) return { label: 'À venir', tone: 'blue' as const };
  if (a.endsAt && a.endsAt <= now) return { label: 'Terminée', tone: 'grey' as const };
  return { label: 'En ligne', tone: 'green' as const };
}

function Announcements() {
  const notify = useToast();
  const { busy, error, setError, run } = useAction();
  const announcements = useAsync(() => controlApi.announcements(), []);
  const [form, setForm] = useState(EMPTY);
  const set = (change: Partial<typeof EMPTY>) => setForm((f) => ({ ...f, ...change }));

  function publish(e: FormEvent) {
    e.preventDefault();
    const { message, tone, audience } = form;
    const startsAt = localInputToIso(form.startsAt) || null;
    const endsAt = localInputToIso(form.endsAt) || null;
    if (!message.trim()) return setError('Écrivez le message.');
    if (endsAt && endsAt <= (startsAt ?? new Date().toISOString())) return setError('La fin doit venir après le début.');
    void run('publish', async () => {
      await controlApi.announce({ message: message.trim(), tone, audience, startsAt, endsAt });
      setForm(EMPTY);
      announcements.reload();
      notify('Annonce enregistrée.');
    });
  }

  function remove(a: Announcement) {
    if (!window.confirm('Supprimer cette annonce ?')) return;
    void run(a.id, async () => {
      await controlApi.removeAnnouncement(a.id);
      announcements.reload();
      notify('Annonce supprimée.');
    });
  }

  return (
    <section className="panel" aria-labelledby="announcements-title">
      <h2 className="panel__title" id="announcements-title">
        Annonces
      </h2>
      <p className="panel__sub">Affichées en haut de chaque page, telles que vous les écrivez. Chacun peut les fermer.</p>
      <form className="form" onSubmit={publish} noValidate>
        <TextAreaField label="Message" rows={2} maxLength={300} value={form.message} onChange={(e) => set({ message: e.target.value })} hint="300 caractères au plus. Par exemple : « Maintenance dimanche de 22 h à minuit. »" />
        <div className="control__fields">
          <SelectField label="Public" value={form.audience} onChange={(e) => set({ audience: e.target.value as AnnouncementAudience })} options={options(AUDIENCE)} />
          <SelectField label="Ton" value={form.tone} onChange={(e) => set({ tone: e.target.value as AnnouncementTone })} options={options(TONE)} />
          <TextField label="Début" type="datetime-local" value={form.startsAt} onChange={(e) => set({ startsAt: e.target.value })} hint="Vide : tout de suite." />
          <TextField label="Fin" type="datetime-local" value={form.endsAt} onChange={(e) => set({ endsAt: e.target.value })} hint="Vide : jusqu’à sa suppression." />
        </div>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="detail-actions">
          <Button type="submit" loading={busy === 'publish'} disabled={busy !== null}>
            Publier l’annonce
          </Button>
        </div>
      </form>
      {announcements.error ? (
        <ErrorState error={announcements.error} onRetry={announcements.reload} />
      ) : announcements.data?.length === 0 ? (
        <p className="muted">Aucune annonce pour le moment.</p>
      ) : (
        <ul className="control__list">
          {(announcements.data ?? []).map((a) => {
            const phase = phaseOf(a);
            return (
              <li key={a.id} className="control__row control__row--announcement">
                <div>
                  <p>
                    <span translate="no">{a.message}</span> <Tag tone={phase.tone}>{phase.label}</Tag>
                  </p>
                  <p className="muted">
                    {[AUDIENCE[a.audience], TONE[a.tone], a.endsAt ? `Du ${formatDateTime(a.startsAt)} au ${formatDateTime(a.endsAt)}` : `À partir du ${formatDateTime(a.startsAt)}`].join(' · ')}
                  </p>
                </div>
                <Button variant="quiet" disabled={busy !== null} loading={busy === a.id} onClick={() => remove(a)} aria-label={`Supprimer l’annonce « ${a.message} »`}>
                  Supprimer
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const PERIODS = [
  { value: '7', label: '7 derniers jours' },
  { value: '30', label: '30 derniers jours' },
];
const DAY = 86_400_000;
const isoDayAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);

/** Une colonne par jour de la période, y compris les jours sans appel ; une date sur cinq quand elles sont nombreuses. */
function columnsOf(usage: AiUsage, days: number) {
  const calls = new Map(usage.days.map((d) => [d.day, d.calls]));
  return Array.from({ length: days }, (_, i) => isoDayAgo(days - 1 - i)).map((day, i) => ({ key: day, label: days > 7 && (days - 1 - i) % 5 ? '' : formatDayShort(day), name: formatDayShort(day), value: calls.get(day) ?? 0 }));
}

function AiUsagePanel() {
  const [days, setDays] = useState('30');
  const usage = useAsync(() => controlApi.aiUsage(isoDayAgo(Number(days) - 1), isoDayAgo(0)), [days]);
  const data = usage.data;
  return (
    <section className="panel chart" aria-labelledby="usage-title" aria-busy={usage.loading}>
      <h2 className="panel__title" id="usage-title">
        Consommation de l’IA
      </h2>
      <p className="panel__sub">Appels payants à OpenRouter. Le coût est celui qu’OpenRouter annonce, en dollars ; aucun nom ni texte n’est gardé.</p>
      {usage.error ? (
        <ErrorState error={usage.error} onRetry={usage.reload} />
      ) : !data ? (
        <SkeletonRows rows={4} />
      ) : (
        <div className="control__usage">
          {!data.llm && <Alert tone="info">L’IA payante est éteinte : la plateforme suit ses propres règles, sans frais.</Alert>}
          <SelectField label="Période" value={days} onChange={(e) => setDays(e.target.value)} options={PERIODS} />
          {data.total.calls === 0 ? (
            <EmptyState title="Aucun appel">Rien n’a été consommé sur cette période.</EmptyState>
          ) : (
            <>
              <div className="control__tiles">
                <StatTile compact icon="gift" label="Coût" value={formatDollars(data.total.cost)} />
                <StatTile compact icon="send" label="Appels" value={formatInt(data.total.calls)} />
                <StatTile compact icon="gauge" label="Jetons" value={formatInt(data.total.prompt_tokens + data.total.completion_tokens)} />
                <StatTile compact icon="alert" label="Échecs" value={formatInt(data.total.failures)} attention={data.total.failures > 0} />
              </div>
              <h3 className="section-title">Appels par jour</h3>
              <ColumnChart columns={columnsOf(data, Number(days))} />
              <h3 className="section-title">Appels par fonctionnalité</h3>
              <BarList items={data.features.map((f) => ({ key: f.feature, label: AI_FEATURE[f.feature] ?? f.feature, value: f.calls, display: `${pluralize(f.calls, 'appel')} · ${formatDollars(f.cost)}` }))} />
            </>
          )}
          <p className="muted">
            Modèle : <span translate="no">{data.model}</span>
          </p>
        </div>
      )}
    </section>
  );
}
