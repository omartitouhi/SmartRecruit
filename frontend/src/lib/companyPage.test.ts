import { describe, expect, it } from 'vitest';
import { companyPath, jobPath, loginPath, safeNext } from './audience';
import { AA, accessibleBrand, brandProps, contrast, DARK_SURFACE, LIGHT_SURFACE } from './brandColor';
import { companyPageIssues, hostOf, siteIssues, videoEmbedUrl } from './companyPage';

describe('brand colour (FE-COMP-11)', () => {
  it('keeps a readable colour and adjusts a pale one until every use reaches AA', () => {
    expect(accessibleBrand('#0b6e4f').fill).toBe('#0b6e4f');
    for (const color of ['#ffff00', '#f2a900', '#ffffff', '#000000', '#1a73e8', '#ff0066', '#777777']) {
      const brand = accessibleBrand(color);
      expect(contrast(brand.fill, '#ffffff')).toBeGreaterThanOrEqual(AA);
      expect(contrast(brand.fillHover, '#ffffff')).toBeGreaterThanOrEqual(AA);
      expect(contrast(brand.inkLight, LIGHT_SURFACE)).toBeGreaterThanOrEqual(AA);
      expect(contrast(brand.inkDark, DARK_SURFACE)).toBeGreaterThanOrEqual(AA);
    }
  });

  it('measures the WCAG ratio', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrast('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
  });

  it('leaves the page alone without a valid colour', () => {
    expect(brandProps(null)).toEqual({ className: '' });
    expect(brandProps('red')).toEqual({ className: '' });
    // Not « brand »: that class is the logo of the header.
    expect(brandProps('#0b6e4f')).toMatchObject({ className: ' branded', style: { '--brand-fill': '#0b6e4f' } });
  });
});

describe('company page rules', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://www.youtube.com/watch?list=x&v=dQw4w9WgXcQ&t=3', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'],
    ['https://vimeo.com/76979871', 'https://player.vimeo.com/video/76979871?dnt=1'],
    ['https://youtube.com.evil.tn/watch?v=dQw4w9WgXcQ', null],
    ['http://youtu.be/dQw4w9WgXcQ', null],
    ['https://dailymotion.com/video/x1', null],
    [null, null],
  ])('embeds %s as %s', (url, embed) => expect(videoEmbedUrl(url)).toBe(embed));

  it('names each invalid field like the API', () => {
    const found = companyPageIssues(
      {
        tagline: 'x'.repeat(151),
        brandColor: '#12',
        foundedYear: 2031,
        website: 'http://x.tn',
        socialLinks: { linkedin: 'linkedin.com/x', github: 'https://github.com/x' },
        videoUrl: 'https://x.tn/v.mp4',
        values: Array.from({ length: 11 }, (_, i) => `v${i}`),
        technologies: ['x'.repeat(61)],
        testimonials: [{ name: '', jobTitle: 'Dev', text: 'x'.repeat(601) }],
      },
      2030,
    );
    expect(Object.keys(found).sort()).toEqual(
      ['brandColor', 'foundedYear', 'socialLinks.linkedin', 'tagline', 'technologies', 'testimonials[0].name', 'testimonials[0].text', 'values', 'videoUrl', 'website'],
    );
    expect(companyPageIssues({ foundedYear: 2030, size: '1000+', website: 'https://x.tn' }, 2030)).toEqual({});
  });

  it('checks a site and shortens an address', () => {
    expect(Object.keys(siteIssues({ name: ' ', address: '', city: 'x'.repeat(101) }))).toEqual(['name', 'address', 'city']);
    expect(hostOf('https://www.acme.tn/a')).toBe('acme.tn');
    expect(hostOf('pas une adresse')).toBe('pas une adresse');
  });
});

describe('shared links (FE-JOB-06)', () => {
  it('builds the paths and only comes back to an internal page', () => {
    expect(jobPath('1')).toBe('/jobs/1');
    expect(companyPath('1', 'candidate')).toBe('/candidate/companies/1');
    expect(loginPath('/jobs/1')).toBe('/login?next=%2Fjobs%2F1');
    expect(safeNext('/jobs/1')).toBe('/jobs/1');
    for (const bad of [null, '', 'https://evil.tn', '//evil.tn', '/\\evil.tn']) expect(safeNext(bad)).toBeNull();
  });
});
