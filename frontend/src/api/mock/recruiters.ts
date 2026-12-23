import { HttpError } from '../../lib/errors';
import type { RecruiterProfile, RecruiterSettings } from '../../types';
import type { RecruitersApi, RecruiterProfileRequest } from '../recruiters';
import { clone, currentAccount, db, delay, now, requireRole, save } from './store';

const URL_RE = /^https?:\/\/\S+$/;
const LINKEDIN_RE = /^https?:\/\/([a-z0-9-]+\.)*linkedin\.com(\/\S*)?$/i;
const PHONE_RE = /^\+?[0-9 .()-]{6,20}$/;

function validate(request: RecruiterProfileRequest) {
  const e: Record<string, string> = {};
  if (!request.firstName?.trim()) e.firstName = 'Le prénom est obligatoire';
  else if (request.firstName.length > 100) e.firstName = 'Le prénom ne doit pas dépasser 100 caractères';
  if (!request.lastName?.trim()) e.lastName = 'Le nom est obligatoire';
  else if (request.lastName.length > 100) e.lastName = 'Le nom ne doit pas dépasser 100 caractères';
  if (request.photoUrl && (!URL_RE.test(request.photoUrl) || request.photoUrl.length > 500)) {
    e.photoUrl = 'L’URL de la photo doit commencer par http ou https';
  }
  if (request.jobTitle && request.jobTitle.length > 100) e.jobTitle = 'La fonction ne doit pas dépasser 100 caractères';
  if (request.phone && !PHONE_RE.test(request.phone)) e.phone = 'Le numéro de téléphone n’est pas valide';
  if (request.linkedinUrl && !LINKEDIN_RE.test(request.linkedinUrl)) e.linkedinUrl = 'Le lien doit être une adresse linkedin.com';
  if (request.bio && request.bio.length > 2000) e.bio = 'La présentation ne doit pas dépasser 2000 caractères';
  if (Object.keys(e).length) throw new HttpError(400, 'Requête invalide', e);
}

const blankToNull = (value: string | null | undefined) => (value && value.trim() ? value.trim() : null);

const DEFAULT_SETTINGS: RecruiterSettings = {
  signature: null,
  availability: [],
  mutedInApp: [],
  mutedEmail: [],
  language: 'fr',
  timeZone: 'Europe/Paris',
};

/** BE-COMP-08 in the browser: same rules as user-service, phone hidden from candidates. */
export const mockRecruitersApi: RecruitersApi = {
  async getMyProfile() {
    await delay();
    const account = requireRole('RECRUITER');
    const profile = db.recruiterProfiles.find((p) => p.id === account.id);
    if (!profile) throw new HttpError(404, 'Profil recruteur introuvable.');
    return clone(profile);
  },

  async saveMyProfile(request) {
    await delay();
    const account = requireRole('RECRUITER');
    validate(request);
    const existing = db.recruiterProfiles.find((p) => p.id === account.id);
    const stamp = now();
    const profile: RecruiterProfile = {
      id: account.id,
      firstName: request.firstName.trim(),
      lastName: request.lastName.trim(),
      photoUrl: blankToNull(request.photoUrl),
      jobTitle: blankToNull(request.jobTitle),
      phone: blankToNull(request.phone),
      linkedinUrl: blankToNull(request.linkedinUrl),
      bio: blankToNull(request.bio),
      createdAt: existing?.createdAt ?? stamp,
      updatedAt: stamp,
    };
    db.recruiterProfiles = [...db.recruiterProfiles.filter((p) => p.id !== account.id), profile];
    save();
    return clone(profile);
  },

  async getSettings() {
    await delay();
    return clone(db.recruiterSettings[requireRole('RECRUITER').id] ?? DEFAULT_SETTINGS);
  },

  async saveSettings(settings) {
    await delay();
    const { id } = requireRole('RECRUITER');
    if ((settings.signature?.length ?? 0) > 500) throw new HttpError(400, 'La signature ne doit pas dépasser 500 caractères');
    if (settings.availability.length > 21) throw new HttpError(400, '21 plages horaires au plus');
    if (settings.availability.some((slot) => slot.start >= slot.end)) {
      throw new HttpError(400, 'L’heure de fin doit suivre l’heure de début');
    }
    db.recruiterSettings[id] = { ...clone(settings), signature: blankToNull(settings.signature) };
    save();
    return clone(db.recruiterSettings[id]);
  },

  async get(recruiterId) {
    await delay(140);
    const viewer = currentAccount();
    const profile = db.recruiterProfiles.find((p) => p.id === recruiterId);
    if (!profile) throw new HttpError(404, 'Profil recruteur introuvable.');
    return viewer.role === 'CANDIDATE' ? { ...clone(profile), phone: null } : clone(profile);
  },
};
