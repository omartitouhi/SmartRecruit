import { useState, type FormEvent } from 'react';
import { careerApi, type CareerPath, type CareerSkill } from '../../api/career';
import { Gauge } from '../../components/charts/Gauge';
import { PRIORITY } from '../../components/domain/ProgressionPlan';
import { Button, ButtonLink } from '../../components/ui/Button';
import { TextField } from '../../components/ui/Field';
import { Alert, EmptyState, ErrorState, PageSkeleton, SkeletonRows } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { toUiError } from '../../lib/errors';
import { formatDate, pluralize } from '../../lib/format';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';

const acquired = (skill: CareerSkill) => skill.inCv || skill.done.every(Boolean);

/** FE-CAREER-01 : un métier visé, ce que ses offres demandent et ce qu'il reste à apprendre. */
export function CareerPathPage() {
  useDocumentTitle('Parcours de carrière');
  const path = useAsync(() => careerApi.mine(), []);
  const [changing, setChanging] = useState(false);

  return (
    <div className="page page--doc">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Parcours de carrière</h1>
          <p className="page-head__text">Choisissez un métier et avancez vers ce que ses offres demandent. Vous seul pouvez voir ce parcours.</p>
        </div>
      </header>
      {path.error ? (
        <ErrorState error={path.error} onRetry={path.reload} />
      ) : path.data === undefined ? (
        <PageSkeleton />
      ) : path.data && !changing ? (
        <PathView path={path.data} onChange={path.setData} onChangeTarget={() => setChanging(true)} />
      ) : (
        <TargetForm
          onChosen={(chosen) => {
            path.setData(chosen);
            setChanging(false);
          }}
          onCancel={path.data ? () => setChanging(false) : undefined}
        />
      )}
    </div>
  );
}

function TargetForm({ onChosen, onCancel }: { onChosen: (path: CareerPath) => void; onCancel?: () => void }) {
  const targets = useAsync(() => careerApi.targets(), []);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(target: string) {
    setBusy(target);
    setError(null);
    try {
      onChosen(await careerApi.choose(target));
    } catch (err) {
      setError(toUiError(err).message);
      setBusy(null);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (title.trim().length < 2) setError('Saisissez le métier que vous visez.');
    else void choose(title.trim());
  }

  return (
    <div className="stack">
      <form className="panel form" onSubmit={onSubmit} noValidate>
        <TextField label="Métier visé" maxLength={120} hint="Par exemple « Data engineer » ou « Chef de projet »." value={title} onChange={(e) => setTitle(e.target.value)} />
        {error && <Alert tone="error">{error}</Alert>}
        <div className="detail-actions">
          <Button type="submit" loading={busy === title.trim() && busy !== ''} disabled={busy !== null}>
            Voir mon parcours
          </Button>
          {onCancel && (
            <Button variant="ghost" onClick={onCancel}>
              Garder mon métier actuel
            </Button>
          )}
        </div>
      </form>
      <section className="panel" aria-labelledby="targets-title">
        <h2 className="panel__title" id="targets-title">
          Métiers proches de votre CV
        </h2>
        {targets.error ? (
          <ErrorState error={targets.error} onRetry={targets.reload} />
        ) : !targets.data ? (
          <SkeletonRows rows={3} />
        ) : targets.data.length ? (
          <ul className="career-targets">
            {targets.data.map((t) => (
              <li key={t.title}>
                <span>
                  <span className="cell-strong">{t.title}</span>
                  <span className="muted">{`${t.match} % des compétences · ${pluralize(t.offers, 'offre')}`}</span>
                </span>
                <Button variant="ghost" loading={busy === t.title} disabled={busy !== null} onClick={() => choose(t.title)} aria-label={`Viser ce métier : ${t.title}`}>
                  Viser ce métier
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState title="Pas encore de suggestion" action={<ButtonLink to="/candidate/profile">Déposer mon CV</ButtonLink>}>
            Déposez votre CV pour voir les métiers proches de vos compétences.
          </EmptyState>
        )}
      </section>
    </div>
  );
}

function PathView({ path, onChange, onChangeTarget }: { path: CareerPath; onChange: (path: CareerPath | null) => void; onChangeTarget: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const missing = path.skills.filter((s) => !acquired(s));
  const learned = path.skills.filter(acquired);

  async function run(key: string, action: () => Promise<CareerPath | null>) {
    setBusy(key);
    setError(null);
    try {
      onChange(await action());
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setBusy(null);
    }
  }

  const list = (skills: CareerSkill[]) => (
    <ul className="career-skills">
      {skills.map((skill) => (
        <li key={skill.name} className="panel">
          <div className="career-skills__head">
            <h3 className="cell-strong">{skill.name}</h3>
            {skill.inCv ? <Tag tone="green">Dans votre CV</Tag> : acquired(skill) ? <Tag tone="green">Étapes terminées</Tag> : <Tag tone={PRIORITY[skill.priority].tone}>{PRIORITY[skill.priority].label}</Tag>}
          </div>
          <p className="muted">{`Demandée par ${pluralize(skill.offers, 'offre')} sur ${path.offers}`}</p>
          {!skill.inCv && (
            <ul className="career-skills__steps">
              {skill.steps.map((step, i) => (
                <li key={step}>
                  <label>
                    <input
                      type="checkbox"
                      checked={skill.done[i]}
                      disabled={busy !== null}
                      onChange={(e) => {
                        const { checked } = e.target;
                        void run(skill.name, () => careerApi.markStep(skill.name, i, checked));
                      }}
                    />
                    <span>{step}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="stack">
      <section className="panel" aria-labelledby="path-title">
        <h2 className="panel__title" id="path-title">
          {path.title}
        </h2>
        <p className="panel__sub">{`D’après ${pluralize(path.offers, 'offre')}, le ${formatDate(path.updatedAt)}`}</p>
        <div className="career-summary">
          <Gauge percent={path.readiness} labelledBy="readiness-title" />
          <div>
            <h3 className="cell-strong" id="readiness-title">
              Préparation au métier
            </h3>
            <p>{`${learned.length} compétences acquises sur ${path.skills.length}.`}</p>
            <p className="muted">La jauge compte davantage les compétences que beaucoup d’offres demandent.</p>
            <div className="detail-actions">
              <ButtonLink to={`/candidate/jobs?keyword=${encodeURIComponent(path.title)}`}>Voir les offres</ButtonLink>
              <Button variant="ghost" loading={busy === 'refresh'} disabled={busy !== null} onClick={() => run('refresh', () => careerApi.choose(path.title))}>
                Actualiser
              </Button>
              <Button variant="ghost" disabled={busy !== null} onClick={onChangeTarget}>
                Changer de métier
              </Button>
              <Button
                variant="quiet"
                loading={busy === 'remove'}
                disabled={busy !== null}
                onClick={() => {
                  if (window.confirm('Supprimer ce parcours et les étapes cochées ?')) void run('remove', () => careerApi.remove().then(() => null));
                }}
              >
                Supprimer
              </Button>
            </div>
          </div>
        </div>
        {error && <Alert tone="error">{error}</Alert>}
      </section>
      {missing.length > 0 && (
        <section className="stack" aria-labelledby="missing-title">
          <h2 className="section-title" id="missing-title">
            À apprendre
          </h2>
          {list(missing)}
        </section>
      )}
      {learned.length > 0 && (
        <section className="stack" aria-labelledby="learned-title">
          <h2 className="section-title" id="learned-title">
            Compétences acquises
          </h2>
          {list(learned)}
        </section>
      )}
    </div>
  );
}
