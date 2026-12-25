import type { ContractType, Job, MyOfferLetter, OfferEventType, OfferLetterStatus, OfferTerms, OnboardingItem } from '../types';
import { formatInt, isoDay, type Tone } from './format';

/** Limites de l'API (BE-OFFER-01 à 04). */
export const LETTER_MAX = 20000;
export const OFFER_MESSAGE_MAX = 2000;
export const DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
export const DOCUMENT_TYPES = 'application/pdf,image/jpeg,image/png';

export const OFFER_STATUS: Record<OfferLetterStatus, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Brouillon', tone: 'grey' },
  PENDING_APPROVAL: { label: 'À valider', tone: 'yellow' },
  SENT: { label: 'Envoyée', tone: 'blue' },
  NEGOTIATING: { label: 'En négociation', tone: 'yellow' },
  ACCEPTED: { label: 'Acceptée, à signer', tone: 'blue' },
  SIGNED: { label: 'Signée', tone: 'green' },
  DECLINED: { label: 'Déclinée', tone: 'red' },
  WITHDRAWN: { label: 'Retirée', tone: 'grey' },
};

export const MY_OFFER_STATUS: Record<MyOfferLetter['status'], { label: string; tone: Tone }> = {
  SENT: { label: 'Réponse attendue', tone: 'blue' },
  NEGOTIATING: { label: 'Demande envoyée', tone: 'yellow' },
  REVISING: { label: 'Nouvelle version en préparation', tone: 'yellow' },
  ACCEPTED: { label: 'À signer', tone: 'blue' },
  SIGNED: { label: 'Signée', tone: 'green' },
  DECLINED: { label: 'Déclinée', tone: 'grey' },
  WITHDRAWN: { label: 'Retirée par l’entreprise', tone: 'red' },
};

export const EVENT_LABEL: Record<OfferEventType, string> = {
  SUBMITTED: 'Validation demandée',
  APPROVED: 'Validée',
  RETURNED: 'À corriger',
  SENT: 'Envoyée au candidat',
  NEGOTIATED: 'Demande du candidat',
  MAINTAINED: 'Conditions maintenues',
  ACCEPTED: 'Acceptée par le candidat',
  DECLINED: 'Déclinée par le candidat',
  SIGNED: 'Signée par le candidat',
  WITHDRAWN: 'Retirée par l’entreprise',
};

export const isOver = (status: OfferLetterStatus) => status === 'DECLINED' || status === 'WITHDRAWN';

export const ITEM_STATUS: Record<OnboardingItem['status'], { label: string; tone: Tone }> = {
  TODO: { label: 'À faire', tone: 'grey' },
  SUBMITTED: { label: 'À vérifier', tone: 'yellow' },
  DONE: { label: 'Terminé', tone: 'green' },
};

/** Même texte que la lettre signée (OfferTerms.Contract). */
const CONTRACT_TEXT: Record<ContractType, string> = {
  CDI: 'contrat à durée indéterminée (CDI)',
  CDD: 'contrat à durée déterminée (CDD)',
  STAGE: 'convention de stage',
  ALTERNANCE: 'contrat en alternance',
  FREELANCE: 'contrat de prestation (freelance)',
};

export const FIELDS_HINT =
  'Remplacés automatiquement : {candidat}, {entreprise}, {poste}, {contrat}, {salaire}, {debut}, {fin}, {essai}, {lieu}, {avantages}, {reponse}.';

/** La lettre reste en français, quelle que soit la langue de l'interface. */
const letterDay = (day: string) => day && new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).replace(/^1 /, '1er ');

export const grossSalary = (salary: number) => `${formatInt(salary)} TND brut par mois`;

/** Modèle proposé à une entreprise qui n'en a pas : à relire avant tout envoi. */
export const DEFAULT_LETTER = `Bonjour {candidat},

À la suite de nos échanges, {entreprise} a le plaisir de vous proposer le poste de {poste}, en {contrat}.

Vous commencerez le {debut}, à {lieu}. Votre rémunération sera de {salaire}.

Vous pouvez accepter cette proposition jusqu’au {reponse}. D’ici là, nous restons à votre disposition pour en parler.

Au plaisir de vous accueillir,
L’équipe {entreprise}`;

/** Conditions en cours de saisie : tout est texte. */
export type TermsDraft = Record<keyof OfferTerms, string>;

