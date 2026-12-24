import { jobAssistantApi } from '../api/jobAssistant';
import type { FieldBias } from '../components/domain/BiasWarnings';

/** Textes d'une offre relus avant publication (FE-JOB-10). */
export const OFFER_TEXTS = [
  { key: 'title', label: 'Intitulé' },
  { key: 'missions', label: 'Missions' },
  { key: 'profile', label: 'Profil recherché' },
  { key: 'offer', label: 'Ce que nous offrons' },
] as const;

export type OfferTexts = Partial<Record<(typeof OFFER_TEXTS)[number]['key'], string | null>>;

/** Passages à risque de tous les textes remplis. */
export async function findOfferBias(texts: OfferTexts): Promise<FieldBias[]> {
  const found = await Promise.all(
    OFFER_TEXTS.map(async ({ key, label }) => {
      const text = texts[key];
      return text?.trim() ? (await jobAssistantApi.bias(text)).map((finding) => ({ label, text, finding })) : [];
    }),
  );
  return found.flat();
}
