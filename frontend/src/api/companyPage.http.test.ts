import { beforeEach, expect, it } from 'vitest';
import { mockHttp, sentBody } from '../test/http';
import { tokenStore } from './client';
import { httpCompaniesApi as companies } from './companies';
import { httpReviewsApi as reviews } from './reviews';

beforeEach(() => tokenStore.clear());

it('calls the endpoints of the company page', async () => {
  const calls = mockHttp();
  const site = { name: 'Siège', address: 'Rue 1', city: 'Tunis' };
  await companies.addSite('c', site);
  await companies.updateSite('c', 's', site);
  await companies.deleteSite('c', 's');
  await companies.addPhoto('c', new File(['x'], 'a.png', { type: 'image/png' }));
  await companies.reorderPhotos('c', ['b', 'a']);
  await companies.deletePhoto('c', 'a');
  expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
    'post /users/companies/c/sites',
    'put /users/companies/c/sites/s',
    'delete /users/companies/c/sites/s',
    'post /users/companies/c/photos',
    'put /users/companies/c/photos/order',
    'delete /users/companies/c/photos/a',
  ]);
  expect((calls[3].data as FormData).get('file')).toBeInstanceOf(File);
  expect(sentBody(calls[4])).toEqual({ photoIds: ['b', 'a'] });
});

it('calls the endpoints of the reviews', async () => {
  const calls = mockHttp();
  const review = { ratings: { PROCESS: 1, COMMUNICATION: 2, TRANSPARENCY: 3, WELCOME: 4 }, comment: 'Bien' };
  await reviews.post('a', review);
  await reviews.mine();
  await reviews.ofCompany('c', 1);
  await reviews.report('r', 'Insulte');
  await reviews.queue('REPORTED');
  await reviews.moderate('r', 'HIDDEN', ' Insulte ');
  await reviews.moderate('r', 'PUBLISHED', ' ');
  expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
    'post /applications/a/review',
    'get /applications/reviews/me',
    'get /applications/reviews',
    'post /applications/reviews/r/report',
    'get /applications/reviews/moderation',
    'patch /applications/reviews/r/moderation',
    'patch /applications/reviews/r/moderation',
  ]);
  expect(sentBody(calls[0])).toEqual(review);
  expect(calls[2].params).toEqual({ companyId: 'c', page: 1, size: 5 });
  expect(sentBody(calls[5])).toEqual({ status: 'HIDDEN', reason: 'Insulte' });
  expect(sentBody(calls[6])).toEqual({ status: 'PUBLISHED' });
});
