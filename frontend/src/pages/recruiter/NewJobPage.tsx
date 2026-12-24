import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { jobsApi } from '../../api/jobs';
import { templatesApi } from '../../api/jobExtras';
import { JobForm } from '../../components/domain/JobForm';
import { NoCompany } from '../../components/domain/NoCompany';
import { Button } from '../../components/ui/Button';
import { SelectField } from '../../components/ui/Field';
import { ErrorState, PageSkeleton } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { EMPTY_JOB, toDraft, type JobFormValues } from '../../lib/jobForm';
import { useMyCompany, useTeam } from '../../lib/useCompany';

export function NewJobPage() {
  useDocumentTitle('Publier une offre');
  const navigate = useNavigate();
  const notify = useToast();
  const company = useMyCompany();
  const team = useTeam(company.data?.members).data;
  // The templates are a shortcut: the form stays usable without them.
  const templates = useAsync(() => templatesApi.list().catch(() => []), []);
  const [template, setTemplate] = useState('');
  const chosen = templates.data?.find((t) => t.id === template);
  // A template is a snapshot: its dates are past, and its questions belong to the new offer.
  const initial: JobFormValues = chosen
    ? {
        ...toDraft(chosen.offer),
        applicationDeadline: null,
        startDate: null,
        publishAt: null,
        contactRecruiterId: null,
        screeningQuestions: (chosen.offer.screeningQuestions ?? []).map(({ id: _id, ...question }) => question),
      }
    : EMPTY_JOB;

  if (company.error) {
    return (
      <div className="page page--doc">
        <ErrorState error={company.error} onRetry={company.reload} />
      </div>
    );
  }
  if (company.loading) return <PageSkeleton />;
  if (!company.data) {
    return (
      <div className="page page--doc">
        <NoCompany />
      </div>
    );
  }

  return (
    <div className="page page--doc">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/recruiter/jobs">{company.data.name}</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Nouvelle offre</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Nouvelle offre</h1>
          <p className="page-head__text">
            Les compétences demandées servent à calculer le score de chaque candidat. Soyez précis : « PostgreSQL » plutôt
            que « bases de données ».
          </p>
        </div>
      </header>

      {Boolean(templates.data?.length) && (
        <div className="toolbar panel">
          <SelectField
            label="Partir d’un modèle"
            placeholder="Offre vierge"
            value={template}
            onChange={(e) => setTemplate(e.target.value)}
            options={templates.data!.map((t) => ({ value: t.id, label: t.name }))}
            hint="Choisir un modèle remplace ce qui est déjà saisi."
          />
          {chosen && (
            <Button
              variant="quiet"
              onClick={async () => {
                if (!window.confirm(`Supprimer le modèle « ${chosen.name} » pour toute l’entreprise ?`)) return;
                try {
                  await templatesApi.remove(chosen.id);
                  templates.setData((list) => (list ?? []).filter((t) => t.id !== chosen.id));
                  setTemplate('');
                } catch (err) {
                  notify(toUiError(err).message);
                }
              }}
            >
              Supprimer ce modèle
            </Button>
          )}
        </div>
      )}

      <JobForm
        key={template}
        initial={initial}
        team={team}
        sites={company.data.sites}
        submitLabel="Publier l’offre"
        cancelTo="/recruiter/jobs"
        onSubmit={async (values, cover) => {
          const job = await jobsApi.create(values);
          if (cover instanceof File) {
            // The offer exists from here on: a failed upload must not lead to publishing it twice.
            try {
              await jobsApi.uploadCover(job.id, cover);
            } catch (err) {
              const coverError = `L’offre est publiée, mais son image n’a pas été envoyée : ${toUiError(err).message} Choisissez-la à nouveau.`;
              notify('Offre publiée, sans son image de couverture.');
              navigate(`/recruiter/jobs/${job.id}/edit`, { replace: true, state: { coverError } });
              return;
            }
          }
          notify(
            job.pendingApproval
              ? 'Offre envoyée pour validation à un propriétaire.'
              : job.status === 'DRAFT'
                ? 'Publication programmée.'
                : 'Offre publiée.',
          );
          navigate('/recruiter/jobs');
        }}
      />
    </div>
  );
}
