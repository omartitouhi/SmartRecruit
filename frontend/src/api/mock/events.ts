import { HttpError } from '../../lib/errors';
import type { RecruitmentEvent, RecruitmentEventInput } from '../../types';
import type { EventsApi } from '../events';
import type { MockEvent } from './seed';
import { clone, db, delay, findProfile, hiddenFromCompany, now, recruiterCompany, requireRole, save, uuid } from './store';

function myCompany() {
  const company = recruiterCompany(requireRole('RECRUITER').id);
  if (!company) throw new HttpError(403, 'Rejoignez d’abord une entreprise.');
  return company;
}

/** The first `capacity` registrations have a seat, the others wait: a seat given up moves everyone up. */
const place = (event: MockEvent, index: number) => (index < event.capacity ? 'REGISTERED' : 'WAITING');

function view(event: MockEvent, candidateId?: string): RecruitmentEvent {
  const { registrations, onlineUrl, ...rest } = event;
  const index = registrations.findIndex((r) => r.candidateId === candidateId);
  const myPlace = index < 0 ? null : place(event, index);
  return clone({
    ...rest,
    online: onlineUrl !== null,
    onlineUrl: !candidateId || myPlace === 'REGISTERED' ? onlineUrl : null,
    registered: Math.min(registrations.length, event.capacity),
    waiting: Math.max(0, registrations.length - event.capacity),
    myPlace,
  });
}

function find(id: string) {
  const event = db.events.find((e) => e.id === id);
  if (!event) throw new HttpError(404, 'Événement introuvable.');
  return event;
}

function owned(id: string) {
  const company = myCompany();
  const event = find(id);
  if (event.companyId !== company.id) throw new HttpError(404, 'Événement introuvable.');
  return event;
}

function assertOpen(event: MockEvent) {
  if (event.cancelled || event.startsAt <= now()) throw new HttpError(409, 'Cet événement est annulé ou déjà passé.');
}

/** Field rules of EventRequest in application-service. */
function checked(input: RecruitmentEventInput): RecruitmentEventInput {
  const event = { ...clone(input), title: input.title.trim(), location: input.location?.trim() || null, onlineUrl: input.onlineUrl?.trim() || null };
  const e: Record<string, string> = {};
  if (!event.title || event.title.length > 150) e.title = 'Le titre est obligatoire (150 caractères maximum)';
  if (!(Date.parse(event.startsAt) > Date.now())) e.startsAt = 'La date doit être dans le futur';
  if (event.onlineUrl && !/^https:\/\/\S+$/.test(event.onlineUrl)) e.onlineUrl = 'Le lien doit commencer par https://';
  if (!Number.isInteger(event.capacity) || event.capacity < 1 || event.capacity > 5000) e.capacity = 'Entre 1 et 5000 places';
  if (Object.keys(e).length) throw new HttpError(400, 'Requête invalide', e);
  if (!event.location && !event.onlineUrl) throw new HttpError(400, 'Indiquez un lieu ou un lien de visioconférence.');
  return event;
}

export const mockEventsApi: EventsApi = {
  async upcoming() {
    await delay();
    const { id } = requireRole('CANDIDATE');
    return db.events
      .filter((e) => !e.cancelled && e.startsAt > now())
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
      .map((e) => view(e, id));
  },
  async register(id) {
    await delay();
    const account = requireRole('CANDIDATE');
    const event = find(id);
    assertOpen(event);
    if (!event.registrations.some((r) => r.candidateId === account.id)) event.registrations.push({ candidateId: account.id, registeredAt: now() });
    save();
    return view(event, account.id);
  },
  async unregister(id) {
    await delay();
    const account = requireRole('CANDIDATE');
    const event = find(id);
    event.registrations = event.registrations.filter((r) => r.candidateId !== account.id);
    save();
    return view(event, account.id);
  },
  async ofCompany() {
    await delay();
    const company = myCompany();
    return db.events
      .filter((e) => e.companyId === company.id)
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
      .map((e) => view(e));
  },
  async save(id, request) {
    await delay();
    const company = myCompany();
    const input = checked(request);
    if (input.jobIds.some((jobId) => db.jobs.find((j) => j.id === jobId)?.companyId !== company.id)) {
      throw new HttpError(400, 'Une des offres liées n’appartient pas à votre entreprise.');
    }
    if (!id) {
      const event: MockEvent = { ...input, id: uuid(), companyId: company.id, companyName: company.name, cancelled: false, registrations: [] };
      db.events.push(event);
      save();
      return view(event);
    }
    const event = owned(id);
    assertOpen(event);
    const seated = Math.min(event.registrations.length, event.capacity);
    if (input.capacity < seated) throw new HttpError(409, `${seated} personnes ont déjà une place : gardez au moins autant de places.`);
    Object.assign(event, input);
    save();
    return view(event);
  },
  async cancel(id) {
    await delay();
    const event = owned(id);
    event.cancelled = true;
    save();
    return view(event);
  },
  async registrations(id) {
    await delay();
    const event = owned(id);
    return event.registrations.map((r, i) => {
      if (hiddenFromCompany(event.companyId, r.candidateId)) {
        return { registeredAt: r.registeredAt, candidateId: null, candidateName: null, anonymous: true, place: place(event, i) };
      }
      const profile = findProfile(r.candidateId);
      return { ...r, candidateName: profile ? `${profile.firstName} ${profile.lastName}` : null, anonymous: false, place: place(event, i) };
    });
  },
};
