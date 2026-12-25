import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { trackerApi, type ReceivedOffer, type Tracked } from '../../api/tracker';
import { formatDay, formatInt, pluralize } from '../../lib/format';
import { useAction } from '../../lib/useAction';
import { Button } from '../ui/Button';
import { TextAreaField, TextField } from '../ui/Field';
import { Alert } from '../ui/States';

type NumberKey = 'monthlySalary' | 'yearlyBonus' | 'remoteDays' | 'commuteMinutes' | 'leaveDays';
const NUMBERS: { key: NumberKey; label: string; max: number }[] = [
  { key: 'monthlySalary', label: 'Salaire net par mois (DT)', max: 1_000_000 },
  { key: 'yearlyBonus', label: 'Primes nettes par an (DT)', max: 10_000_000 },
  { key: 'remoteDays', label: 'Jours de télétravail par semaine', max: 7 },
  { key: 'commuteMinutes', label: 'Trajet aller (minutes)', max: 600 },
  { key: 'leaveDays', label: 'Jours de congé par an', max: 365 },
];

/** FE-TRACK-13 : ce que l'employeur propose, et de quoi le négocier (AI-TRACK-08). */
export function TrackedReceivedOffer({ tracked, onChange }: { tracked: Tracked; onChange: (tracked: Tracked) => void }) {
  const { id, receivedOffer: offer } = tracked;
  const [editing, setEditing] = useState(false);
  const [args, setArgs] = useState<string[] | null>(null);
  const { busy, error, run } = useAction();

  const save = (next: ReceivedOffer) =>
    run('save', async () => {
      onChange(await trackerApi.saveOffer(id, next));
      setEditing(false);
      setArgs(null);
    });

  const facts: [string, string | null][] = offer
    ? [
        ['Salaire net par mois', offer.monthlySalary === null ? null : `${formatInt(offer.monthlySalary)} DT`],
        ['Primes nettes par an', offer.yearlyBonus === null ? null : `${formatInt(offer.yearlyBonus)} DT`],
        ['Télétravail', offer.remoteDays === null ? null : `${pluralize(offer.remoteDays, 'jour')} par semaine`],
        ['Trajet aller', offer.commuteMinutes === null ? null : `${offer.commuteMinutes} min`],
        ['Congés', offer.leaveDays === null ? null : `${pluralize(offer.leaveDays, 'jour')} par an`],
        ['Arrivée', offer.startOn && formatDay(offer.startOn)],
        ['Répondre avant le', offer.answerBy && formatDay(offer.answerBy)],
        ['Autres avantages', offer.benefits],
      ]
    : [];

  return (
    <section className="panel" aria-labelledby="tracked-received">
      <div className="panel__head">
        <h2 className="panel__title" id="tracked-received">
          L’offre reçue
        </h2>
        {!editing && (
          <Button variant="quiet" onClick={() => setEditing(true)} aria-label={offer ? 'Modifier l’offre reçue' : undefined}>
            {offer ? 'Modifier' : 'Noter l’offre reçue'}
          </Button>
        )}
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {editing ? (
        <ReceivedForm initial={offer} saving={busy === 'save'} onSubmit={(next) => void save(next)} onCancel={() => setEditing(false)} />
      ) : !offer ? (
        <p className="muted">Notez le salaire et les conditions proposés pour comparer vos offres et préparer la négociation.</p>
      ) : (
        <>
          <dl className="tracked-facts">
            {facts.filter(([, value]) => value).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {args && (args.length ? (
            <ul className="tracked-args" aria-label="Arguments pour négocier">
              {args.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          ) : (
            <p className="muted">Pas encore d’argument : complétez l’offre reçue, ou ajoutez votre CV à votre profil.</p>
          ))}
          <div className="detail-actions">
            <Button variant="ghost" loading={busy === 'args'} onClick={() => void run('args', async () => setArgs(await trackerApi.negotiation(id)))}>
              Préparer la négociation
            </Button>
            <Link to="/candidate/tracker/compare">Comparer mes offres</Link>
          </div>
        </>
      )}
    </section>
  );
}

function ReceivedForm({ initial, saving, onSubmit, onCancel }: {
  initial: ReceivedOffer | null;
  saving: boolean;
  onSubmit: (offer: ReceivedOffer) => void;
  onCancel: () => void;
}) {
  const [numbers, setNumbers] = useState(() => Object.fromEntries(NUMBERS.map(({ key }) => [key, String(initial?.[key] ?? '')])) as Record<NumberKey, string>);
  const [startOn, setStartOn] = useState(initial?.startOn ?? '');
  const [answerBy, setAnswerBy] = useState(initial?.answerBy ?? '');
  const [benefits, setBenefits] = useState(initial?.benefits ?? '');
  const [shown, setShown] = useState(false);
  const problem = (value: string, max: number) => (/^\d*$/.test(value.trim()) && Number(value) <= max ? undefined : `Un nombre entier, de 0 à ${formatInt(max)}.`);

  function submit(e: FormEvent) {
    e.preventDefault();
    setShown(true);
    if (NUMBERS.some(({ key, max }) => problem(numbers[key], max))) return;
    onSubmit({
      ...(Object.fromEntries(NUMBERS.map(({ key }) => [key, numbers[key].trim() ? Number(numbers[key]) : null])) as Record<NumberKey, number | null>),
      startOn: startOn || null, answerBy: answerBy || null, benefits: benefits.trim() || null,
    });
  }

  return (
    <form className="form" onSubmit={submit} noValidate>
      {NUMBERS.map(({ key, label, max }) => (
        <TextField key={key} label={label} inputMode="numeric" maxLength={9} value={numbers[key]} error={shown ? problem(numbers[key], max) : undefined}
          onChange={(e) => setNumbers({ ...numbers, [key]: e.target.value })} />
      ))}
      <TextField label="Date d’arrivée" type="date" value={startOn} onChange={(e) => setStartOn(e.target.value)} />
      <TextField label="Répondre avant le" type="date" value={answerBy} hint="Rappel la veille, tant que le statut est « Offre reçue »." onChange={(e) => setAnswerBy(e.target.value)} />
      <TextAreaField label="Autres avantages" rows={2} maxLength={1000} value={benefits} onChange={(e) => setBenefits(e.target.value)} />
      <div className="detail-actions">
        <Button type="submit" loading={saving}>
          Enregistrer l’offre reçue
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </form>
  );
}
