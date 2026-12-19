import { useState } from 'react';
import { applicationsApi } from '../../api/applications';
import { toUiError } from '../../lib/errors';
import { pluralize } from '../../lib/format';
import { groupQuestions, questionsAsText } from '../../lib/interviewPrep';
import type { InterviewQuestionsResult } from '../../types';
import { Button } from '../ui/Button';
import { Alert, SkeletonRows } from '../ui/States';
import { Tag } from '../ui/Tag';
import { useToast } from '../ui/toast';

async function copy(text: string) {
  if (!navigator.clipboard) throw new Error('Copie indisponible');
  await navigator.clipboard.writeText(text);
}

/**
 * FE-INT-02 — « Préparer l'entretien » : 8 à 10 questions personnalisées (AI-INT-01) groupées par catégorie,
 * chacune copiable, plus « Tout copier ». Rien n'est généré tant que le recruteur ne le demande pas.
 */
export function InterviewPrepPanel({ candidateId, jobId, candidateName }: {
  candidateId: string;
  jobId: string;
  candidateName?: string;
}) {
  const notify = useToast();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<InterviewQuestionsResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setOpen(true);
    if (result) return;
    setLoading(true);
    setError(null);
    try {
      setResult(await applicationsApi.interviewQuestions(candidateId, jobId));
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setLoading(false);
    }
  }

  async function copyText(text: string, done: string) {
    try {
      await copy(text);
      notify(done);
    } catch {
      setError('Copie impossible dans ce navigateur : sélectionnez le texte à la main.');
    }
  }

  if (!open) {
    return (
      <Button variant="ghost" onClick={load}>
        Préparer l’entretien
      </Button>
    );
  }

  const title = candidateName ? `Questions d’entretien — ${candidateName}` : 'Questions d’entretien';
  // Numbering continues across categories, as in « Tout copier ».
  const groups = result ? groupQuestions(result.questions) : [];
  const starts = groups.map((_, i) => groups.slice(0, i).reduce((sum, g) => sum + g.questions.length, 1));
  return (
    <section className="prep" aria-labelledby={`prep-${candidateId}`}>
      <div className="prep__head">
        <h4 className="prep__title" id={`prep-${candidateId}`}>
          Questions d’entretien
          {result && <span className="muted"> · {pluralize(result.questions.length, 'question')}</span>}
        </h4>
        <span className="detail-actions">
          {result && (
            <Button variant="ghost" onClick={() => copyText(questionsAsText(result.questions, title), 'Questions copiées.')}>
              Tout copier
            </Button>
          )}
          <Button variant="quiet" onClick={() => setOpen(false)}>
            Masquer
          </Button>
        </span>
      </div>
      <p className="field__hint">
        Générées à partir de l’offre, du CV et des compétences manquantes : une base à adapter, jamais une décision.
      </p>
      {loading ? (
        <SkeletonRows rows={4} />
      ) : error && !result ? (
        <Alert tone="error" action={<Button variant="ghost" onClick={load}>Réessayer</Button>}>
          {error}
        </Alert>
      ) : (
        groups.map((group, g) => (
          <div key={group.id} className="prep__group">
            <h5 className="prep__category">
              {group.label} <span className="muted">· {group.questions.length}</span>
            </h5>
            <ol className="prep__list" start={starts[g]}>
              {group.questions.map((q, i) => {
                const index = starts[g] + i;
                return (
                  <li key={index} className="prep__item">
                    <div className="prep__row">
                      <div>
                        <p className="prep__question">{q.question}</p>
                        <p className="prep__purpose muted">
                          {q.purpose}
                          {q.category === 'COMPETENCES_MANQUANTES' &&
                            q.skills.map((s) => (
                              <span key={s}>
                                {' '}
                                <Tag tone="yellow">{s}</Tag>
                              </span>
                            ))}
                        </p>
                      </div>
                      <Button
                        variant="quiet"
                        aria-label={`Copier la question ${index}`}
                        onClick={() => copyText(q.question, `Question ${index} copiée.`)}
                      >
                        Copier
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        ))
      )}
      {error && result && <Alert tone="error">{error}</Alert>}
    </section>
  );
}
