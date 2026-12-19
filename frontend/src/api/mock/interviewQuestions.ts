// Stand-in for ai-service's interview questions rules engine (AI-INT-01, interview_questions_service.py):
// same categories, same templates, same allocation, so the demo shows what the API returns.

import type { CandidateProfile, InterviewQuestion, InterviewQuestionCategory, Job } from '../../types';
import { missingSkills } from './scoring';

const MIN_QUESTIONS = 8;
const MAX_QUESTIONS = 10;
const MAX_MISSING_QUESTIONS = 6;
const ORDER: InterviewQuestionCategory[] = ['TECHNIQUE', 'EXPERIENCE', 'COMPETENCES_MANQUANTES', 'COMPORTEMENTAL'];
const YEARS_EXPECTED = { JUNIOR: 0, INTERMEDIATE: 2, SENIOR: 5, LEAD: 8 } as const;

type Template = [question: string, purpose: string];

const TECH: Template[] = [
  ['Décrivez un projet récent où vous avez utilisé {skill} : quel problème résolviez-vous et quels choix techniques avez-vous faits ?', 'Maîtrise concrète de {skill} et capacité à justifier ses choix.'],
  ['Quelles bonnes pratiques appliquez-vous avec {skill}, et comment vérifiez-vous la qualité de ce que vous livrez ?', 'Profondeur de la pratique de {skill} (qualité, tests, pièges connus).'],
  ['Quelle est la difficulté la plus marquante que vous avez rencontrée avec {skill}, et comment l’avez-vous résolue ?', 'Autonomie et méthode de résolution de problèmes sur {skill}.'],
  ['Comment expliqueriez-vous les concepts clés de {skill} à un collègue qui débute ?', 'Compréhension des fondamentaux de {skill} et pédagogie.'],
];
const TECH_GENERIC: Template[] = [
  ['Quelle architecture proposeriez-vous pour une première fonctionnalité du poste de {title}, et pourquoi ?', 'Vision d’ensemble et capacité à structurer une solution.'],
  ['Comment vous assurez-vous de la qualité et de la maintenabilité du code que vous écrivez ?', 'Rigueur technique (tests, revue de code, lisibilité).'],
  ['Comment vous tenez-vous à jour sur les technologies de votre domaine ?', 'Curiosité et veille technologique.'],
  ['Décrivez la façon dont vous diagnostiquez un problème en production.', 'Méthode de diagnostic et sang-froid.'],
];
const EXP: Template[] = [
  ['Chez {company} ({role}), quelle a été votre réalisation la plus importante et quelle était votre contribution personnelle ?', 'Impact réel et part personnelle chez {company}.'],
  ['Qu’avez-vous appris chez {company} ({role}) qui vous servirait directement ici ?', 'Transfert de l’expérience acquise chez {company} vers le poste.'],
];
const EXP_GENERIC: Template[] = [
  ['Racontez un projet, professionnel ou académique, que vous avez porté de bout en bout.', 'Capacité à mener un projet complet.'],
  ['Quelle expérience vous a le plus fait progresser, et pourquoi ?', 'Recul sur son parcours.'],
  ['Dans quel type d’équipe et d’organisation avez-vous le plus contribué ?', 'Contexte de travail idéal.'],
];
const MISSING: Template[] = [
  ['L’offre demande {skill}, qui n’apparaît pas dans votre CV : l’avez-vous déjà approché (formation, projet personnel, veille) ?', 'Niveau réel sur {skill}, absent du CV.'],
  ['{skill} est attendu sur le poste mais absent de votre CV : comment organiseriez-vous votre montée en compétence pendant vos premières semaines ?', 'Capacité à combler l’écart sur {skill}.'],
];
const BEHAVIOR: Template[] = [
  ['Qu’est-ce qui vous attire dans ce poste de {title} ?', 'Motivation et compréhension du poste.'],
  ['Racontez un désaccord avec un collègue : comment l’avez-vous résolu ?', 'Communication et gestion des désaccords.'],
  ['Comment priorisez-vous quand plusieurs demandes urgentes arrivent en même temps ?', 'Organisation et gestion des priorités.'],
];

const fill = (text: string, values: Record<string, string>) => text.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '');

