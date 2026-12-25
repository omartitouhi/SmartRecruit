import { HttpError } from '../../lib/errors';
import { isOwner } from '../companies';
import { CRITERION_MAX, MAX_CRITERIA, MAX_INTERVIEWERS, MAX_STAGES, PHASES, STAGE_NAME_MAX, standardPipeline } from '../../lib/pipeline';
import { STATUS_MESSAGE_MAX } from '../../lib/interview';
import type { Application, Pipeline, PipelineStage } from '../../types';
import type { PipelineRequest, PipelinesApi } from '../pipelines';
import { assertOwnsJob, audit, clone, db, delay, findJob, recruiterCompany, requireRole, save, uuid } from './store';

/** Same rules as PipelineService: the offer's own pipeline, else the company's, else the standard one. */
export const pipelineOf = (jobId: string): Pipeline => {
  const { companyId } = findJob(jobId);
  return db.pipelines[jobId] ?? db.pipelines[companyId] ?? standardPipeline(companyId);
};

export const stageOf = (pipeline: Pipeline, { status, stageId }: Pick<Application, 'status' | 'stageId'>): PipelineStage | undefined => {
  const inPhase = pipeline.stages.filter((s) => s.phase === status);
  return inPhase.find((s) => s.id === stageId) ?? inPhase[0];
};

const invalid = (message: string) => new HttpError(400, message);

function build(request: PipelineRequest, current: Pipeline, members: string[]): Pick<Pipeline, 'stages' | 'rules'> {
  if (!request.stages.length || request.stages.length > MAX_STAGES) throw invalid(`Un pipeline a de 1 à ${MAX_STAGES} étapes`);
  const names = new Set<string>();
  const stages = request.stages.map((stage, i) => {
    const name = stage.name.trim();
    if (!name || name.length > STAGE_NAME_MAX) throw invalid('Donnez un nom à chaque étape');
    if (names.has(name.toLowerCase())) throw invalid(`Deux étapes portent le nom « ${name} »`);
    names.add(name.toLowerCase());
    if (stage.phase === 'IN_REVIEW' && request.stages[i - 1]?.phase === 'INTERVIEW') {
      throw invalid('Les étapes d’examen viennent avant les étapes d’entretien');
    }
    if (stage.criteria.length > MAX_CRITERIA || stage.criteria.some((c) => !c.trim() || c.length > CRITERION_MAX)) throw invalid('Grille invalide');
    if (stage.interviewers.length > MAX_INTERVIEWERS || stage.interviewers.some((id) => !members.includes(id))) {
      throw invalid(`Un intervenant de l’étape « ${name} » ne fait pas partie de l’entreprise`);
    }
    const id = stage.id && current.stages.some((s) => s.id === stage.id) ? stage.id : uuid();
    return { id, name, phase: stage.phase, criteria: [...stage.criteria], interviewers: [...stage.interviewers] };
  });
  if (PHASES.some((phase) => !stages.some((s) => s.phase === phase))) {
    throw invalid('Gardez au moins une étape d’examen et une étape d’entretien');
  }
  const rules = request.rules.map(({ trigger, targetStage, message }) => {
    if (!stages[targetStage]) throw invalid('Une règle vise une étape qui n’existe pas');
    if ((message?.length ?? 0) > STATUS_MESSAGE_MAX) throw invalid(`Le message ne doit pas dépasser ${STATUS_MESSAGE_MAX} caractères`);
    return { trigger, targetStageId: stages[targetStage].id, message: message?.trim() || null };
  });
  return { stages, rules };
}

/** 409 if a stage with candidates disappears or changes phase; the others are written down, whatever their new order. */
function keepPlaces(current: Pipeline, next: Pipeline, affected: Application[]) {
  const places = affected.flatMap((application) => {
    const stage = stageOf(current, application);
    return stage ? [{ application, stage }] : [];
  });
  for (const { stage } of places) {
    if (!next.stages.some((s) => s.id === stage.id && s.phase === stage.phase)) {
      throw new HttpError(409, `Des candidats sont à l’étape « ${stage.name} » : déplacez-les avant de la supprimer ou d’en changer le type`);
    }
  }
  places.forEach(({ application, stage }) => {
    application.stageId = stage.id;
  });
}

function myCompany() {
  const account = requireRole('RECRUITER');
  const company = recruiterCompany(account.id);
  if (!company) throw new HttpError(403, 'Rejoignez d’abord une entreprise');
  return { account, company };
}

export const mockPipelinesApi: PipelinesApi = {
  async companyDefault() {
    await delay();
    const { company } = myCompany();
    return clone(db.pipelines[company.id] ?? standardPipeline(company.id));
  },
  async saveDefault(request) {
    await delay();
    const { account, company } = myCompany();
    if (!isOwner(company, account.id)) throw new HttpError(403, 'Seul un propriétaire de l’entreprise peut changer son pipeline par défaut');
    const current = db.pipelines[company.id] ?? standardPipeline(company.id);
    const next: Pipeline = { companyId: company.id, jobId: null, source: 'COMPANY', ...build(request, current, company.members) };
    keepPlaces(current, next, db.applications.filter((a) => findJob(a.jobId).companyId === company.id && !db.pipelines[a.jobId]));
    db.pipelines[company.id] = next;
    audit('PIPELINE_UPDATED', 'Company', company.id, account.id);
    save();
    return clone(next);
  },
  async forJob(jobId) {
    await delay();
    const account = requireRole('RECRUITER', 'ADMIN');
    if (account.role === 'RECRUITER') assertOwnsJob(account.id, jobId);
    return clone(pipelineOf(jobId));
  },
  async saveForJob(jobId, request) {
    await delay();
    const { account, company } = myCompany();
    assertOwnsJob(account.id, jobId);
    const current = pipelineOf(jobId);
    const next: Pipeline = { companyId: company.id, jobId, source: 'JOB', ...build(request, current, company.members) };
    keepPlaces(current, next, db.applications.filter((a) => a.jobId === jobId));
    db.pipelines[jobId] = next;
    audit('PIPELINE_UPDATED', 'Job', jobId, account.id);
    save();
    return clone(next);
  },
  async resetJob(jobId) {
    await delay();
    const { account, company } = myCompany();
    assertOwnsJob(account.id, jobId);
    const own = db.pipelines[jobId];
    const fallback = db.pipelines[company.id] ?? standardPipeline(company.id);
    if (own) {
      keepPlaces(own, fallback, db.applications.filter((a) => a.jobId === jobId));
      delete db.pipelines[jobId];
      audit('PIPELINE_UPDATED', 'Job', jobId, account.id);
      save();
    }
    return clone(fallback);
  },
};
