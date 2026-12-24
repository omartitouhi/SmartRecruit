import { HttpError } from '../../lib/errors';
import { CONTRACT_LABEL, formatSalary, LEVEL_LABEL, WORK_MODE_LABEL } from '../../lib/format';
import type { ChatAnswer, CoachingApi, PracticeAnswer } from '../coaching';
import { generateInterviewQuestions } from './interviewQuestions';
import { missingSkills } from './scoring';
import { delay, findJob, findProfile, requireRole } from './store';

const MIN_WORDS = 40;

function profileWithCv() {
  const profile = findProfile(requireRole('CANDIDATE').id);
  if (!profile?.cvUrl) throw new HttpError(422, 'Déposez votre CV pour vous entraîner sur cette offre.');
  return profile;
}

/** Same measurable checks as the rules engine of ai-service. */
function rate({ question, skills, answer }: PracticeAnswer) {
  if (!answer.trim()) return { question, score: 0, strengths: [], improvements: ['Vous n’avez pas répondu à cette question.'] };
  const text = answer.toLowerCase();
  const example = /par exemple|j['’]ai|un projet|chez|nous avons/.test(text);
  const named = skills.some((s) => text.includes(s.toLowerCase()));
  const shared = question.toLowerCase().split(/[^a-zà-ÿ0-9+#]+/).some((w) => w.length > 5 && text.includes(w));
  if (!example && !named && !shared) {
    return { question, score: 10, strengths: [], improvements: ['La réponse ne semble pas traiter la question : reprenez ses termes dès la première phrase.'] };
  }
  const checks: [boolean, string, string][] = [
    [answer.trim().split(/\s+/).length >= MIN_WORDS, 'Réponse développée.', `Développez : visez au moins ${MIN_WORDS} mots.`],
    [example, 'Vous vous appuyez sur une situation vécue.', 'Racontez une situation précise : contexte, action, résultat.'],
    [/\d|résultat|gagn|réduit|amélior|appris/.test(text), 'Vous donnez un résultat.', 'Terminez par un résultat, chiffré si possible.'],
  ];
  if (skills.length) checks.push([named, `Vous parlez de ${skills.join(', ')}.`, `Parlez clairement de ${skills.join(', ')}.`]);
  return {
    question,
    score: Math.round((100 * checks.filter(([ok]) => ok).length) / checks.length),
    strengths: checks.filter(([ok]) => ok).map(([, good]) => good),
    improvements: checks.filter(([ok]) => !ok).map(([, , bad]) => bad),
  };
}

export const mockCoachingApi: CoachingApi = {
  async practice(jobId) {
    await delay(500);
    const all = generateInterviewQuestions(profileWithCv(), findJob(jobId)).questions;
    // One question per category first, then the next ones in order.
    const first = all.filter((q, i) => all.findIndex((x) => x.category === q.category) === i);
    const kept = [...first, ...all.filter((q) => !first.includes(q))].slice(0, 5);
    return all.filter((q) => kept.includes(q)).map(({ category, question, skills }) => ({ category, question, skills }));
  },

  async feedback(_jobId, answers) {
    await delay(700);
    requireRole('CANDIDATE');
    if (!answers.length) throw new HttpError(422, 'Répondez à au moins une question.');
    const rated = answers.map(rate);
    return { score: Math.round(rated.reduce((sum, a) => sum + a.score, 0) / rated.length), answers: rated, engine: 'rules' };
  },

  // Demo mode has no speech or vision model: written answers, rules only.
  async videoStatus() {
    await delay(150);
    return { interviewer: false, speech: false };
  },
  async transcribe() {
    throw new HttpError(503, 'Transcription non installée : écrivez votre réponse.');
  },
  async videoAnswer(_jobId, answer) {
    await delay(600);
    requireRole('CANDIDATE');
    return { ...rate(answer), followUp: null, presence: null, engine: 'rules' };
  },

  async plan(candidateId, jobId) {
    await delay();
    if (requireRole('CANDIDATE').id !== candidateId) throw new HttpError(403);
    const job = findJob(jobId);
    const order = ['HIGH', 'MEDIUM', 'LOW'];
    return missingSkills(profileWithCv(), job)
      .map((skill) => {
        const spec = job.requiredSkills.find((s) => s.name === skill);
        const priority = !spec?.mandatory ? ('LOW' as const) : spec.weight >= 4 ? ('HIGH' as const) : ('MEDIUM' as const);
        return {
          skill,
          priority,
          reason: priority === 'LOW' ? 'Appréciée, mais pas obligatoire.' : 'Obligatoire pour ce poste : sans elle, votre score est plafonné.',
          steps: [
            `Lisez le guide de démarrage de la documentation officielle de ${skill}.`,
            `Réalisez un petit projet avec ${skill} et publiez-le avec une courte explication.`,
            `Ajoutez ${skill} à votre profil avec votre niveau réel, puis préparez un exemple pour l’entretien.`,
          ],
        };
      })
      .sort((a, b) => order.indexOf(a.priority) - order.indexOf(b.priority));
  },

  async chat(message, jobId): Promise<ChatAnswer> {
    await delay(500);
    const profile = findProfile(requireRole('CANDIDATE').id);
    const text = message.toLowerCase();
    const say = (reply: string | null | undefined): ChatAnswer =>
      reply
        ? { reply, answered: true }
        : { reply: 'Je n’ai pas cette information. Le plus sûr est de poser la question à l’entreprise.', answered: false };
    if (/mon cv|mon profil|mes compétences|mes expériences/.test(text) && !text.includes('manqu')) {
      return say(profile && `Votre profil mentionne : ${profile.skills.map((s) => s.name).join(', ') || 'aucune compétence'}.`);
    }
    if (!jobId) return { reply: 'Ouvrez une offre pour me poser une question sur elle. Ici, je peux parler de votre profil.', answered: false };
    const job = findJob(jobId);
    const salary = formatSalary(job.salaryMin, job.salaryMax);
    if (/salaire|rémunération|paye/.test(text)) return say(salary && `L’offre annonce ${salary}.`);
    if (/télétravail|distance|hybride|présentiel/.test(text)) return say(`Mode de travail : ${WORK_MODE_LABEL[job.workMode ?? 'ON_SITE']}.`);
    if (/contrat|cdi|cdd|stage|alternance/.test(text)) return say(`Type de contrat : ${CONTRACT_LABEL[job.contractType]}.`);
    if (/où|lieu|ville|adresse/.test(text)) return say(`Le poste est situé à ${job.location}.`);
    if (/manqu|améliorer|progresser/.test(text)) {
      const missing = profile ? missingSkills(profile, job) : [];
      return say(missing.length ? `Il manque à votre profil : ${missing.join(', ')}.` : 'Votre profil couvre toutes les compétences demandées.');
    }
    if (/compétence|techno|outil|profil/.test(text)) return say(`Compétences demandées : ${job.requiredSkills.map((s) => s.name).join(', ')}.`);
    if (/expérience|niveau|junior|senior|débutant/.test(text)) return say(`Niveau attendu : ${LEVEL_LABEL[job.experienceLevel]}.`);
    if (/mission|poste|rôle|travail|offre/.test(text)) return say(`Voici ce que dit l’offre : ${job.description.slice(0, 500)}`);
    return { reply: 'Je réponds aux questions sur l’offre affichée et sur votre profil : salaire, contrat, lieu, télétravail, compétences ou expérience.', answered: false };
  },
};
