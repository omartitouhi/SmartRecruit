import { HttpError } from '../../lib/errors';
import { nameKey } from '../../lib/skills';
import type { Application, Job } from '../../types';
import type { CopilotAction, CopilotAnswer, CopilotApi, CopilotSource } from '../copilot';
import { computeMatch } from './scoring';
import { db, delay, findJob, findProfile, hiddenFromCompany, identityHidden, recruiterCompany, requireRole } from './store';

const HELP =
  'Je peux :\n- classer les candidatures d’une offre ;\n- retrouver d’anciens finalistes pour une offre ;\n- chercher un profil dans la CVthèque ;\n- préparer un refus pour les candidats qui ont échoué au test ;\n- faire le point sur vos offres.';
const REFUSAL =
  'Bonjour {prenom},\n\nMerci pour le temps consacré à votre candidature au poste « {offre} » et au test technique. Après étude, nous ne donnerons pas suite cette fois-ci : le résultat du test est en dessous de ce que demande ce poste.\n\nNous vous souhaitons une belle suite dans vos recherches.';
const OPEN = ['RECEIVED', 'IN_REVIEW', 'INTERVIEW'];

const ref = (kind: string, id: string) => `${kind}-${id.replace(/[^0-9a-f]/gi, '').padEnd(8, '0').slice(0, 8).toLowerCase()}`;
const none = { jobId: null, applicationId: null, candidateId: null, firstName: null, anonymous: false, evidence: [] };

const offerSource = (job: Job): CopilotSource => ({ ...none, ref: ref('O', job.id), kind: 'OFFER', label: job.title, detail: '', jobId: job.id });

/** Applications of an offer, best score first: the number of a hidden identity is its place in the ranking. */
const applicationsOf = (jobId: string) =>
  db.applications.filter((a) => a.jobId === jobId && a.status !== 'WITHDRAWN').sort((a, b) => (b.matchScore?.score ?? -1) - (a.matchScore?.score ?? -1));

function applicationSource(application: Application): CopilotSource {
  const hidden = identityHidden(application);
  const profile = findProfile(application.candidateId);
  const score = application.matchScore;
  return {
    ref: ref('C', application.id),
    kind: 'APPLICATION',
    label: hidden || !profile ? `Candidat n°${applicationsOf(application.jobId).indexOf(application) + 1}` : `${profile.firstName} ${profile.lastName}`,
    detail: `${findJob(application.jobId).title}${score ? ` · score ${Math.round(score.score)} %` : ''}`,
    evidence: (score?.criteria ?? []).slice(0, 3).map((c) => `${c.label} : ${c.explanation}`),
    jobId: application.jobId,
    applicationId: application.id,
    candidateId: application.candidateId,
    firstName: hidden ? null : (profile?.firstName ?? null),
    anonymous: hidden,
  };
}

const answer = (reply: string, sources: CopilotSource[] = [], actions: CopilotAction[] = []): CopilotAnswer => ({
  reply,
  sources,
  actions,
  engine: 'rules',
  limitation: 'RULES_ENGINE',
  unverifiedNumbers: [],
});
const cite = (s: CopilotSource) => `[${s.ref}]`;
const list = (sources: CopilotSource[], more: (s: CopilotSource) => string = () => '') => sources.map((s) => `- ${cite(s)}${more(s)}`).join('\n');

