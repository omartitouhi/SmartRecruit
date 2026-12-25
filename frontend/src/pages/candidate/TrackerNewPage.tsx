import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { trackerApi, type TrackedInput, type OfferWarning, type TrackedOffer } from '../../api/tracker';
import { OfferWarnings } from '../../components/domain/OfferWarnings';
import { TrackedOfferForm } from '../../components/domain/TrackedOfferForm';
import { Button } from '../../components/ui/Button';
import { TextAreaField, TextField } from '../../components/ui/Field';
import { Alert } from '../../components/ui/States';
import { useToast } from '../../components/ui/toast';
import { toUiError } from '../../lib/errors';
import { forgetSharedOffer, sharedOffer } from '../../lib/sharedOffer';
import { EMPTY_OFFER, isWebAddress } from '../../lib/tracker';
import { useDocumentTitle } from '../../lib/useAsync';

const MIN_TEXT = 30;

/** FE-TRACK-01 : donner une offre à l'IA (lien ou texte), relire ce qu'elle a compris, puis enregistrer. */
export function TrackerNewPage() {
  useDocumentTitle('Ajouter une offre');
  const navigate = useNavigate();
  const notify = useToast();
  const [offer, setOffer] = useState<{ found: TrackedOffer; warnings?: OfferWarning[]; read: boolean } | null>(null);
  /** Offre envoyée par l'extension : lue sans autre clic. */
  const [shared] = useState(sharedOffer);
  const [url, setUrl] = useState(shared?.url ?? '');
  const [text, setText] = useState(shared?.text ?? '');
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const started = useRef(false);

  useEffect(() => {
    if (!shared || started.current) return;
    started.current = true;
    forgetSharedOffer();
    void read();
  });

  async function read() {
    const link = url.trim();
    const pasted = text.trim();
    if (link && !isWebAddress(link)) return setError('Le lien doit commencer par https:// ou http://.');
    if (!link && pasted.length < MIN_TEXT) return setError('Donnez le lien de l’offre, ou collez son texte.');
    setReading(true);
    setError(null);
    try {
      const found = await trackerApi.read({ url: link || undefined, text: pasted.length >= MIN_TEXT ? pasted : undefined });
      setOffer({ found: { ...EMPTY_OFFER, ...found }, warnings: found.warnings, read: true });
    } catch (err) {
      setError(toUiError(err).message);
      // Most job sites ask to sign in: the text is the way out.
      form.current?.querySelector('textarea')?.focus();
    } finally {
      setReading(false);
    }
  }

  async function save(input: TrackedInput) {
    const { id } = await trackerApi.create(input);
    notify('Offre ajoutée à votre suivi.');
    navigate(`/candidate/tracker/${id}`, { replace: true });
  }

  return (
    <div className="page page--doc">
      <nav className="crumbs" aria-label="Fil d’Ariane">
        <Link to="/candidate/tracker">Mon suivi</Link>
        <span aria-hidden="true">/</span>
        <span aria-current="page">Ajouter une offre</span>
      </nav>
      <header className="page-head">
        <div>
          <h1 className="page-head__title">Ajouter une offre</h1>
          <p className="page-head__text">
            {offer ? 'Relisez, complétez, puis enregistrez.' : 'Une offre trouvée ailleurs. Vous postulez sur le site d’origine, et vous suivez tout ici.'}
          </p>
        </div>
      </header>
      {offer ? (
        <div className="stack">
          {offer.read && <Alert tone="info">L’IA a rempli ce qu’elle a trouvé dans l’offre. Un champ vide n’y figure pas, ou n’a pas été reconnu.</Alert>}
          <OfferWarnings warnings={offer.warnings ?? []} />
          <TrackedOfferForm
            initial={{ ...offer.found, title: offer.found.title ?? '', appliedOn: null }}
            withStatus
            submitLabel="Enregistrer l’offre"
            onSubmit={save}
            onCancel={() => setOffer(null)}
          />
        </div>
      ) : (
        <form className="panel form" ref={form} onSubmit={(e: FormEvent) => {
            e.preventDefault();
            void read();
          }} noValidate>
          <TextField label="Lien de l’offre" type="url" inputMode="url" maxLength={2000} value={url} readOnly={reading} onChange={(e) => setUrl(e.target.value)} />
          <TextAreaField
            label="Texte de l’offre"
            rows={10}
            maxLength={20000}
            value={text}
            readOnly={reading}
            hint="À copier et coller si le site demande une connexion, comme LinkedIn."
            onChange={(e) => setText(e.target.value)}
          />
          {error && <Alert tone="error">{error}</Alert>}
          <div className="detail-actions">
            <Button type="submit" loading={reading}>
              Lire l’offre avec l’IA
            </Button>
            <Button variant="ghost" disabled={reading} onClick={() => setOffer({ found: { ...EMPTY_OFFER, url: url.trim() || null, description: text.trim() || null }, read: false })}>
              Remplir moi-même
            </Button>
          </div>
          <p className="muted">
            <Link to="/candidate/tracker/extension">Enregistrer une offre en un clic avec l’extension</Link>
          </p>
        </form>
      )}
    </div>
  );
}
