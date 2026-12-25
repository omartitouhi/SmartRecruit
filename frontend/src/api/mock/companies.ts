import { HttpError } from '../../lib/errors';
import { coverIssue, COVER_MAX_BYTES } from '../../lib/coverRules';
import { companyPageIssues, MAX_PHOTOS, MAX_SITES, siteIssues } from '../../lib/companyPage';
import { slugIssue } from '../../lib/careers';
import { nameKey } from '../../lib/skills';
import type { Company, Invitation } from '../../types';
import { isOwner, type CompaniesApi, type CompanyRequest, type SiteRequest } from '../companies';
import { BENEFIT_MAX, cleanList, isImageUrl, listIssue, MAX_BENEFITS } from '../../lib/offerLists';
import type { MockDb } from './seed';
import { db, save, delay, now, uuid, clone, requireRole, recruiterCompany, toDataUrl, PERSISTED_IMAGE_MAX } from './store';

function validateCompany(request: Partial<CompanyRequest>) {
  const e: Record<string, string> = companyPageIssues(request);
  const { name, sector, description, logoUrl, bannerUrl, benefits } = request;
  if (name !== undefined && (!name.trim() || name.length > 150)) e.name = 'Le nom est obligatoire (150 caractères maximum)';
  if (sector !== undefined && (!sector.trim() || sector.length > 100)) e.sector = 'Le secteur est obligatoire (100 caractères maximum)';
  if (description !== undefined && description.length > 5000) e.description = '5000 caractères maximum';
  if (logoUrl && !isImageUrl(logoUrl)) e.logoUrl = 'L’URL du logo doit commencer par http ou https';
  if (bannerUrl && !isImageUrl(bannerUrl)) e.bannerUrl = 'L’URL de la bannière doit commencer par http ou https';
  const issue = benefits && listIssue(cleanList(benefits), MAX_BENEFITS, BENEFIT_MAX);
  if (issue) e.benefits = issue;
  const address = request.slug !== undefined && slugIssue(request.slug);
  if (address) e.slug = address;
  if (Object.keys(e).length) throw new HttpError(400, 'Requête invalide', e);
}

/** Comme ai-service (`/skills/normalize`) : une technologie connue prend le nom du catalogue, ici celui des offres. */
function canonical(names: string[]) {
  const known = new Map(db.jobs.flatMap((j) => j.requiredSkills).map((s) => [nameKey(s.name), s.name]));
  return cleanList(names.map((n) => known.get(nameKey(n)) ?? n));
}

/** Champs de la page entreprise d'une requête, nettoyés comme le fait user-service ; seuls les champs fournis. */
function pageFields(request: Partial<CompanyRequest>): Partial<Company> {
  const fields: Partial<Company> = {};
  if ('logoUrl' in request) fields.logoUrl = request.logoUrl || null;
  for (const key of ['bannerUrl', 'tagline', 'website', 'videoUrl'] as const) {
    if (key in request) fields[key] = request[key]?.trim() || null;
  }
  if ('brandColor' in request) fields.brandColor = request.brandColor?.toLowerCase() || null;
  if ('size' in request) fields.size = request.size || null;
  if ('foundedYear' in request) fields.foundedYear = request.foundedYear ?? null;
  if (request.socialLinks) {
    fields.socialLinks = Object.fromEntries(Object.entries(request.socialLinks).filter(([, url]) => url?.trim()));
  }
  if (request.benefits) fields.benefits = cleanList(request.benefits);
  if (request.values) fields.values = cleanList(request.values);
  if (request.testimonials) fields.testimonials = clone(request.testimonials);
  if (request.technologies) fields.technologies = canonical(request.technologies);
  return fields;
}

/** BE-COMP-17 : l'adresse tirée du nom, avec un numéro si elle est prise. */
function freeSlug(name: string) {
  const base = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 36);
  const slug = base.length < 3 ? 'entreprise' : base;
  const taken = (s: string) => db.companies.some((c) => c.slug === s);
  for (let n = 1; ; n++) if (!taken(n === 1 ? slug : `${slug}-${n}`)) return n === 1 ? slug : `${slug}-${n}`;
}

function publicView(company: Company | undefined) {
  if (!company) throw new HttpError(404, 'Entreprise introuvable.');
  const { members: _members, owners: _owners, jobApprovalRequired: _approval, ...view } = company;
  void [_members, _owners, _approval];
  return clone(view);
}

function checkSite(site: SiteRequest): SiteRequest {
  const issues = siteIssues(site);
  if (Object.keys(issues).length) throw new HttpError(400, 'Requête invalide', issues);
  return { name: site.name.trim(), address: site.address.trim(), city: site.city.trim() };
}

