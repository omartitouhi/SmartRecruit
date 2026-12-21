import type { CompanyRequest } from '../api/companies';
import type { CompanySite, CompanySize, CompanyTestimonial, SocialNetwork } from '../types';
import { isHexColor } from './brandColor';
import { cleanList, listIssue } from './offerLists';

// Limites et règles de la page entreprise (BE-COMP-11 à BE-COMP-16), les mêmes que user-service.
export const TAGLINE_MAX = 150;
export const FOUNDED_MIN = 1800;
export const MAX_PHOTOS = 10;
export const MAX_VALUES = 10;
export const VALUE_MAX = 100;
export const MAX_TESTIMONIALS = 10;
export const TESTIMONIAL_TEXT_MAX = 600;
export const MAX_TECHNOLOGIES = 30;
export const TECHNOLOGY_MAX = 60;
export const MAX_SITES = 50;
export const SITE_LIMITS = { name: 100, address: 150, city: 100 } as const;

export const COMPANY_SIZE_LABEL: Record<CompanySize, string> = {
  '1-10': '1 à 10 personnes',
  '11-50': '11 à 50 personnes',
  '51-200': '51 à 200 personnes',
  '201-1000': '201 à 1 000 personnes',
  '1000+': 'Plus de 1 000 personnes',
};

export const NETWORK_LABEL: Record<SocialNetwork, string> = {
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
  instagram: 'Instagram',
  x: 'X',
  youtube: 'YouTube',
  github: 'GitHub',
};
export const NETWORKS = Object.keys(NETWORK_LABEL) as SocialNetwork[];

export const isHttps = (url: string) => /^https:\/\/[^\s/]\S*$/.test(url) && url.length <= 300;

/** « www.exemple.tn » plutôt que l'adresse complète. */
export function hostOf(url: string) {
  try {
    return new URL(url).host.replace(/^www\./, '');
  } catch {
    return url;
  }
}

const YOUTUBE = /^https:\/\/(?:(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:\S*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})(?:[?&#/]\S*)?$/;
const VIMEO = /^https:\/\/(?:(?:www\.)?vimeo\.com\/|player\.vimeo\.com\/video\/)(\d+)(?:[?#/]\S*)?$/;

/** Adresse du lecteur intégré, sans lecture automatique ni cookie ; null si ce n'est ni YouTube ni Vimeo. */
export function videoEmbedUrl(url: string | null | undefined) {
  if (!url || url.length > 300) return null;
  const youtube = YOUTUBE.exec(url)?.[1];
  if (youtube) return `https://www.youtube-nocookie.com/embed/${youtube}`;
  const vimeo = VIMEO.exec(url)?.[1];
  return vimeo ? `https://player.vimeo.com/video/${vimeo}?dnt=1` : null;
}

/** Lieu d'une offre rattachée à un site, tel que job-service l'écrit. */
export const siteLocation = (site: Pick<CompanySite, 'address' | 'city'>) => `${site.address}, ${site.city}`;

export function siteIssues(site: Omit<CompanySite, 'id'>) {
  const found: Record<string, string> = {};
  if (!site.name.trim()) found.name = 'Le nom du site est obligatoire.';
  if (!site.address.trim()) found.address = 'L’adresse est obligatoire.';
  if (!site.city.trim()) found.city = 'La ville est obligatoire.';
  for (const key of ['name', 'address', 'city'] as const) {
    if (site[key].trim().length > SITE_LIMITS[key]) found[key] = `${SITE_LIMITS[key]} caractères au maximum.`;
  }
  return found;
}

export const EMPTY_TESTIMONIAL: CompanyTestimonial = { name: '', jobTitle: '', text: '' };

/** Erreurs des champs de la page entreprise, sous les mêmes clés que l'API ; un champ absent n'est pas vérifié. */
export function companyPageIssues(request: Partial<CompanyRequest>, year = new Date().getFullYear()) {
  const found: Record<string, string> = {};
  const { tagline, brandColor, size, foundedYear, website, socialLinks, videoUrl, values, testimonials, technologies } = request;
  if (tagline && tagline.length > TAGLINE_MAX) found.tagline = `${TAGLINE_MAX} caractères au maximum.`;
  if (brandColor && !isHexColor(brandColor)) found.brandColor = 'Une couleur hexadécimale, par exemple #1a73e8.';
  if (size && !(size in COMPANY_SIZE_LABEL)) found.size = 'Choisissez une tranche d’effectif.';
  if (foundedYear != null && (!Number.isInteger(foundedYear) || foundedYear < FOUNDED_MIN || foundedYear > year)) {
    found.foundedYear = `Une année entre ${FOUNDED_MIN} et ${year}.`;
  }
  if (website && !isHttps(website)) found.website = 'L’adresse doit commencer par https://.';
  for (const [network, url] of Object.entries(socialLinks ?? {})) {
    if (url && !isHttps(url)) found[`socialLinks.${network}`] = 'L’adresse doit commencer par https://.';
  }
  if (videoUrl && !videoEmbedUrl(videoUrl)) found.videoUrl = 'Collez l’adresse d’une vidéo YouTube ou Vimeo.';
  const valuesIssue = listIssue(cleanList(values ?? []), MAX_VALUES, VALUE_MAX);
  if (valuesIssue) found.values = valuesIssue;
  const technologiesIssue = listIssue(cleanList(technologies ?? []), MAX_TECHNOLOGIES, TECHNOLOGY_MAX);
  if (technologiesIssue) found.technologies = technologiesIssue;
  if ((testimonials?.length ?? 0) > MAX_TESTIMONIALS) found.testimonials = `${MAX_TESTIMONIALS} au maximum.`;
  testimonials?.forEach((t, i) => {
    if (!t.name.trim() || t.name.length > 100) found[`testimonials[${i}].name`] = 'Le nom est obligatoire.';
    if (!t.jobTitle.trim() || t.jobTitle.length > 100) found[`testimonials[${i}].jobTitle`] = 'Le poste est obligatoire.';
    if (!t.text.trim()) found[`testimonials[${i}].text`] = 'Le témoignage est obligatoire.';
    else if (t.text.length > TESTIMONIAL_TEXT_MAX) found[`testimonials[${i}].text`] = `${TESTIMONIAL_TEXT_MAX} caractères au maximum.`;
  });
  return found;
}
