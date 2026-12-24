import { Link } from 'react-router-dom';
import { applicationsApi } from '../../api/applications';
import { formatDateTimeLong } from '../../lib/format';
import { INTERVIEW_MAX_SLOTS, isoToLocalInput, type InterviewDraft } from '../../lib/interview';
import { useAsync } from '../../lib/useAsync';

/** BE-INT-05 : créneaux libres d'après les disponibilités du recruteur ; un clic les ajoute à la proposition. */
export function SlotSuggestions({ applicationId, draft, onChange }: {
  applicationId: string;
  draft: InterviewDraft;
  onChange: (draft: InterviewDraft) => void;
}) {
  const minutes = Number(draft.duration);
  const duration = Number.isInteger(minutes) && minutes >= 15 && minutes <= 480 ? minutes : 60;
  const slots = useAsync(() => applicationsApi.suggestSlots(applicationId, duration).catch(() => null), [applicationId, duration]).data;
  if (!slots) return null;
  if (!slots.length) {
    return (
      <p className="field__hint">
        <Link className="text-link" to="/recruiter/profile">
          Indiquez vos disponibilités
        </Link>{' '}
        pour obtenir des créneaux suggérés.
      </p>
    );
  }
  const free = slots.filter((iso) => !draft.slots.includes(isoToLocalInput(iso)));
  if (!free.length || draft.slots.length >= INTERVIEW_MAX_SLOTS) return null;
  return (
    <div className="field" role="group" aria-label="Créneaux suggérés">
      <span className="field__label">Créneaux suggérés</span>
      <div className="tag-list">
        {free.map((iso) => (
          <button key={iso} type="button" className="chip chip--sm" onClick={() => onChange({ ...draft, slots: [...draft.slots, isoToLocalInput(iso)] })}>
            {formatDateTimeLong(iso)}
          </button>
        ))}
      </div>
    </div>
  );
}