function memberCompany(accountId: string, companyId: string) {
  const company = db.companies.find((c) => c.id === companyId);
  if (!company) throw new HttpError(404, 'Entreprise introuvable.');
  if (!company.members.includes(accountId)) throw new HttpError(403);
  return company;
}

/** BE-COMP-04: the company of an owner, its owners named, for a change on one of its members. */
function ownedCompany(accountId: string, companyId: string, memberId: string) {
  const company = memberCompany(accountId, companyId);
  if (!isOwner(company, accountId)) throw new HttpError(403, 'Réservé aux propriétaires de l’entreprise.');
  if (!company.members.includes(memberId)) throw new HttpError(404, 'Membre introuvable.');
  if (!company.owners?.length) company.owners = [...company.members];
  return company;
}

const INVITATION_TTL_MS = 7 * 86400000;
const publicInvitation = ({ companyId: _c, token: _t, ...invitation }: MockDb['invitations'][number]): Invitation => {
  void _c;
  void _t;
  const expired = invitation.status === 'PENDING' && new Date(invitation.expiresAt).getTime() < Date.now();
  return { ...invitation, status: expired ? 'EXPIRED' : invitation.status };
};

export const mockCompaniesApi: CompaniesApi = {
  async create(request) {
    await delay();
    const account = requireRole('RECRUITER');
    if (recruiterCompany(account.id)) throw new HttpError(409, 'Vous avez déjà une entreprise.');
    validateCompany({ ...request, name: request.name ?? '', sector: request.sector ?? '' });
    const company: Company = {
      id: uuid(),
      name: request.name,
      sector: request.sector,
      description: request.description ?? '',
      logoUrl: null,
      benefits: [],
      bannerUrl: null,
      ...pageFields(request),
      sites: [],
      photos: [],
      members: [account.id],
      owners: [account.id],
      jobApprovalRequired: false,
      slug: freeSlug(request.name),
    };
    db.companies.push(company);
    save();
    return clone(company);
  },

  async getMine() {
    await delay();
    const account = requireRole('RECRUITER');
    const company = recruiterCompany(account.id);
    if (!company) throw new HttpError(404, 'Aucune entreprise rattachée à ce compte.');
    return clone(company);
  },

  async get(companyId) {
    await delay(120);
    return publicView(db.companies.find((c) => c.id === companyId));
  },

  async getBySlug(slug) {
    await delay(120);
    return publicView(db.companies.find((c) => c.slug === slug));
  },

  async update(companyId, patch) {
    await delay();
    const account = requireRole('RECRUITER');
    const company = memberCompany(account.id, companyId);
    if (patch.jobApprovalRequired !== undefined && !isOwner(company, account.id)) {
      throw new HttpError(403, 'Réservé aux propriétaires de l’entreprise.');
    }
    validateCompany(patch);
    if (patch.slug && db.companies.some((c) => c.slug === patch.slug && c.id !== companyId)) {
      throw new HttpError(409, 'Cette adresse est déjà prise.', { slug: 'Cette adresse est déjà prise.' });
    }
    if (patch.slug) company.slug = patch.slug;
    for (const key of ['name', 'sector', 'description'] as const) if (patch[key] !== undefined) company[key] = patch[key];
    Object.assign(company, pageFields(patch));
    if (patch.jobApprovalRequired !== undefined) company.jobApprovalRequired = patch.jobApprovalRequired;
    save();
    return clone(company);
  },

  async invite(companyId, address) {
    await delay();
    const email = address.trim().toLowerCase();
    const account = requireRole('RECRUITER');
    memberCompany(account.id, companyId);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new HttpError(400, 'Requête invalide', { email: 'L’email n’est pas valide' });
    }
    const duplicate = db.invitations.some(
      (i) => i.companyId === companyId && i.email.toLowerCase() === email && publicInvitation(i).status === 'PENDING',
    );
    if (duplicate) throw new HttpError(409, 'Une invitation est déjà en attente pour cet email.');
    const stamp = now();
    const invitation = {
      id: uuid(),
      companyId,
      token: uuid(),
      email,
      status: 'PENDING' as const,
      createdAt: stamp,
      expiresAt: new Date(Date.now() + INVITATION_TTL_MS).toISOString(),
    };
    db.invitations.push(invitation);
    save();
    // No mail in demo mode: the link a real recipient would receive goes to the console.
    console.info(`[mock] invitation pour ${email} : ${location.origin}/accept-invitation?token=${invitation.token}`);
    return publicInvitation(invitation);
  },

  async invitations(companyId) {
    await delay();
    const account = requireRole('RECRUITER');
    memberCompany(account.id, companyId);
    return db.invitations
      .filter((i) => i.companyId === companyId)
      .map(publicInvitation)
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
  },

  async acceptInvitation(token) {
    await delay();
    const account = requireRole('RECRUITER');
    const invitation = db.invitations.find((i) => i.token === token);
    if (!invitation) throw new HttpError(400, 'Invitation invalide.');
    if (invitation.status === 'ACCEPTED') throw new HttpError(410, 'Cette invitation a déjà été utilisée.');
    if (publicInvitation(invitation).status === 'EXPIRED') throw new HttpError(410, 'Cette invitation a expiré.');
    if (recruiterCompany(account.id)) throw new HttpError(409, 'Vous avez déjà une entreprise.');
    const company = db.companies.find((c) => c.id === invitation.companyId);
    if (!company) throw new HttpError(410, 'L’entreprise de cette invitation n’existe plus.');
    if (!company.owners?.length) company.owners = [...company.members]; // the members so far keep their rights
    company.members.push(account.id);
    invitation.status = 'ACCEPTED';
    save();
    return clone(company);
  },

  async changeRole(companyId, memberId, role) {
    await delay();
    const company = ownedCompany(requireRole('RECRUITER').id, companyId, memberId);
    const others = company.owners!.filter((id) => id !== memberId);
    if (role === 'MEMBER' && !others.length) throw new HttpError(409, 'L’entreprise doit garder au moins un propriétaire.');
    company.owners = role === 'OWNER' ? [...others, memberId] : others;
    save();
    return clone(company);
  },

  async removeMember(companyId, memberId) {
    await delay();
    const company = ownedCompany(requireRole('RECRUITER').id, companyId, memberId);
    const others = company.owners!.filter((id) => id !== memberId);
    if (!others.length) throw new HttpError(409, 'L’entreprise doit garder au moins un propriétaire.');
    company.owners = others;
    company.members = company.members.filter((id) => id !== memberId);
    save();
  },

  async addSite(companyId, request) {
    await delay();
    const company = memberCompany(requireRole('RECRUITER').id, companyId);
    const site = { id: uuid(), ...checkSite(request) };
    company.sites ??= [];
    if (company.sites.length >= MAX_SITES) throw new HttpError(409, `${MAX_SITES} sites au plus.`);
    company.sites.push(site);
    save();
    return clone(site);
  },

  async updateSite(companyId, siteId, request) {
    await delay();
    const company = memberCompany(requireRole('RECRUITER').id, companyId);
    const site = company.sites?.find((s) => s.id === siteId);
    if (!site) throw new HttpError(404, 'Site introuvable.');
    Object.assign(site, checkSite(request));
    save();
    return clone(site);
  },

  async deleteSite(companyId, siteId) {
    await delay();
    const company = memberCompany(requireRole('RECRUITER').id, companyId);
    if (!company.sites?.some((s) => s.id === siteId)) throw new HttpError(404, 'Site introuvable.');
    if (db.jobs.some((j) => j.siteId === siteId && j.status === 'PUBLISHED')) {
      throw new HttpError(409, 'Ce site est utilisé par une offre publiée : changez d’abord le lieu de l’offre.');
    }
    company.sites = company.sites.filter((s) => s.id !== siteId);
    save();
  },

  async addPhoto(companyId, file) {
    await delay();
    const company = memberCompany(requireRole('RECRUITER').id, companyId);
    if (file.size > COVER_MAX_BYTES) throw new HttpError(413, 'La photo dépasse la taille maximale de 2 Mo.');
    const issue = coverIssue(file);
    if (issue) throw new HttpError(400, issue);
    company.photos ??= [];
    if (company.photos.length >= MAX_PHOTOS) {
      throw new HttpError(409, `${MAX_PHOTOS} photos au plus : supprimez-en une pour en ajouter une autre.`);
    }
    const dataUrl = await toDataUrl(file);
    company.photos.push({ id: uuid(), url: dataUrl.length <= PERSISTED_IMAGE_MAX ? dataUrl : URL.createObjectURL(file) });
    save();
    return clone(company.photos);
  },

  async reorderPhotos(companyId, photoIds) {
    await delay();
    const company = memberCompany(requireRole('RECRUITER').id, companyId);
    const photos = company.photos ?? [];
    const ordered = photoIds.flatMap((id) => photos.filter((p) => p.id === id));
    if (ordered.length !== photos.length || new Set(photoIds).size !== photos.length) {
      throw new HttpError(400, 'L’ordre doit contenir chaque photo de l’entreprise une seule fois.');
    }
    company.photos = ordered;
    save();
    return clone(ordered);
  },

  async deletePhoto(companyId, photoId) {
    await delay();
    const company = memberCompany(requireRole('RECRUITER').id, companyId);
    if (!company.photos?.some((p) => p.id === photoId)) throw new HttpError(404, 'Photo introuvable.');
    company.photos = company.photos.filter((p) => p.id !== photoId);
    save();
  },
};
