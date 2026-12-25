import type {
  Company,
  CompanyPhoto,
  CompanyPublic,
  CompanySite,
  CompanySize,
  CompanyTestimonial,
  Invitation,
  SocialNetwork,
} from '../types';
import { apiClient, isMocked } from './client';
import { mockCompaniesApi } from './mock/companies';

export interface CompanyRequest {
  name: string;
  sector: string;
  description: string;
  logoUrl?: string | null;
  /** BE-COMP-14 : 20 avantages au plus, 60 caractères chacun. */
  benefits?: string[];
  bannerUrl?: string | null;
  /** BE-COMP-11 */
  tagline?: string | null;
  brandColor?: string | null;
  /** BE-COMP-12 ; les liens sont remplacés en bloc, une adresse vide retire le réseau. */
  size?: CompanySize | null;
  foundedYear?: number | null;
  website?: string | null;
  socialLinks?: Partial<Record<SocialNetwork, string>>;
  /** BE-COMP-15 */
  videoUrl?: string | null;
  values?: string[];
  testimonials?: CompanyTestimonial[];
  /** BE-COMP-16 : la réponse porte les noms du catalogue de compétences. */
  technologies?: string[];
  /** BE-JOB-15 : propriétaires seulement (403 sinon). */
  jobApprovalRequired?: boolean;
  /** BE-COMP-17 : 3 à 40 lettres minuscules, chiffres ou tirets ; 409 si l'adresse est prise. */
  slug?: string;
}

export type CompanyRole = 'OWNER' | 'MEMBER';

/** Une entreprise antérieure aux rôles n'a pas de propriétaire désigné : tous ses membres le sont. */
export const isOwner = (company: Pick<Company, 'members' | 'owners'>, memberId: string | undefined) =>
  Boolean(memberId) && (company.owners?.length ? company.owners : company.members).includes(memberId!);

export type SiteRequest = Omit<CompanySite, 'id'>;

export interface CompaniesApi {
  /** Le créateur devient premier membre ; 409 s'il a déjà une entreprise. */
  create(request: CompanyRequest): Promise<Company>;
  /** Entreprise du recruteur connecté — 404 s'il n'en a pas encore. */
  getMine(): Promise<Company>;
  /** Vue publique (sans les membres), lisible sans connexion (BE-JOB-08). */
  get(companyId: string): Promise<CompanyPublic>;
  /** Même vue par l'adresse du site carrières (BE-COMP-17). */
  getBySlug(slug: string): Promise<CompanyPublic>;
  /** Merge patch : seuls les champs fournis changent. 403 pour un non-membre. */
  update(companyId: string, patch: Partial<CompanyRequest>): Promise<Company>;
  /** 201 avec une invitation PENDING valable 7 jours ; 409 si une invitation PENDING existe déjà pour cet email. */
  invite(companyId: string, email: string): Promise<Invitation>;
  invitations(companyId: string): Promise<Invitation[]>;
  /** Rattache l'appelant à l'entreprise ; 409 s'il en a déjà une, 400/410 jeton invalide ou expiré. */
  acceptInvitation(token: string): Promise<Company>;
  /** BE-COMP-04 — propriétaires seulement ; 409 pour le dernier propriétaire. */
  changeRole(companyId: string, memberId: string, role: CompanyRole): Promise<Company>;
  removeMember(companyId: string, memberId: string): Promise<void>;
  /** BE-COMP-13 — sites de l'entreprise, membres seulement. */
  addSite(companyId: string, site: SiteRequest): Promise<CompanySite>;
  updateSite(companyId: string, siteId: string, site: SiteRequest): Promise<CompanySite>;
  /** 409 tant qu'une offre publiée utilise ce site. */
  deleteSite(companyId: string, siteId: string): Promise<void>;
  /** BE-COMP-15 — PNG, JPEG ou WebP de 2 Mo au plus, ajoutée à la fin ; 409 au-delà de 10. Renvoie toutes les photos. */
  addPhoto(companyId: string, file: File): Promise<CompanyPhoto[]>;
  /** Chaque photo de l'entreprise, une fois, dans le nouvel ordre. */
  reorderPhotos(companyId: string, photoIds: string[]): Promise<CompanyPhoto[]>;
  deletePhoto(companyId: string, photoId: string): Promise<void>;
}

// user-service — API_CONTRACTS.md §1.
export const httpCompaniesApi: CompaniesApi = {
  async create(request) {
    return (await apiClient.post<Company>('/users/companies', request)).data;
  },
  async getMine() {
    return (await apiClient.get<Company>('/users/companies/me')).data;
  },
  async get(companyId) {
    return (await apiClient.get<CompanyPublic>(`/users/companies/${companyId}`)).data;
  },
  async getBySlug(slug) {
    return (await apiClient.get<CompanyPublic>(`/users/companies/by-slug/${encodeURIComponent(slug)}`)).data;
  },
  async update(companyId, patch) {
    return (await apiClient.patch<Company>(`/users/companies/${companyId}`, patch)).data;
  },
  async invite(companyId, email) {
    return (await apiClient.post<Invitation>(`/users/companies/${companyId}/invitations`, { email })).data;
  },
  async invitations(companyId) {
    return (await apiClient.get<Invitation[]>(`/users/companies/${companyId}/invitations`)).data;
  },
  async acceptInvitation(token) {
    return (await apiClient.post<Company>('/users/companies/invitations/accept', { token })).data;
  },
  async changeRole(companyId, memberId, role) {
    return (await apiClient.patch<Company>(`/users/companies/${companyId}/members/${memberId}`, { role })).data;
  },
  async removeMember(companyId, memberId) {
    await apiClient.delete(`/users/companies/${companyId}/members/${memberId}`);
  },
  async addSite(companyId, site) {
    return (await apiClient.post<CompanySite>(`/users/companies/${companyId}/sites`, site)).data;
  },
  async updateSite(companyId, siteId, site) {
    return (await apiClient.put<CompanySite>(`/users/companies/${companyId}/sites/${siteId}`, site)).data;
  },
  async deleteSite(companyId, siteId) {
    await apiClient.delete(`/users/companies/${companyId}/sites/${siteId}`);
  },
  async addPhoto(companyId, file) {
    const body = new FormData();
    body.append('file', file);
    return (await apiClient.post<CompanyPhoto[]>(`/users/companies/${companyId}/photos`, body)).data;
  },
  async reorderPhotos(companyId, photoIds) {
    return (await apiClient.put<CompanyPhoto[]>(`/users/companies/${companyId}/photos/order`, { photoIds })).data;
  },
  async deletePhoto(companyId, photoId) {
    await apiClient.delete(`/users/companies/${companyId}/photos/${photoId}`);
  },
};

export const companiesApi: CompaniesApi = isMocked('companies') ? mockCompaniesApi : httpCompaniesApi;