function question(category: InterviewQuestionCategory, [text, purpose]: Template, values: Record<string, string> = {}, skills: string[] = []): InterviewQuestion {
  return { category, question: fill(text, values), purpose: fill(purpose, values), skills };
}

const list = (items: string[]) => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`);

function years(profile: CandidateProfile, today = new Date()) {
  let months = 0;
  for (const exp of profile.experiences) {
    const [sy, sm] = exp.startDate.split('-').map(Number);
    const end = exp.endDate ? exp.endDate.split('-').map(Number) : [today.getFullYear(), today.getMonth() + 1];
    months += Math.max(0, (end[0] - sy) * 12 + (end[1] - (sm || 1)));
  }
  return months / 12;
}

/** 8 à 10 questions : toutes les compétences manquantes, puis technique, expérience et comportemental à tour de rôle. */
export function generateInterviewQuestions(profile: CandidateProfile, job: Job) {
  const missing = missingSkills(profile, job);
  const title = job.title || 'ce poste';
  const owned = job.requiredSkills.map((s) => s.name).filter((s) => !missing.includes(s));

  const technique = [
    ...owned.map((skill, i) => question('TECHNIQUE', TECH[i % TECH.length], { skill }, [skill])),
    ...TECH_GENERIC.map((t) => question('TECHNIQUE', t, { title })),
  ];
  const recent = [...profile.experiences].sort((a, b) => b.startDate.localeCompare(a.startDate)).slice(0, 2);
  const experience = recent.map((e, i) => question('EXPERIENCE', EXP[i % EXP.length], { role: e.title, company: e.company }));
  const expected = YEARS_EXPECTED[job.experienceLevel];
  if (expected && years(profile) < expected) {
    experience.splice(Math.min(1, experience.length), 0, {
      category: 'EXPERIENCE',
      question: `Le poste vise un profil ${job.experienceLevel.toLowerCase()} (environ ${expected} ans d’expérience) : quelles situations vécues montrent que vous êtes prêt pour ce niveau de responsabilité ?`,
      purpose: 'Écart entre l’expérience du CV et le niveau attendu.',
      skills: [],
    });
  }
  experience.push(...EXP_GENERIC.map((t) => question('EXPERIENCE', t)));
  const behavior = BEHAVIOR.map((t) => question('COMPORTEMENTAL', t, { title }));

  const single = missing.length <= MAX_MISSING_QUESTIONS ? missing : missing.slice(0, MAX_MISSING_QUESTIONS - 1);
  const gap = single.map((skill, i) => question('COMPETENCES_MANQUANTES', MISSING[i % MISSING.length], { skill }, [skill]));
  const rest = missing.slice(single.length);
  if (rest.length) {
    gap.push({
      category: 'COMPETENCES_MANQUANTES',
      question: `L’offre mentionne aussi ${list(rest)} : lesquelles avez-vous déjà pratiquées, même ponctuellement ?`,
      purpose: 'Niveau sur les autres compétences absentes du CV.',
      skills: rest,
    });
  }

  const counts = { TECHNIQUE: 2, EXPERIENCE: 2, COMPORTEMENTAL: 1 };
  const total = () => gap.length + counts.TECHNIQUE + counts.EXPERIENCE + counts.COMPORTEMENTAL;
  for (const category of ['COMPORTEMENTAL', 'TECHNIQUE', 'EXPERIENCE'] as const) {
    const floor = category === 'COMPORTEMENTAL' ? 0 : 1;
    while (total() > MAX_QUESTIONS && counts[category] > floor) counts[category]--;
  }
  const limits = { TECHNIQUE: 4, EXPERIENCE: 3, COMPORTEMENTAL: 3 };
  const cycle = ['TECHNIQUE', 'EXPERIENCE', 'COMPORTEMENTAL'] as const;
  const target = Math.min(MAX_QUESTIONS, Math.max(MIN_QUESTIONS + 1, total()));
  for (let i = 0; total() < target; i++) {
    const category = cycle[i % cycle.length];
    if (counts[category] < limits[category]) counts[category]++;
  }
  const questions = [
    ...technique.slice(0, counts.TECHNIQUE),
    ...experience.slice(0, counts.EXPERIENCE),
    ...gap,
    ...behavior.slice(0, counts.COMPORTEMENTAL),
  ].sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category));
  return { questions, missingSkills: missing, engine: 'rules' as const };
}
