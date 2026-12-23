import { beforeEach, describe, expect, it } from 'vitest';
import { EMAIL, loginAs, loginAsNew, resetDb, statusOf } from '../../test/mockDb';
import { MAX_PHOTOS, MAX_SITES } from '../../lib/companyPage';
import { mockCompaniesApi as companies } from './companies';
import { db } from './store';

const acme = { name: 'Acme', sector: 'Logiciel', description: 'Éditeur de logiciels.' };
const seededInvitation = () => db.invitations[0];

beforeEach(resetDb);

describe('mock company creation and reads', () => {
  it('creates the company with the caller as first member', async () => {
    const recruiter = loginAsNew('RECRUITER');
    const created = await companies.create(acme);
    expect(created).toMatchObject({ name: 'Acme', logoUrl: null, members: [recruiter.id] });
    expect(await companies.getMine()).toEqual(created);
  });

  it('answers 409 when the recruiter already has a company, 403 to other roles', async () => {
    loginAs(EMAIL.recruiter);
    expect(await statusOf(companies.create(acme))).toBe(409);
    loginAs(EMAIL.candidate);
    expect(await statusOf(companies.create(acme))).toBe(403);
  });

  it('validates the fields: name, sector, description length and logo scheme', async () => {
    loginAsNew('RECRUITER');
    expect(await statusOf(companies.create({ ...acme, name: '' }))).toBe(400);
    expect(await statusOf(companies.create({ ...acme, sector: ' ' }))).toBe(400);
    expect(await statusOf(companies.create({ ...acme, name: 'x'.repeat(151) }))).toBe(400);
    expect(await statusOf(companies.create({ ...acme, description: 'x'.repeat(5001) }))).toBe(400);
    expect(await statusOf(companies.create({ ...acme, logoUrl: 'ftp://x/logo.png' }))).toBe(400);
    expect((await companies.create({ ...acme, logoUrl: 'https://x.tn/logo.png' })).logoUrl).toBe('https://x.tn/logo.png');
  });

  it('answers 404 for getMine without a company', async () => {
    loginAsNew('RECRUITER');
    expect(await statusOf(companies.getMine())).toBe(404);
  });

  it('shows any signed-in user the public view, without members', async () => {
    const id = db.companies[0].id;
    loginAs(EMAIL.candidate);
    const view = await companies.get(id);
    expect(view.name).toBe(db.companies[0].name);
    expect(view).not.toHaveProperty('members');
    expect(await statusOf(companies.get('00000000-0000-0000-0000-000000000000'))).toBe(404);
  });
});

describe('mock company update', () => {
  it('merges the patch and keeps the other fields', async () => {
    loginAs(EMAIL.recruiter);
    const mine = await companies.getMine();
    const updated = await companies.update(mine.id, { description: 'Nouvelle présentation.' });
    expect(updated).toMatchObject({ name: mine.name, sector: mine.sector, description: 'Nouvelle présentation.' });
  });

  it('cleans the benefits and checks the banner like the logo (BE-COMP-14)', async () => {
    loginAs(EMAIL.recruiter);
    const { id } = await companies.getMine();
    const updated = await companies.update(id, { benefits: [' Mutuelle ', 'mutuelle', '', 'Crèche'], bannerUrl: 'https://x.tn/b.png' });
    expect(updated).toMatchObject({ benefits: ['Mutuelle', 'Crèche'], bannerUrl: 'https://x.tn/b.png' });
    expect((await companies.update(id, { bannerUrl: '' })).bannerUrl).toBeNull();
    expect(await statusOf(companies.update(id, { bannerUrl: 'javascript:alert(1)' }))).toBe(400);
    expect(await statusOf(companies.update(id, { benefits: ['x'.repeat(61)] }))).toBe(400);
    expect(await statusOf(companies.update(id, { benefits: Array.from({ length: 21 }, (_, i) => `b${i}`) }))).toBe(400);
  });

  it('answers 403 to a non-member, 404 for an unknown company, 400 for a bad value', async () => {
    const fret = db.companies[0];
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(companies.update(fret.id, { name: 'Hack' }))).toBe(403);
    expect(await statusOf(companies.update('00000000-0000-0000-0000-000000000000', { name: 'x' }))).toBe(404);
    loginAs(EMAIL.recruiter);
    expect(await statusOf(companies.update(fret.id, { name: '' }))).toBe(400);
  });
});

