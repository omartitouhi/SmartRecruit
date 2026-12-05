import type { CandidatePreferences } from '../types';

/** Préférences d'un profil qui n'en a pas encore (BE-USER-13), telles que les renvoie user-service. */
export const EMPTY_PREFERENCES: CandidatePreferences = {
  targetTitles: [],
  contractTypes: [],
  expectedSalary: null,
  remote: [],
  locations: [],
  willingToRelocate: false,
  availability: null,
  availableFrom: null,
  noticePeriodWeeks: null,
};
