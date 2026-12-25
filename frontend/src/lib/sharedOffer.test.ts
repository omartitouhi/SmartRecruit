import { beforeEach, expect, it } from 'vitest';
import { catchSharedOffer, forgetSharedOffer, sharedOffer } from './sharedOffer';

const open = (hash: string) => {
  history.replaceState(null, '', `/candidate/tracker/new${hash}`);
  catchSharedOffer();
};
const link = (offer: unknown) => `#offre=${encodeURIComponent(JSON.stringify(offer))}`;

beforeEach(() => sessionStorage.clear());

it('keeps the offer of the extension for the tab, out of the address', () => {
  open(link({ url: 'https://jobs.example.com/1', text: 'Développeur Java à 100 %' }));
  expect(location.hash).toBe('');
  expect(sharedOffer()).toEqual({ url: 'https://jobs.example.com/1', text: 'Développeur Java à 100 %' });
  forgetSharedOffer();
  expect(sharedOffer()).toBeNull();
});

it('ignores a damaged link and a dangerous address', () => {
  for (const hash of ['#offre=%', '#offre=null', link({ url: 'https://a.tn' }), '#autre']) {
    open(hash);
    expect(sharedOffer()).toBeNull();
  }
  open(link({ url: 'javascript:alert(1)', text: 'Offre' }));
  expect(sharedOffer()?.url).toBe('');
});