describe('mock invitations', () => {
  it('creates a PENDING invitation valid for 7 days, without exposing the token', async () => {
    loginAs(EMAIL.recruiter);
    const company = await companies.getMine();
    const created = await companies.invite(company.id, 'colleague@demo.tn');
    expect(created.status).toBe('PENDING');
    expect(created).not.toHaveProperty('token');
    const days = (new Date(created.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);
    expect((await companies.invitations(company.id)).map((i) => i.email)).toContain('colleague@demo.tn');
  });

  it('answers 409 for a duplicate PENDING invitation, 400 for a bad email, 403 to a non-member', async () => {
    loginAs(EMAIL.recruiter);
    const company = await companies.getMine();
    expect(await statusOf(companies.invite(company.id, seededInvitation().email.toUpperCase()))).toBe(409);
    expect(await statusOf(companies.invite(company.id, 'not-an-email'))).toBe(400);
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(companies.invite(company.id, 'x@demo.tn'))).toBe(403);
    expect(await statusOf(companies.invitations(company.id))).toBe(403);
  });

  it('reports an invitation as EXPIRED once past its date and allows inviting again', async () => {
    loginAs(EMAIL.recruiter);
    const company = await companies.getMine();
    seededInvitation().expiresAt = new Date(Date.now() - 1000).toISOString();
    const list = await companies.invitations(company.id);
    expect(list.find((i) => i.id === seededInvitation().id)?.status).toBe('EXPIRED');
    expect((await companies.invite(company.id, seededInvitation().email)).status).toBe('PENDING');
  });

  it('attaches the caller to the company on accept, then answers 410 when the token is used again', async () => {
    const newcomer = loginAsNew('RECRUITER');
    const company = await companies.acceptInvitation(seededInvitation().token);
    expect(company.members).toContain(newcomer.id);
    expect(seededInvitation().status).toBe('ACCEPTED');
    expect(await statusOf(companies.acceptInvitation(seededInvitation().token))).toBe(410);
  });

  it('answers 400 for an unknown token, 410 for an expired one, 409 when already in a company', async () => {
    loginAsNew('RECRUITER');
    expect(await statusOf(companies.acceptInvitation('nope'))).toBe(400);
    seededInvitation().expiresAt = new Date(Date.now() - 1000).toISOString();
    expect(await statusOf(companies.acceptInvitation(seededInvitation().token))).toBe(410);
    seededInvitation().expiresAt = new Date(Date.now() + 86_400_000).toISOString();
    loginAs(EMAIL.otherRecruiter);
    expect(await statusOf(companies.acceptInvitation(seededInvitation().token))).toBe(409);
  });

  it('is reserved to recruiters', async () => {
    loginAs(EMAIL.candidate);
    expect(await statusOf(companies.acceptInvitation(seededInvitation().token))).toBe(403);
  });
});

describe('mock team (BE-COMP-04)', () => {
  const join = async () => {
    const newcomer = loginAsNew('RECRUITER');
    const company = await companies.acceptInvitation(seededInvitation().token);
    return { newcomer, id: company.id };
  };

  it('makes a newcomer a member, whom an owner may promote', async () => {
    const { newcomer, id } = await join();
    expect(await statusOf(companies.changeRole(id, newcomer.id, 'OWNER'))).toBe(403);
    expect(await statusOf(companies.update(id, { name: 'Pris', jobApprovalRequired: true }))).toBe(403);
    const owner = loginAs(EMAIL.recruiter);
    // The refused patch changed nothing.
    expect((await companies.getMine()).name).toBe('Carthage Fret');
    expect((await companies.update(id, { jobApprovalRequired: true })).jobApprovalRequired).toBe(true);
    expect((await companies.changeRole(id, newcomer.id, 'OWNER')).owners).toEqual([owner.id, newcomer.id]);
    expect((await companies.changeRole(id, owner.id, 'MEMBER')).owners).toEqual([newcomer.id]);
  });

  it('always keeps an owner (409) and answers 404 for someone else', async () => {
    const { newcomer, id } = await join();
    const owner = loginAs(EMAIL.recruiter);
    expect(await statusOf(companies.changeRole(id, owner.id, 'MEMBER'))).toBe(409);
    expect(await statusOf(companies.removeMember(id, owner.id))).toBe(409);
    expect(await statusOf(companies.removeMember(id, 'nope'))).toBe(404);
    await companies.removeMember(id, newcomer.id);
    expect((await companies.getMine()).members).toEqual([owner.id]);
  });

  it('names the owners of a company created before the roles', async () => {
    const owner = loginAs(EMAIL.recruiter);
    const { id } = await companies.getMine();
    const company = db.companies.find((c) => c.id === id)!;
    company.members.push('older');
    delete company.owners;
    await companies.removeMember(id, 'older');
    expect(company.owners).toEqual([owner.id]);
  });

  it('writes the invited address in lower case and answers 410 once the company is gone', async () => {
    loginAs(EMAIL.recruiter);
    const { id } = await companies.getMine();
    expect((await companies.invite(id, ' New.Colleague@Demo.TN ')).email).toBe('new.colleague@demo.tn');
    db.companies = db.companies.filter((c) => c.id !== id);
    loginAsNew('RECRUITER');
    expect(await statusOf(companies.acceptInvitation(seededInvitation().token))).toBe(410);
  });
});

