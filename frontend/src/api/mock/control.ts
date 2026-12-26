import { HttpError } from '../../lib/errors';
import type { Announcement, AiUsageFigures, ControlApi, FeatureKey, FeatureState } from '../control';
import { audit, clone, db, delay, now, requireRole, save, uuid, viewer } from './store';

const KEYS: FeatureKey[] = [
  'ai-recommendation', 'ai-skill-gap', 'ai-career-path', 'ai-practice', 'ai-assistant', 'ai-tracker',
  'ai-copilot', 'ai-offer-writing', 'cv-import', 'campaigns', 'mentoring', 'events',
];
const MAX_ANNOUNCEMENTS = 20;

const announcements = () => (db.announcements ??= []);
const switches = () => (db.featureSwitches ??= {});
const stateOf = (key: FeatureKey): FeatureState => ({ key, enabled: switches()[key]?.enabled ?? null, updatedAt: switches()[key]?.updatedAt ?? null });

/** Ce que la gateway répondrait à GET /flags. */
export const mockFlags = (): Record<string, boolean> => Object.fromEntries(Object.entries(switches()).map(([key, s]) => [key, s.enabled]));

const sum = (rows: AiUsageFigures[]): AiUsageFigures =>
  rows.reduce(
    (total, r) => ({
      calls: total.calls + r.calls,
      failures: total.failures + r.failures,
      prompt_tokens: total.prompt_tokens + r.prompt_tokens,
      completion_tokens: total.completion_tokens + r.completion_tokens,
      cost: total.cost + r.cost,
    }),
    { calls: 0, failures: 0, prompt_tokens: 0, completion_tokens: 0, cost: 0 },
  );

export const mockControlApi: ControlApi = {
  async features() {
    await delay();
    requireRole('ADMIN');
    return KEYS.map(stateOf);
  },
  async switchFeature(key, enabled) {
    await delay();
    const admin = requireRole('ADMIN');
    if (!KEYS.includes(key)) throw new HttpError(404, 'Fonctionnalité inconnue');
    switches()[key] = { enabled, updatedAt: now() };
    audit(enabled ? 'FEATURE_ENABLED' : 'FEATURE_DISABLED', `FEATURE_${key.toUpperCase().replaceAll('-', '_')}`, null, admin.id);
    save();
    return stateOf(key);
  },
  async currentAnnouncements() {
    await delay(100);
    const role = viewer()?.role;
    const at = now();
    return clone(
      announcements()
        .filter((a) => a.startsAt <= at && (!a.endsAt || a.endsAt > at) && (a.audience === 'ALL' || a.audience === role || role === 'ADMIN'))
        .map(({ id, message, tone }) => ({ id, message, tone })),
    );
  },
  async announcements() {
    await delay();
    requireRole('ADMIN');
    return clone(announcements().toSorted((a, b) => b.startsAt.localeCompare(a.startsAt)));
  },
  async announce({ message, tone, audience, startsAt, endsAt }) {
    await delay();
    const admin = requireRole('ADMIN');
    if (!message.trim() || message.length > 300) throw new HttpError(400, 'Message de 1 à 300 caractères.');
    const start = startsAt && startsAt > now() ? startsAt : now();
    if (endsAt && endsAt <= start) throw new HttpError(400, 'La fin doit venir après le début');
    if (announcements().length >= MAX_ANNOUNCEMENTS) throw new HttpError(409, `${MAX_ANNOUNCEMENTS} annonces au plus : supprimez les anciennes`);
    const created: Announcement = { id: uuid(), message: message.trim(), tone, audience, startsAt: start, endsAt };
    announcements().push(created);
    audit('ANNOUNCEMENT_PUBLISHED', 'ANNOUNCEMENT', created.id, admin.id);
    save();
    return clone(created);
  },
  async removeAnnouncement(id) {
    await delay();
    const admin = requireRole('ADMIN');
    if (!announcements().some((a) => a.id === id)) throw new HttpError(404, 'Annonce introuvable');
    db.announcements = announcements().filter((a) => a.id !== id);
    audit('ANNOUNCEMENT_REMOVED', 'ANNOUNCEMENT', id, admin.id);
    save();
  },
  async aiUsage(from, to) {
    await delay();
    requireRole('ADMIN');
    const rows = (db.aiUsage ?? []).filter((r) => r.day >= from && r.day <= to);
    const by = <K extends 'day' | 'feature'>(key: K) =>
      [...new Set(rows.map((r) => r[key]))].map((value) => ({ [key]: value, ...sum(rows.filter((r) => r[key] === value)) }) as { [P in K]: (typeof rows)[number][P] } & AiUsageFigures);
    return {
      llm: true,
      model: 'anthropic/claude-haiku-5.5',
      total: sum(rows),
      days: by('day').sort((a, b) => a.day.localeCompare(b.day)),
      features: by('feature').sort((a, b) => b.cost - a.cost),
    };
  },
};
