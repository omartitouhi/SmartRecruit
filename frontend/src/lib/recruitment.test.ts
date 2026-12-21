import { describe, expect, it } from 'vitest';
import type { RecruitmentStage, RecruitmentStep } from '../types';
import { currentStep, defaultStage, editableSteps, isClosed } from './recruitment';

const steps = (...stages: RecruitmentStage[]): RecruitmentStep[] => stages.map((stage, i) => ({ name: `É${i + 1}`, duration: null, stage }));

describe('recruitment steps (FE-JOB-22)', () => {
  it('gives each position its default stage', () => {
    expect([0, 1, 2, 3].map((i) => defaultStage(i, 4))).toEqual(['IN_REVIEW', 'INTERVIEW', 'INTERVIEW', 'ACCEPTED']);
    expect(defaultStage(0, 1)).toBe('IN_REVIEW');
  });

  it('is on the first step of the application status', () => {
    const list = steps('IN_REVIEW', 'INTERVIEW', 'INTERVIEW', 'ACCEPTED');
    expect(currentStep(list, 'IN_REVIEW')).toBe(0);
    expect(currentStep(list, 'INTERVIEW')).toBe(1);
    expect(currentStep(list, 'ACCEPTED')).toBe(3);
  });

  it('has no current step before the review, nor once closed', () => {
    const list = steps('IN_REVIEW', 'ACCEPTED');
    for (const status of ['RECEIVED', 'REJECTED', 'WITHDRAWN'] as const) expect(currentStep(list, status)).toBeNull();
    expect(isClosed('REJECTED')).toBe(true);
    expect(isClosed('RECEIVED')).toBe(false);
  });

  it('falls back on the last step of an earlier stage', () => {
    expect(currentStep(steps('IN_REVIEW', 'IN_REVIEW', 'ACCEPTED'), 'INTERVIEW')).toBe(1);
    expect(currentStep(steps('IN_REVIEW', 'INTERVIEW'), 'ACCEPTED')).toBe(1);
    expect(currentStep(steps('INTERVIEW', 'ACCEPTED'), 'IN_REVIEW')).toBeNull();
  });

  it('keeps the stages implicit in the form only when they follow the positions', () => {
    expect(editableSteps(steps('IN_REVIEW', 'ACCEPTED'))).toEqual([{ name: 'É1', duration: null }, { name: 'É2', duration: null }]);
    expect(editableSteps(steps('IN_REVIEW', 'INTERVIEW')).map((s) => s.stage)).toEqual(['IN_REVIEW', 'INTERVIEW']);
    expect(editableSteps(undefined)).toEqual([]);
  });
});