/** Same requests as the rules engine of ai-service, on the demo data. */
export const mockCopilotApi: CopilotApi = {
  async status() {
    await delay();
    requireRole('RECRUITER');
    return { engine: 'rules', limitation: 'RULES_ENGINE' };
  },
  async ask({ message, jobId, history, known }) {
    await delay(500);
    const company = recruiterCompany(requireRole('RECRUITER').id);
    if (!company) throw new HttpError(403, 'Rattachez-vous d’abord à une entreprise.');
    const words = nameKey(message);
    const jobs = db.jobs.filter((j) => j.companyId === company.id);
    const online = jobs.filter((j) => j.status === 'PUBLISHED');
    const job = jobs.find((j) => words.includes(nameKey(j.title))) ?? jobs.find((j) => j.id === jobId) ?? (online.length === 1 ? online[0] : undefined);
    const which = () => answer(`De quelle offre parlez-vous ? Ouvrez-la, ou écrivez son titre dans votre demande.\n${list(online.map(offerSource))}`, online.map(offerSource));

    if (/invit/.test(words)) {
      const last = history.filter((t) => t.role === 'assistant').at(-1)?.text ?? '';
      const people = known.filter((s) => s.kind !== 'OFFER' && last.includes(s.ref));
      if (!people.length) return answer('Cherchez d’abord d’anciens finalistes ou un profil de la CVthèque, puis demandez-moi de les inviter.');
      const target = jobs.find((j) => last.includes(ref('O', j.id))) ?? job;
      if (!target) return which();
      const offer = offerSource(target);
      return answer(`Invitation à postuler à ${cite(offer)} prête. Rien ne part sans votre confirmation.`, [offer], [
        { type: 'INVITE', jobId: target.id, jobTitle: target.title, recipients: people, message: '', rejectionReason: null, status: null, stageId: null, stageName: null },
      ]);
    }
    if (/refus/.test(words)) {
      if (!job) return which();
      const offer = offerSource(job);
      const pass = db.tests[job.id]?.passScore ?? 0;
      const failed = applicationsOf(job.id)
        .filter((a) => OPEN.includes(a.status) && db.testAttempts.some((t) => t.jobId === job.id && t.candidateId === a.candidateId && t.score !== null && t.score < pass))
        .map(applicationSource);
      if (!failed.length) return answer(`Personne à refuser pour ${cite(offer)} : aucun candidat encore en lice n’a échoué au test.`, [offer]);
      return answer(`J’ai préparé un refus pour ces candidats en échec au test de ${cite(offer)} :\n${list(failed)}\n\nRien ne part sans votre confirmation.`, [offer, ...failed], [
        { type: 'REJECT', jobId: job.id, jobTitle: job.title, recipients: failed, message: REFUSAL, rejectionReason: 'SKILLS', status: 'REJECTED', stageId: null, stageName: null },
      ]);
    }
    if (/finaliste/.test(words)) {
      if (!job) return which();
      const offer = offerSource(job);
      const applied = new Set(db.applications.filter((a) => a.jobId === job.id).map((a) => a.candidateId));
      const past = db.applications
        .filter((a) => a.jobId !== job.id && jobs.some((j) => j.id === a.jobId) && a.status === 'REJECTED' && !applied.has(a.candidateId))
        .filter((a) => a.statusHistory.some((h) => h.status === 'INTERVIEW') && findProfile(a.candidateId))
        .map((a) => ({ source: applicationSource(a), score: computeMatch(findProfile(a.candidateId)!, job).score }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5);
      if (!past.length) return answer(`Aucun ancien finaliste ne correspond à ${cite(offer)}.`, [offer]);
      return answer(`Anciens finalistes classés pour ${cite(offer)} :\n${past.map((p) => `- ${cite(p.source)} : ${Math.round(p.score)} %`).join('\n')}`, [offer, ...past.map((p) => p.source)]);
    }
    if (/cherche|trouve|cvtheque|quelqu/.test(words)) {
      const found = searchByWords(message, db.profiles.filter((p) => p.visibility?.searchable && !hiddenFromCompany(company.id, p.id))).slice(0, 5);
      if (!found.length) return answer('Aucun profil de la CVthèque ne correspond. Décrivez le métier, une compétence ou une expérience.');
      const sources = found.map(({ profile, reason }): CopilotSource => ({
        ...none, ref: ref('T', profile.id), kind: 'TALENT', label: `${profile.firstName} ${profile.lastName}`,
        detail: profile.headline ?? '', evidence: [reason], candidateId: profile.id, firstName: profile.firstName,
      }));
      return answer(`Profils de la CVthèque les plus proches de votre description :\n${list(sources, (s) => ` : ${s.evidence[0]}`)}`, sources);
    }
    if (/meilleur|solide|fort|class|top/.test(words)) {
      if (!job) return which();
      const offer = offerSource(job);
      const best = applicationsOf(job.id).filter((a) => OPEN.includes(a.status)).slice(0, 3).map(applicationSource);
      if (!best.length) return answer(`Aucune candidature à examiner pour ${cite(offer)}.`, [offer]);
      return answer(`Les candidatures les plus solides pour ${cite(offer)} :\n${list(best, (s) => `${s.evidence[0] ? ` : ${s.evidence[0]}` : ''}`)}\n\nLe score aide à lire les dossiers : la décision reste la vôtre.`, [offer, ...best]);
    }
    if (/offres|point/.test(words)) {
      const sources = online.map(offerSource);
      return answer(sources.length ? `Vos offres publiées :\n${list(sources, (s) => ` : ${applicationsOf(s.jobId!).length} candidature(s)`)}` : 'Aucune offre publiée en ce moment.', sources);
    }
    return answer(`Je n’ai pas compris cette demande. ${HELP}`);
  },
};

/** Demo version of the search by meaning: profiles sharing words with the description. */
export function searchByWords<P extends { headline?: string | null; skills: { name: string }[]; about?: string | null }>(text: string, profiles: P[]) {
  const wanted = nameKey(text).split(/[^a-z0-9+#]+/).filter((w) => w.length > 2 && !/^(cherche|trouve|quelqu|qui|avec|une?|des|dans|pour|profil)$/.test(w));
  return profiles
    .map((profile) => {
      const skills = profile.skills.map((s) => s.name).filter((name) => wanted.some((w) => nameKey(name).includes(w)));
      const headline = nameKey(`${profile.headline ?? ''} ${profile.about ?? ''}`);
      const hits = skills.length + wanted.filter((w) => headline.includes(w.slice(0, 6))).length;
      return { profile, score: wanted.length ? Math.min(100, Math.round((100 * hits) / wanted.length)) : 0, reason: skills.length ? `Compétences : ${skills.join(', ')}` : (profile.headline ?? '') };
    })
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score);
}
