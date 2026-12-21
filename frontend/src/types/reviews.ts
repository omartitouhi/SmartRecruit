// BE-COMP-06 — avis des candidats sur une entreprise (application-service).

export type ReviewCriterion = 'PROCESS' | 'COMMUNICATION' | 'TRANSPARENCY' | 'WELCOME';
export type ReviewStatus = 'PENDING' | 'PUBLISHED' | 'HIDDEN';
/** Note de 1 à 5 par critère. */
export type ReviewRatings = Record<ReviewCriterion, number>;

/** Avis publié : rien sur son auteur, pas même un identifiant. */
export interface PublicReview {
  id: string;
  ratings: ReviewRatings;
  comment: string;
  createdAt: string;
}

/** Avis publiés d'une entreprise ; les moyennes portent sur tous, pas seulement sur la page. */
export interface CompanyReviews {
  companyId: string;
  count: number;
  overallAverage: number | null;
  criteria: { key: ReviewCriterion; label: string; average: number | null }[];
  content: PublicReview[];
  page: number;
  size: number;
  totalPages: number;
}

/** Avis tel que son auteur le suit. */
export interface MyReview extends PublicReview {
  applicationId: string;
  companyId: string;
  status: ReviewStatus;
  moderationReason: string | null;
}

/** Avis tel que l'administration le modère, toujours sans auteur. */
export interface ModeratedReview extends PublicReview {
  companyId: string;
  status: ReviewStatus;
  reportedAt: string | null;
  reportReason: string | null;
  moderatedAt: string | null;
  moderationReason: string | null;
}
