import { beforeEach, describe, expect, it } from 'vitest';
import source from '../../extension/read-offer.js?raw';

/** The function the extension runs in the page of the offer. */
const readOffer = new Function(`${source}; return readOffer();`) as () => { url: string; text: string };

const page = (body: string) => {
  document.head.innerHTML = '';
  document.body.innerHTML = body;
};

beforeEach(() => history.replaceState(null, '', '/offres/1'));

describe('browser extension (FE-TRACK-09)', () => {
  it('prefers what the page declares about the job', () => {
    const job = { '@type': 'JobPosting', title: 'Dev Java', hiringOrganization: { name: 'Vermeg' }, jobLocation: { address: { addressLocality: 'Tunis' } }, description: '<p>Des services Java.</p><p>En équipe.</p>' };
    page(`<script type="application/ld+json">{oops</script><script type="application/ld+json">${JSON.stringify({ '@graph': [{ '@type': 'WebPage' }, job] })}</script><main>Menu et publicité</main>`);
    const { url, text } = readOffer();
    expect(text).toBe('Poste : Dev Java\nEntreprise : Vermeg\nLieu : Tunis\nDes services Java.\nEn équipe.');
    expect(url).toMatch(/\/offres\/1$/);
  });

  it('reads the main content, or only the selected text', () => {
    page('<nav>Accueil</nav><main><h1>Testeur</h1><p id="offer">Nous cherchons une personne pour tester nos applications.</p></main>');
    expect(readOffer().text).toContain('Testeur');
    expect(readOffer().text).not.toContain('Accueil');
    getSelection()!.selectAllChildren(document.getElementById('offer')!);
    expect(readOffer().text).toBe('Nous cherchons une personne pour tester nos applications.');
    getSelection()!.removeAllRanges();
  });

  it('never sends more than the reader accepts', () => {
    page(`<p>${'a '.repeat(30_000)}</p>`);
    expect(readOffer().text).toHaveLength(28_000);
  });
});
