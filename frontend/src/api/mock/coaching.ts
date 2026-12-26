import { HttpError } from '../../lib/errors';
import { CONTRACT_LABEL, formatSalary, LEVEL_LABEL, WORK_MODE_LABEL } from '../../lib/format';
import type { ChatAnswer, CoachingApi, PracticeAnswer, PracticeOptions } from '../coaching';
import { generateInterviewQuestions } from './interviewQuestions';
import { answerChecks, buildMockReport, nextMockQuestion } from './practice';
import { missingSkills } from './scoring';
import { trackedAsJob } from './tracker';
import { clone, db, delay, findJob, findProfile, now, requireRole, save, uuid } from './store';

export const learningSteps = (skill: string) => [
  `Lisez le guide de démarrage de la documentation officielle de ${skill}.`,
  `Réalisez un petit projet avec ${skill} et publiez-le avec une courte explication.`,
  `Ajoutez ${skill} à votre profil avec votre niveau réel, puis préparez un exemple pour l’entretien.`,
];

function profileWithCv() {
  const profile = findProfile(requireRole('CANDIDATE').id);
  if (!profile?.cvUrl) throw new HttpError(422, 'Déposez votre CV pour vous entraîner sur cette offre.');
  return profile;
}

/** Same measurable checks as the rules engine of ai-service. */
function rate({ question, skills, followUp, answer }: PracticeAnswer) {
  const found = answerChecks({ question, skills, answer });
  if (!found) return { question, score: 0, strengths: [], improvements: ['Vous n’avez pas répondu à cette question.'] };
  if (followUp) {
    const ok = found.example || found.result;
    return { question, score: ok ? 100 : 50, strengths: ok ? ['Vous donnez un élément concret.'] : [], improvements: ok ? [] : ['Appuyez-vous sur un fait : une action, un exemple ou un chiffre.'] };
  }
  if (!found.relevant) {
    return { question, score: 10, strengths: [], improvements: ['La réponse ne semble pas traiter la question : reprenez ses termes dès la première phrase.'] };
  }
  const checks: [boolean, string, string][] = [
    [found.long, 'Réponse développée.', 'Développez : visez au moins 40 mots.'],
    [found.example, 'Vous vous appuyez sur une situation vécue.', 'Racontez une situation précise : contexte, action, résultat.'],
    [found.result, 'Vous donnez un résultat.', 'Terminez par un résultat, chiffré si possible.'],
  ];
  if (skills.length) checks.push([found.named, `Vous parlez de ${skills.join(', ')}.`, `Parlez clairement de ${skills.join(', ')}.`]);
  return {
    question,
    score: Math.round((100 * checks.filter(([ok]) => ok).length) / checks.length),
    strengths: checks.filter(([ok]) => ok).map(([, good]) => good),
    improvements: checks.filter(([ok]) => !ok).map(([, , bad]) => bad),
  };
}

const practiceJob = (jobId: string, external?: boolean) => (external ? trackedAsJob(jobId) : findJob(jobId));

/** Same plan for the same offer, profile and type. */
function plan(jobId: string, { type }: PracticeOptions, external?: boolean) {
  const all = generateInterviewQuestions(profileWithCv(), practiceJob(jobId, external)).questions.filter(
    ({ category }) => type === 'MIXED' || (type === 'HR') === ['EXPERIENCE', 'COMPORTEMENTAL'].includes(category),
  );
  // One question per category first, then the next ones in order.
  const first = all.filter((q, i) => all.findIndex((x) => x.category === q.category) === i);
  const kept = [...first, ...all.filter((q) => !first.includes(q))].slice(0, 5);
  return all.filter((q) => kept.includes(q)).map(({ category, question, skills }) => ({ category, question, skills }));
}

const myReports = () => {
  const { id } = requireRole('CANDIDATE');
  return (db.practiceReports ?? []).filter((r) => r.candidateId === id).map(({ candidateId: _candidate, ...report }) => report);
};

export const mockCoachingApi: CoachingApi = {
  async practice(jobId, options, external) {
    await delay(300);
    return plan(jobId, options, external);
  },

  async nextQuestion(jobId, options, exchanges, external) {
    await delay(300);
    return nextMockQuestion(plan(jobId, options, external), options, exchanges);
  },

  async practiceReport(session, keep) {
    await delay(300);
    const candidateId = requireRole('CANDIDATE').id;
    const previous = myReports().find((r) => r.type === session.type && r.difficulty === session.difficulty);
    const report = buildMockReport(clone(session), practiceJob(session.jobId, session.external).title, now(), previous);
    if (!keep) return report;
    const saved = { ...report, id: uuid() };
    db.practiceReports = [{ ...saved, candidateId }, ...(db.practiceReports ?? [])];
    save();
    return clone(saved);
  },

  async savedReports() {
    await delay();
    return myReports().map(({ id, jobId, external, jobTitle, type, difficulty, mode, score, createdAt, priorities }) => ({
      id, jobId, external, jobTitle, type, difficulty, mode, score, createdAt, mainPriority: priorities[0]?.criterion ?? null,
    }));
  },

  async savedReport(id) {
    await delay();
    const found = myReports().find((r) => r.id === id);
    if (!found) throw new HttpError(404, 'Ce bilan n’existe pas ou a été supprimé.');
    return clone(found);
  },

  async deleteReport(id) {
    await delay();
    const mine = new Set(myReports().map((r) => r.id));
    db.practiceReports = db.practiceReports?.filter((r) => r.id !== id || !mine.has(id));
    save();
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
    return { ...rate(answer), presence: null, engine: 'rules' };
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
          steps: learningSteps(skill),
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
