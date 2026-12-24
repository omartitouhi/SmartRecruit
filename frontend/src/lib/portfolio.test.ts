import { describe, expect, it } from 'vitest';
import { portfolioIssues } from './portfolio';

const base = { slug: 'amira-ben-ali', published: true, githubUrl: null, linkedinUrl: null, websiteUrl: null, projects: [], sections: [] };

describe('portfolioIssues (BE-USER-07)', () => {
  it('accepts a complete portfolio', () => {
    const project = { title: 'API', description: null, url: null, technologies: [] };
    expect(portfolioIssues({ ...base, githubUrl: 'https://github.com/amira', projects: [project] })).toEqual({});
  });

  it('refuses bad addresses and untitled projects', () => {
    const project = { title: ' ', description: null, url: 'http://demo.tn', technologies: [] };
    const issues = portfolioIssues({ ...base, slug: 'Amira--', websiteUrl: 'javascript:alert(1)', projects: [project] });
    expect(Object.keys(issues).sort()).toEqual(['projects[0].title', 'projects[0].url', 'slug', 'websiteUrl']);
  });
});
