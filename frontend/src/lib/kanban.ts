import { APPLICATION_STATUS_TRANSITIONS, type ApplicationStatus } from '../types';

/** A recruiter may change a status only along the allowed transitions; withdrawing is the candidate's. */
export function canMove(from: ApplicationStatus, to: ApplicationStatus) {
  return to !== 'WITHDRAWN' && APPLICATION_STATUS_TRANSITIONS[from].includes(to);
}
