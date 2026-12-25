import { Link } from 'react-router-dom';
import { candidatesApi, fullName } from '../../api/candidates';
import { isOwner } from '../../api/companies';
import { offersApi } from '../../api/offers';
import { useAuth } from '../../auth/context';
import { NoCompany } from '../../components/domain/NoCompany';
import { ButtonLink } from '../../components/ui/Button';
import { EmptyState, ErrorState, PageSkeleton } from '../../components/ui/States';
import { Tag } from '../../components/ui/Tag';
import { formatDay } from '../../lib/format';
import { grossSalary, isOver, ITEM_STATUS, OFFER_STATUS } from '../../lib/offers';
import { useAsync, useDocumentTitle } from '../../lib/useAsync';
import { useMyCompany } from '../../lib/useCompany';
import type { TeamOfferLetter } from '../../types';

interface Row {
  letter: TeamOfferLetter;
  candidate: string;
}

/** FE-OFFER-01 — propositions de l'entreprise et tâches d'accueil du recruteur. */
export function OffersPage() {
  useDocumentTitle('Propositions d’embauche');
  const { account } = useAuth();
  const company = useMyCompany();
  const page = useAsync(async () => {
    const [letters, onboardings] = await Promise.all([offersApi.letters(), offersApi.onboardings()]);
    const names = new Map(
      await Promise.all(
        [...new Set([...letters, ...onboardings].map((x) => x.candidateId))].map(
          async (id) => [id, await candidatesApi.getCandidate(id).then(fullName, () => 'Profil indisponible')] as const,
        ),
      ),
    );
    const rows: Row[] = letters.map((letter) => ({ letter, candidate: names.get(letter.candidateId)! }));
    const tasks = onboardings.flatMap((o) =>
      o.items
        .filter((i) => (i.status === 'TODO' && i.assigneeId === account?.id) || (i.status === 'SUBMITTED' && o.canReadDocuments))
        .map((item) => ({ item, applicationId: o.applicationId, candidate: names.get(o.candidateId)! })),
    );
    return { rows, tasks: tasks.sort((a, b) => a.item.dueOn.localeCompare(b.item.dueOn)) };
  }, [account?.id]);

  const error = company.error ?? page.error;
  if (error) {
    return (
      <div className="page page--doc">
        <ErrorState error={error} onRetry={company.error ? company.reload : page.reload} />
      </div>
    );
  }
  if (!company.loading && !company.data) {
    return (
      <div className="page page--doc">
        <NoCompany />
      </div>
    );
  }
  if (!page.data || !company.data) return <PageSkeleton />;

  const { rows, tasks } = page.data;
  const owner = isOwner(company.data, account?.id);
  const toApprove = rows.filter(({ letter }) => letter.status === 'PENDING_APPROVAL');
  const ongoing = rows.filter(({ letter }) => !isOver(letter.status) && letter.status !== 'SIGNED' && letter.status !== 'PENDING_APPROVAL');
  const finished = rows.filter(({ letter }) => isOver(letter.status) || letter.status === 'SIGNED');

  return (
    <div className="page page--doc">
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Propositions d’embauche</h1>
          <p className="page-head__text">De la lettre au premier jour, pour les candidats que vous avez acceptés.</p>
        </div>
        <ButtonLink variant="ghost" to="/recruiter/offers/templates">
          Modèles et liste d’arrivée
        </ButtonLink>
      </header>
      {rows.length === 0 && (
        <EmptyState title="Aucune proposition pour l’instant" action={<ButtonLink to="/recruiter/jobs">Voir mes offres</ButtonLink>}>
          Acceptez un candidat, puis ouvrez la proposition d’embauche depuis son dossier.
        </EmptyState>
      )}
      <div className="stack stack--lg">
        {toApprove.length > 0 && <Letters title={owner ? 'À valider' : 'En attente de validation'} rows={toApprove} />}
        {tasks.length > 0 && (
          <section className="panel" aria-labelledby="tasks-title">
            <h2 className="panel__title" id="tasks-title">
              Mes tâches d’accueil
            </h2>
            <ul className="member-list">
              {tasks.map(({ item, applicationId, candidate }) => (
                <li key={item.id} className="member">
                  <span className="member__who">
                    <Link className="cell-strong text-link" to={`/recruiter/offers/${applicationId}`}>
                      {item.title}
                    </Link>
                    <span className="muted">
                      {candidate} · {`Pour le ${formatDay(item.dueOn)}`}
                    </span>
                  </span>
                  <Tag tone={ITEM_STATUS[item.status].tone}>{ITEM_STATUS[item.status].label}</Tag>
                </li>
              ))}
            </ul>
          </section>
        )}
        {ongoing.length > 0 && <Letters title="En cours" rows={ongoing} />}
        {finished.length > 0 && <Letters title="Terminées" rows={finished} />}
      </div>
    </div>
  );
}

function Letters({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <section className="panel" aria-label={title}>
      <h2 className="panel__title">{title}</h2>
      <ul className="member-list">
        {rows.map(({ letter, candidate }) => (
          <li key={letter.id} className="member">
            <span className="member__who">
              <Link className="cell-strong text-link" to={`/recruiter/offers/${letter.applicationId}`}>
                {candidate}
              </Link>
              <span className="muted">
                {letter.terms.jobTitle} · {grossSalary(letter.terms.salary)}
              </span>
            </span>
            <Tag tone={letter.expired ? 'red' : OFFER_STATUS[letter.status].tone}>{letter.expired ? 'Délai dépassé' : OFFER_STATUS[letter.status].label}</Tag>
          </li>
        ))}
      </ul>
    </section>
  );
}
