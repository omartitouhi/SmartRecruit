import { describe, expect, it } from 'vitest';
import { makeProfile } from '../test/fixtures';
import { profileCompleteness } from './completeness';
import { centered, clampCrop } from './crop';
import { EMPTY_PREFERENCES } from './preferences';
import { isExpired, isHttpsLink } from './profile';

describe('profile rules', () => {
  it('expires a certification the day after its last day', () => {
    expect(isExpired('2026-01-01', '2026-01-01')).toBe(false);
    expect(isExpired('2026-01-01', '2026-01-02')).toBe(true);
    expect(isExpired(null)).toBe(false);
  });

  it('only accepts https links', () => {
    expect(isHttpsLink('https://a.tn/?x=1&y=2')).toBe(true);
    for (const url of ['http://a.tn', 'javascript:alert(1)', 'https://', 'https://a b']) expect(isHttpsLink(url)).toBe(false);
  });

  it('reaches 100 % once every section is filled', () => {
    const skill = { level: null, years: null };
    const full = makeProfile({
      cvUrl: '/cv',
      skills: [{ name: 'a', ...skill }, { name: 'b', ...skill }, { name: 'c', ...skill }],
      experiences: [{ title: 't', company: 'c', startDate: '2020-01', endDate: null, description: '' }],
      education: [{ degree: 'd', institution: 'i', year: 2020 }],
      preferences: { ...EMPTY_PREFERENCES, availability: 'OPEN' },
      headline: 'h',
      about: 'a',
      photoUrl: '/p',
      softSkills: ['s'],
    });
    expect(profileCompleteness(full)).toEqual({ percent: 100, actions: [] });
    expect(profileCompleteness(makeProfile({ languages: [], skills: [] })).percent).toBe(0);
  });

  it('keeps the crop inside the picture', () => {
    const image = { width: 1000, height: 600 };
    expect(centered(image)).toEqual({ x: 500, y: 300, zoom: 1 });
    expect(clampCrop(image, { x: -50, y: 900, zoom: 2 })).toEqual({ x: 150, y: 450, zoom: 2 });
    expect(clampCrop(image, { x: 500, y: 300, zoom: 99 }).zoom).toBe(4);
  });
});