describe('mock company page', () => {
  const fretId = async () => {
    loginAs(EMAIL.recruiter);
    return (await companies.getMine()).id;
  };

  it('cleans every field of the page and clears the blank ones', async () => {
    const id = await fretId();
    const updated = await companies.update(id, {
      logoUrl: '',
      tagline: '  ',
      website: 'https://fret.tn',
      brandColor: '#ABCDEF',
      size: null,
      foundedYear: null,
      socialLinks: { linkedin: '', github: 'https://github.com/fret' },
      values: [' Clarté ', 'clarté'],
      testimonials: [],
      technologies: ['java', 'Fortran'],
    });
    expect(updated).toMatchObject({
      logoUrl: null,
      tagline: null,
      website: 'https://fret.tn',
      brandColor: '#abcdef',
      size: null,
      foundedYear: null,
      socialLinks: { github: 'https://github.com/fret' },
      values: ['Clarté'],
      testimonials: [],
      technologies: ['Java', 'Fortran'],
    });
    expect((await companies.update(id, { brandColor: '' })).brandColor).toBeNull();
  });

  it('manages the sites, keeping one that a published offer uses (BE-COMP-13)', async () => {
    const id = await fretId();
    const site = await companies.addSite(id, { name: ' Sfax ', address: ' Port ', city: ' Sfax ' });
    expect(site).toMatchObject({ name: 'Sfax', address: 'Port', city: 'Sfax' });
    expect(await companies.updateSite(id, site.id, { name: 'Sfax 2', address: 'Port', city: 'Sfax' })).toMatchObject({ id: site.id, name: 'Sfax 2' });
    await companies.deleteSite(id, site.id);
    expect(await statusOf(companies.deleteSite(id, site.id))).toBe(404);
    expect(await statusOf(companies.updateSite(id, site.id, { name: 'a', address: 'b', city: 'c' }))).toBe(404);
    expect(await statusOf(companies.addSite(id, { name: '', address: 'b', city: 'c' }))).toBe(400);
    expect(await statusOf(companies.deleteSite(id, db.jobs[0].siteId!))).toBe(409);
    for (let i = (await companies.getMine()).sites!.length; i < MAX_SITES; i++) await companies.addSite(id, { name: `s${i}`, address: 'b', city: 'c' });
    expect(await statusOf(companies.addSite(id, { name: 'De trop', address: 'b', city: 'c' }))).toBe(409);
  });

  it('adds, orders and removes photos (BE-COMP-15)', async () => {
    const id = await fretId();
    const file = new File(['x'], 'p.png', { type: 'image/png' });
    const photos = await companies.addPhoto(id, file);
    expect(photos.at(-1)!.url).toMatch(/^data:image\/png/);
    const order = photos.map((p) => p.id).reverse();
    expect((await companies.reorderPhotos(id, order)).map((p) => p.id)).toEqual(order);
    expect(await statusOf(companies.reorderPhotos(id, order.slice(1)))).toBe(400);
    expect(await statusOf(companies.reorderPhotos(id, order.map(() => order[0])))).toBe(400);
    await companies.deletePhoto(id, order[0]);
    expect(await statusOf(companies.deletePhoto(id, order[0]))).toBe(404);
  });

  it('refuses a photo that is too heavy (413), of another type (400) or an 11th one (409)', async () => {
    const id = await fretId();
    const png = (size: number) => new File([new Uint8Array(size)], 'p.png', { type: 'image/png' });
    expect(await statusOf(companies.addPhoto(id, png(2 * 1024 * 1024 + 1)))).toBe(413);
    expect(await statusOf(companies.addPhoto(id, new File(['x'], 'p.gif', { type: 'image/gif' })))).toBe(400);
    while ((await companies.getMine()).photos!.length < MAX_PHOTOS) await companies.addPhoto(id, png(1));
    expect(await statusOf(companies.addPhoto(id, png(1)))).toBe(409);
  });

  it('accepts a company created with the minimum, then its first site and photo', async () => {
    loginAsNew('RECRUITER');
    const { id } = await companies.create({ name: 'Neuf', sector: 'IT' } as never);
    Object.assign(db.companies.find((c) => c.id === id)!, { sites: undefined, photos: undefined });
    expect(await companies.reorderPhotos(id, [])).toEqual([]);
    expect(await companies.addPhoto(id, new File(['x'], 'p.png', { type: 'image/png' }))).toHaveLength(1);
    await companies.addSite(id, { name: 'a', address: 'b', city: 'c' });
    expect((await companies.getMine()).sites).toHaveLength(1);
  });
});
