// Propositions d'embauche, signature et arrivée (BE-OFFER-01 à 04), API_CONTRACTS.md §7.17.

import type { ContractType } from './enums';

export type OfferLetterStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'SENT' | 'NEGOTIATING' | 'ACCEPTED' | 'SIGNED' | 'DECLINED' | 'WITHDRAWN';

export interface OfferTerms {
  jobTitle: string;
  contractType: ContractType;
  /** TND brut par mois. */
  salary: number;
  startDate: string;
  /** Obligatoire en CDD. */
  endDate: string | null;
  trialMonths: number | null;
  location: string;
  benefits: string | null;
  /** Dernier jour pour accepter. */
  answerBy: string;
}

export type OfferEventType =
  | 'SUBMITTED'
  | 'APPROVED'
  | 'RETURNED'
  | 'SENT'
  | 'NEGOTIATED'
  | 'MAINTAINED'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'SIGNED'
  | 'WITHDRAWN';

export interface OfferEvent {
  type: OfferEventType;
  at: string;
  /** null côté candidat. */
  actorId: string | null;
  revision: number;
  message: string | null;
  salary: number | null;
  startDate: string | null;
}

interface OfferLetterBase {
  id: string;
  applicationId: string;
  jobId: string;
  /** La date limite est passée sans réponse. */
  expired: boolean;
  revision: number;
  terms: OfferTerms;
  history: OfferEvent[];
  signedAt: string | null;
  signerName: string | null;
  documentHash: string | null;
}

/** Vue de l'entreprise : `content` est le texte en cours, `sent` la version reçue par le candidat. */
export interface TeamOfferLetter extends OfferLetterBase {
  candidateId: string;
  status: OfferLetterStatus;
  content: string;
  sent: {
    revision: number;
    terms: OfferTerms;
    text: string;
    at: string;
    by: string;
    signatory: string;
    companyName: string;
    candidateName: string;
  } | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

/** Vue du candidat ; REVISING : l'entreprise prépare une autre version. */
export interface MyOfferLetter extends OfferLetterBase {
  status: Exclude<OfferLetterStatus, 'DRAFT' | 'PENDING_APPROVAL'> | 'REVISING';
  text: string;
  sentAt: string;
  companyName: string;
  signatory: string;
}

export interface OfferTemplate {
  id: string;
  name: string;
  content: string;
  updatedAt: string;
}

export type OnboardingKind = 'DOCUMENT' | 'TASK';

/** Élément de la liste d'arrivée type d'une entreprise. */
export interface ChecklistItem {
  kind: OnboardingKind;
  title: string;
  description: string | null;
  /** Toujours vrai pour un document. */
  forCandidate: boolean;
  /** null : l'auteur de la proposition. */
  assigneeId: string | null;
  /** Jours après le premier jour, négatif avant. */
  dueDays: number;
}

export interface OnboardingItem {
  id: string;
  kind: OnboardingKind;
  title: string;
  description: string | null;
  forCandidate: boolean;
  assigneeId: string | null;
  dueOn: string;
  status: 'TODO' | 'SUBMITTED' | 'DONE';
  /** Pourquoi le document est à renvoyer. */
  comment: string | null;
  fileName: string | null;
  fileSize: number | null;
  completedAt: string | null;
}

export interface Onboarding {
  id: string;
  applicationId: string;
  jobId: string;
  candidateId: string;
  responsibleId: string;
  jobTitle: string;
  startDate: string;
  canReadDocuments: boolean;
  items: OnboardingItem[];
}
