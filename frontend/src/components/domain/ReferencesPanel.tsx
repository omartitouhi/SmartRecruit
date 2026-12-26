import { useState } from 'react';
import { referencesApi, type ReferenceCriterion, type TeamReference } from '../../api/references';
import { formatDate, formatDateShort } from '../../lib/format';
import { CRITERION_LABEL, REFERENCE_STATUS, RELATION_LABEL, WORK_AGAIN_LABEL } from '../../lib/references';
import { useAction } from '../../lib/useAction';
import { useAsync } from '../../lib/useAsync';
import { Button } from '../ui/Button';
import { SelectField } from '../ui/Field';
import { Stars } from '../ui/Stars';
import { Alert, ErrorState, SkeletonRows } from '../ui/States';
import { Tag } from '../ui/Tag';
import { useToast } from '../ui/toast';

const CHOICES = [1, 2, 3];

/** FE-REF-01 — demander des références au candidat, puis lire les réponses. À partir de l'entretien. */
export function ReferencesPanel({ applicationId }: { applicationId: string }) {
  const notify = useToast();
  const data = useAsync(() => referencesApi.ofApplication(applicationId), [applicationId]);
  const [wanted, setWanted] = useState('2');
  const { busy, error, run } = useAction();

  return (
    <section className="stack" aria-labelledby="references-title">
      <h3 className="detail-sub" id="references-title">
        Références
      </h3>
      {data.error ? (
        <ErrorState error={data.error} onRetry={data.reload} />
      ) : !data.data ? (
        <SkeletonRows rows={2} />
      ) : data.data.wanted === null ? (
        <>
          <p className="muted">Demandez au candidat des personnes qui ont travaillé avec lui. Elles répondent à un court formulaire, sans compte.</p>
          <div className="reference-ask">
            <SelectField
              label="Nombre de références"
              value={wanted}
              onChange={(e) => setWanted(e.target.value)}
              options={CHOICES.map((n) => ({ value: String(n), label: String(n) }))}
            />
            <Button
              variant="ghost"
              loading={busy === 'ask'}
              onClick={() =>
                void run('ask', async () => {
                  const asked = await referencesApi.ask(applicationId, Number(wanted));
                  data.setData(() => asked);
                  notify('Demande envoyée au candidat.');
                })
              }
            >
              Demander des références
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">{`Demandées le ${formatDate(data.data.requestedAt)} · réponses reçues : ${data.data.references.filter((r) => r.answer).length} sur ${data.data.wanted}`}</p>
          {data.data.references.length === 0 && <p>Le candidat n’a encore cité personne.</p>}
          {data.data.references.map((r) => (
            <Reference key={r.id} reference={r} />
          ))}
        </>
      )}
      {error && <Alert tone="error">{error}</Alert>}
    </section>
  );
}

function Reference({ reference }: { reference: TeamReference }) {
  const { answer } = reference;
  const { label, tone } = REFERENCE_STATUS[reference.status];
  const who = (
    <>
      <span className="cell-strong" translate="no">
        {reference.name}
      </span>{' '}
      <Tag tone={tone}>{label}</Tag>
      <span className="reference__who muted">
        <span>{RELATION_LABEL[reference.relation]}</span> · <span translate="no">{`${reference.workedAt} · ${reference.email}`}</span>
      </span>
    </>
  );
  if (!answer) return <div className="reference">{who}</div>;
  return (
    <details className="reference">
      <summary>{who}</summary>
      <dl className="reference__ratings">
        {(Object.keys(CRITERION_LABEL) as ReferenceCriterion[]).map((key) => (
          <div key={key}>
            <dt>{CRITERION_LABEL[key]}</dt>
            <dd>{answer.ratings[key] ? <Stars value={answer.ratings[key]} /> : <span className="muted">Pas d’avis</span>}</dd>
          </div>
        ))}
        <div>
          <dt>Retravailler ensemble</dt>
          <dd>{WORK_AGAIN_LABEL[answer.workAgain]}</dd>
        </div>
      </dl>
      {answer.strengths && (
        <>
          <h4 className="field__label">Points forts</h4>
          <p className="prewrap" translate="no">
            {answer.strengths}
          </p>
        </>
      )}
      {answer.improvements && (
        <>
          <h4 className="field__label">À améliorer</h4>
          <p className="prewrap" translate="no">
            {answer.improvements}
          </p>
        </>
      )}
      <p className="muted">{`Réponse du ${formatDateShort(reference.answeredAt)}`}</p>
    </details>
  );
}
