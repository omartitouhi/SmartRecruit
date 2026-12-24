import { CONTRACT_LABEL } from '../../lib/format';
import { nameKey } from '../../lib/skills';
import type { BiasFinding, JobAssistantApi } from '../jobAssistant';
import { currentAccount, db, delay, requireRole } from './store';

/** A few rules of ai-service (AI-JOB-03), enough for the demo. `\b` only knows ASCII letters, hence the lookarounds next to an accent. */
const BIAS: [BiasFinding['category'], RegExp, string][] = [
  ['AGE', /(?<!\p{L})(?:équipe|candidats?|profils?|personnes?)\s+jeunes?(?:\s+et\s+dynamiques?)?(?!\p{L})/giu, 'Décrivez l’ambiance ou l’organisation sans parler d’âge : « équipe collaborative ».'],
  ['AGE', /\bjeunes?\s+(?:et\s+dynamiques?|diplômée?s?|candidats?|talents?)/gi, 'Indiquez l’expérience attendue plutôt que l’âge : « débutants acceptés ».'],
  ['ORIGIN', /\blangue\s+maternelle\b/gi, 'Indiquez un niveau de langue : « anglais C1 ».'],
  ['FAMILY', /\b(?:célibataires?|sans\s+enfants?|situation\s+familiale)\b/gi, 'Décrivez la contrainte réelle du poste : horaires, déplacements.'],
  ['APPEARANCE', /\b(?:bonne|excellente)\s+présentation\b/gi, 'Décrivez la relation avec le public plutôt que l’apparence.'],
];

const MIN_OFFERS = 5;

/** Same rules engine as ai-service, in the browser. */
export const mockJobAssistantApi: JobAssistantApi = {
  async draft({ title, skills, experienceLevel, contractType, location }) {
    await delay(700);
    requireRole('RECRUITER');
    const missions = [
      ...skills.slice(0, 3).map((s) => `Réaliser les travaux du poste avec ${s}`),
      'Comprendre les besoins et proposer des solutions adaptées',
      'Garantir la qualité de ce que vous livrez',
      'Travailler avec les autres membres de l’équipe et rendre compte de l’avancement',
    ];
    const profile = [
      ...skills.map((s) => `Pratique de ${s}`),
      experienceLevel === 'JUNIOR' ? 'Première expérience, stage ou projets personnels bienvenus' : 'Expérience confirmée sur un poste comparable',
      'Sens de l’organisation et du travail en équipe',
    ];
    const bullets = (items: string[]) => items.map((i) => `- ${i}`).join('\n');
    const place = location?.trim() ? ` à ${location.trim()}` : '';
    return {
      missions: `Nous recherchons une personne pour le poste de ${title.trim()}${place}, en ${CONTRACT_LABEL[contractType]}.\n\nVos missions :\n${bullets(missions)}`,
      profile: bullets(profile),
      skills,
      engine: 'rules',
    };
  },

  async bias(text) {
    await delay(200);
    requireRole('RECRUITER');
    const found: BiasFinding[] = [];
    for (const [category, pattern, suggestion] of BIAS) {
      for (const match of text.matchAll(pattern)) {
        const start = match.index;
        const end = start + match[0].length;
        if (found.every((f) => end <= f.start || start >= f.end)) found.push({ category, excerpt: match[0], start, end, suggestion });
      }
    }
    return found.sort((a, b) => a.start - b.start);
  },

  async attractiveness(job) {
    await delay(150);
    requireRole('RECRUITER');
    const words = (job.missions || job.description).split(/\s+/).filter(Boolean).length;
    const skills = job.requiredSkills.length;
    const title = job.title.trim();
    const checks: [number, boolean, string, string][] = [
      [20, job.salaryMin != null || job.salaryMax != null, 'salaryMin', 'Indiquez une fourchette de salaire : c’est la première information recherchée.'],
      [20, words >= 80, 'missions', `Détaillez les missions : ${words} mots pour l’instant, visez-en 80 au moins.`],
      [15, Boolean(job.profile?.trim()), 'profile', 'Décrivez le profil recherché.'],
      [15, Boolean(job.offer?.trim() || job.benefits?.length), 'offer', 'Dites ce que vous offrez : avantages, formation, conditions de travail.'],
      [
        10,
        skills > 0 && skills <= 10 && job.requiredSkills.filter((s) => s.mandatory).length <= 6,
        'requiredSkills',
        skills ? 'Trop de compétences découragent : gardez-en 10 au plus, dont 6 obligatoires.' : 'Ajoutez les compétences clés du poste.',
      ],
      [10, Boolean(job.recruitmentSteps?.length), 'recruitmentSteps', 'Présentez les étapes du recrutement.'],
      [5, title.length >= 8 && title.length <= 80 && title !== title.toUpperCase(), 'title', 'Choisissez un titre clair de 8 à 80 caractères, sans tout écrire en majuscules.'],
      [5, words <= 600, 'missions', 'Raccourcissez les missions : au-delà de 600 mots, l’offre est peu lue.'],
    ];
    const suggestions = checks
      .filter(([, ok]) => !ok)
      .map(([gain, , field, message]) => ({ field, message, gain }))
      .sort((a, b) => b.gain - a.gain);
    return { score: 100 - suggestions.reduce((sum, s) => sum + s.gain, 0), suggestions };
  },

  async estimateSalary({ skills, city, experienceLevel }) {
    await delay();
    currentAccount();
    const wanted = new Set(skills.map(nameKey));
    const comparable = db.jobs.filter(
      (j) =>
        ['CDI', 'CDD'].includes(j.contractType) &&
        (j.salaryMin ?? j.salaryMax) !== null &&
        j.experienceLevel === experienceLevel &&
        j.requiredSkills.some((s) => wanted.has(nameKey(s.name))),
    );
    const local = comparable.filter((j) => city?.trim() && j.location.toLowerCase().includes(city.trim().toLowerCase()));
    const sameCity = local.length >= MIN_OFFERS;
    const salaries = (sameCity ? local : comparable)
      .map((j) => ((j.salaryMin ?? j.salaryMax)! + (j.salaryMax ?? j.salaryMin)!) / 2)
      .sort((a, b) => a - b);
    if (salaries.length < MIN_OFFERS) return { sufficient: false, offersUsed: salaries.length, low: null, median: null, high: null, sameCity };
    const quantile = (q: number) => {
      const at = (salaries.length - 1) * q;
      const below = salaries[Math.floor(at)];
      return Math.round((below + (salaries[Math.ceil(at)] - below) * (at % 1)) / 10) * 10;
    };
    return { sufficient: true, offersUsed: salaries.length, low: quantile(0.25), median: quantile(0.5), high: quantile(0.75), sameCity };
  },
};
