import { describe, expect, it } from 'vitest';
import {
  canGo,
  destinations,
  fromAnnounced,
  mainMoves,
  newStage,
  nextPlace,
  placeOf,
  placesOf,
  stageErrors,
  standardPipeline,
  toDraft,
  toRequest,
} from './pipeline';
import type { Pipeline, PipelineStage } from '../types';

const stage = (id: string, phase: PipelineStage['phase'], name = id): PipelineStage => ({ id, name, phase, criteria: [], interviewers: [] });
const pipeline: Pipeline = {
  companyId: 'c',
  jobId: 'j',
  source: 'JOB',
  stages: [stage('tri', 'IN_REVIEW'), stage('test', 'IN_REVIEW'), stage('tech', 'INTERVIEW'), stage('boss', 'INTERVIEW')],
  rules: [{ trigger: 'TEST_PASSED', targetStageId: 'tech', message: 'Bravo {prenom}' }],
};
const standard = placesOf(standardPipeline());
const places = placesOf(pipeline);
const ids = (list: { id: string }[]) => list.map((p) => p.id);

describe('places of an application', () => {
  it('keeps the five statuses for a company without its own stages', () => {
    expect(ids(standard)).toEqual(['RECEIVED', 'IN_REVIEW', 'INTERVIEW', 'ACCEPTED', 'REJECTED']);
    expect(ids(mainMoves(standard, { status: 'RECEIVED' }))).toEqual(['IN_REVIEW', 'REJECTED']);
    expect(ids(mainMoves(standard, { status: 'INTERVIEW' }))).toEqual(['ACCEPTED', 'REJECTED']);
    expect(mainMoves(standard, { status: 'ACCEPTED' })).toEqual([]);
  });

  it('puts an application without a known stage in the first one of its status', () => {
    expect(placeOf(places, { status: 'IN_REVIEW', stageId: null })?.id).toBe('tri');
    expect(placeOf(places, { status: 'INTERVIEW', stageId: 'gone' })?.id).toBe('tech');
    expect(placeOf(places, { status: 'INTERVIEW', stageId: 'boss' })?.id).toBe('boss');
    expect(placeOf(places, { status: 'WITHDRAWN' })).toBeUndefined();
  });

  it('moves freely within a status, forward only between two of them, never to a withdrawal', () => {
    expect(ids(destinations(places, { status: 'INTERVIEW', stageId: 'boss' }))).toEqual(['tech', 'ACCEPTED', 'REJECTED']);
    expect(ids(destinations(places, { status: 'IN_REVIEW', stageId: 'test' }))).toEqual(['tri', 'tech', 'boss', 'REJECTED']);
    expect(canGo(places, { status: 'REJECTED' }, places[1])).toBe(false);
    expect(nextPlace(places, { status: 'IN_REVIEW', stageId: 'test' })?.id).toBe('tech');
    expect(nextPlace(places, { status: 'INTERVIEW', stageId: 'boss' })?.id).toBe('ACCEPTED');
  });
});

describe('pipeline form', () => {
  it('keeps the ids, and points each rule at the position of its stage', () => {
    const draft = toDraft(pipeline);
    draft.stages = [draft.stages[1], draft.stages[0], ...draft.stages.slice(2)];
    const request = toRequest(draft);
    expect(request.stages.map((s) => s.id)).toEqual(['test', 'tri', 'tech', 'boss']);
    expect(request.rules).toEqual([{ trigger: 'TEST_PASSED', targetStage: 2, message: 'Bravo {prenom}' }]);
  });

  it('drops a rule whose stage was removed', () => {
    const draft = toDraft(pipeline);
    draft.stages = draft.stages.filter((s) => s.id !== 'tech');
    expect(toRequest(draft).rules).toEqual([]);
  });

  it('reports the stages without a name or with the name of another one', () => {
    const stages = [newStage('IN_REVIEW', { name: 'Tri' }), newStage('INTERVIEW', { name: ' tri ' }), newStage('INTERVIEW')];
    expect(Object.keys(stageErrors(stages)).map(Number)).toEqual([stages[1].key, stages[2].key]);
  });

  it('takes over the steps announced by the offer without losing the stages that hold candidates', () => {
    const steps = [
      { name: 'Échange RH', duration: null, stage: 'INTERVIEW' as const },
      { name: 'Test métier', duration: null, stage: 'INTERVIEW' as const },
      { name: 'Direction', duration: null, stage: 'INTERVIEW' as const },
    ];
    const next = fromAnnounced(steps, toDraft(pipeline).stages);
    expect(next.map((s) => [s.id, s.name])).toEqual([
      ['tri', 'tri'],
      ['test', 'test'],
      ['tech', 'Échange RH'],
      ['boss', 'Test métier'],
      [undefined, 'Direction'],
    ]);
  });
});
