import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { applicationsApi } from '../../api/applications';
import { useAuth } from '../../auth/context';
import { toUiError } from '../../lib/errors';
import { formatInt } from '../../lib/format';
import { useAsync } from '../../lib/useAsync';
import type { ApplicationStatus, ScreeningQuestion } from '../../types';
import { Button } from '../ui/Button';
import { SelectField, TextAreaField } from '../ui/Field';
import { ApplicationStatusTag } from '../ui/Tag';
import { useToast } from '../ui/toast';

export const COVER_LETTER_MAX = 5000;

/**
 * « Postuler » : envoie la candidature en un clic, avec une lettre de motivation facultative (EXT-APP-01),
 * puis devient « Candidature envoyée » avec un lien de suivi.
 */
export function ApplyButton({ jobId, questions = [], onStatus }: {
  jobId: string;
  /** Questions de présélection de l'offre (FE-JOB-14). */
  questions?: ScreeningQuestion[];
  /** Statut de la candidature déjà envoyée à cette offre, dès qu'il est connu. */
  onStatus?: (status: ApplicationStatus) => void;
}) {
  const notify = useToast();
  const navigate = useNavigate();
  const mine = useAsync(() => applicationsApi.mine(), [jobId]);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [letter, setLetter] = useState('');
  const [answering, setAnswering] = useState(false);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [generating, setGenerating] = useState(false);
  const { account } = useAuth();
  const existing = mine.data?.find((a) => a.jobId === jobId && a.status !== 'WITHDRAWN');
  const status = existing?.status;

  useEffect(() => {
    if (status) onStatus?.(status);
  }, [status, onStatus]);

  /** FE-APP-06 : un brouillon à relire ; il ne remplace jamais un texte sans demander. */
  async function generate() {
    if (!account || (letter.trim() && !window.confirm('Remplacer votre lettre par un brouillon ?'))) return;
    setGenerating(true);
    setError(null);
    try {
      setLetter((await applicationsApi.coverLetter(account.id, jobId)).letter.slice(0, COVER_LETTER_MAX));
    } catch (err) {
      setError(toUiError(err).message);
    } finally {
      setGenerating(false);
    }
  }

  async function apply() {
    if (questions.length && !answering) {
      setAnswering(true);
      return;
    }
    const unanswered = questions.find((q) => q.required && !answers[q.id]?.trim());
    if (unanswered) {
      setError(`Répondez à la question : ${unanswered.text}`);
      return;
    }
    setApplying(true);
    setError(null);
    try {
      const text = letter.trim();
      const replies = questions.flatMap((q) => (answers[q.id]?.trim() ? [{ questionId: q.id, answer: answers[q.id].trim() }] : []));
      const created = replies.length
        ? await applicationsApi.apply(jobId, text || undefined, replies)
        : text
          ? await applicationsApi.apply(jobId, text)
          : await applicationsApi.apply(jobId);
      mine.setData((list) => [created, ...(list ?? [])]);
      setWriting(false);
      setLetter('');
      notify('Candidature envoyée.');
    } catch (err) {
      const ui = toUiError(err);
      if (ui.status === 422) {
        // Profile incomplete or no CV: send the candidate where it can be fixed, with the reason.
        navigate('/candidate/profile', {
          state: { notice: 'Complétez votre profil et déposez votre CV pour pouvoir postuler.' },
        });
        return;
      }
      setError(ui.fieldErrors.coverLetter ?? ui.message);
      if (ui.status === 409) mine.reload();
    } finally {
      setApplying(false);
    }
  }

  if (existing) {
    return (
      <span className="applied">
        <Button disabled>Candidature envoyée</Button>
        <ApplicationStatusTag status={existing.status} />
        <Link className="text-link" to={`/candidate/applications?id=${existing.id}`}>
          Suivre ma candidature
        </Link>
      </span>
    );
  }

  return (
    <span className="applied apply-box">
      {answering && (
        <span className="apply-box__letter form">
          {questions.map((q) => {
            const label = q.required ? q.text : `${q.text} (facultatif)`;
            const common = { value: answers[q.id] ?? '', required: q.required };
            const set = (answer: string) => setAnswers((a) => ({ ...a, [q.id]: answer }));
            return q.type === 'TEXT' ? (
              <TextAreaField key={q.id} label={label} rows={2} maxLength={1000} {...common} onChange={(e) => set(e.target.value)} />
            ) : (
              <SelectField
                key={q.id}
                label={label}
                placeholder="Choisir"
                {...common}
                onChange={(e) => set(e.target.value)}
                options={q.type === 'YES_NO' ? [{ value: 'YES', label: 'Oui' }, { value: 'NO', label: 'Non' }] : q.options.map((o) => ({ value: o, label: o }))}
              />
            );
          })}
        </span>
      )}
      {writing && (
        <span className="apply-box__letter">
          <TextAreaField
            label="Lettre de motivation (facultative)"
            rows={6}
            maxLength={COVER_LETTER_MAX}
            value={letter}
            onChange={(e) => setLetter(e.target.value)}
            hint={`Quelques lignes sur ce qui vous attire dans le poste. ${formatInt(letter.length)} / ${formatInt(COVER_LETTER_MAX)} caractères.`}
            autoFocus
          />
          <Button variant="ghost" loading={generating} disabled={applying} onClick={generate}>
            Générer avec l’IA
          </Button>
        </span>
      )}
      <span className="apply-box__actions">
        <Button onClick={apply} loading={applying} disabled={mine.loading}>
          {answering ? 'Envoyer ma candidature' : writing && letter.trim() ? 'Postuler avec ma lettre' : 'Postuler'}
        </Button>
        {writing ? (
          <Button
            variant="quiet"
            disabled={applying}
            onClick={() => {
              setWriting(false);
              setLetter('');
            }}
          >
            Retirer la lettre
          </Button>
        ) : (
          <Button variant="quiet" disabled={mine.loading} onClick={() => setWriting(true)}>
            Joindre une lettre de motivation
          </Button>
        )}
      </span>
      {error && (
        <span className="field__error" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}