export const termsDraft = (terms: OfferTerms): TermsDraft => ({
  jobTitle: terms.jobTitle,
  contractType: terms.contractType,
  salary: String(terms.salary),
  startDate: terms.startDate,
  endDate: terms.endDate ?? '',
  trialMonths: terms.trialMonths ? String(terms.trialMonths) : '',
  location: terms.location,
  benefits: terms.benefits ?? '',
  answerBy: terms.answerBy,
});

/** Départ pris dans l'offre d'emploi : réponse sous une semaine, début dans un mois. */
export const draftFromJob = (job: Pick<Job, 'title' | 'contractType' | 'location' | 'salaryMin'>): TermsDraft => ({
  jobTitle: job.title,
  contractType: job.contractType,
  salary: job.salaryMin ? String(job.salaryMin) : '',
  startDate: isoDay(30),
  endDate: '',
  trialMonths: '',
  location: job.location,
  benefits: '',
  answerBy: isoDay(7),
});

export const toTerms = (draft: TermsDraft): OfferTerms => ({
  jobTitle: draft.jobTitle.trim(),
  contractType: draft.contractType as ContractType,
  salary: Number(draft.salary),
  startDate: draft.startDate,
  endDate: draft.endDate || null,
  trialMonths: draft.trialMonths ? Number(draft.trialMonths) : null,
  location: draft.location.trim(),
  benefits: draft.benefits.trim() || null,
  answerBy: draft.answerBy,
});

export type TermsErrors = Partial<Record<keyof OfferTerms, string>>;

export function termsErrors(draft: TermsDraft, today = isoDay()): TermsErrors {
  const errors: TermsErrors = {};
  if (!draft.jobTitle.trim()) errors.jobTitle = 'Indiquez le poste.';
  if (!draft.location.trim()) errors.location = 'Indiquez le lieu.';
  if (!/^\d+$/.test(draft.salary) || Number(draft.salary) < 1 || Number(draft.salary) > 1_000_000) errors.salary = 'Indiquez un montant en TND, sans décimales.';
  if (!draft.startDate) errors.startDate = 'Indiquez le premier jour.';
  if (!draft.endDate && draft.contractType === 'CDD') errors.endDate = 'Un CDD a une date de fin.';
  else if (draft.endDate && draft.endDate <= draft.startDate) errors.endDate = 'La fin vient après le début.';
  if (draft.trialMonths && !/^([1-9]|1[0-2])$/.test(draft.trialMonths)) errors.trialMonths = 'De 1 à 12 mois.';
  if (!draft.answerBy) errors.answerBy = 'Indiquez une date limite.';
  else if (draft.answerBy < today) errors.answerBy = 'Cette date est passée.';
  else if (draft.startDate && draft.answerBy > draft.startDate) errors.answerBy = 'La réponse est attendue avant le premier jour.';
  return errors;
}

/**
 * Remplit les {champs} d'une lettre comme le serveur. Un champ vide ou inconnu reste tel quel et figure dans `missing` :
 * la lettre ne peut pas partir ainsi.
 */
export function fillLetter(content: string, draft: TermsDraft, names: { candidate: string; company: string }) {
  const values: Record<string, string> = {
    candidat: names.candidate,
    entreprise: names.company,
    poste: draft.jobTitle.trim(),
    contrat: CONTRACT_TEXT[draft.contractType as ContractType],
    salaire: /^\d+$/.test(draft.salary) ? `${Number(draft.salary).toLocaleString('fr-FR')} TND brut par mois` : '',
    debut: letterDay(draft.startDate),
    fin: letterDay(draft.endDate),
    essai: draft.trialMonths && `${draft.trialMonths} mois`,
    lieu: draft.location.trim(),
    avantages: draft.benefits.trim(),
    reponse: letterDay(draft.answerBy),
  };
  const missing = new Set<string>();
  const text = content.replace(/\{([^{}\s]{1,30})\}/g, (field, name: string) => {
    if (values[name]) return values[name];
    missing.add(field);
    return field;
  });
  return { text, missing: [...missing] };
}

/** null si le fichier peut être envoyé. */
export function documentError(file: File): string | null {
  if (!DOCUMENT_TYPES.split(',').includes(file.type)) return 'Choisissez un PDF, un JPG ou un PNG.';
  return file.size > DOCUMENT_MAX_BYTES ? 'Le fichier dépasse 5 Mo.' : null;
}

/** « 7 jours avant », « le premier jour », « 3 jours après ». */
export function dueLabel(days: number) {
  if (days === 0) return 'Le premier jour';
  const count = Math.abs(days);
  const unit = count > 1 ? 'jours' : 'jour';
  return days < 0 ? `${count} ${unit} avant le premier jour` : `${count} ${unit} après le premier jour`;
}
