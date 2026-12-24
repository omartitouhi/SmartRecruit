package com.smartrecruit.application.service;

import com.smartrecruit.application.client.CandidateNamesClient;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.application.client.JobDirectoryClient;
import com.smartrecruit.application.dto.EventDtos.EventRequest;
import com.smartrecruit.application.dto.EventDtos.EventResponse;
import com.smartrecruit.application.dto.EventDtos.Place;
import com.smartrecruit.application.dto.EventDtos.Registration;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.EventRegistration;
import com.smartrecruit.application.model.RecruitmentEvent;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.repository.EventRegistrationRepository;
import com.smartrecruit.application.repository.RecruitmentEventRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.IntStream;

/** BE-EVT-01: recruiting events, their seats and their waiting list. */
@Service
@RequiredArgsConstructor
public class RecruitmentEventService {

    private final RecruitmentEventRepository events;
    private final EventRegistrationRepository registrations;
    private final ApplicationRepository applications;
    private final CompanyDirectoryClient companies;
    private final JobDirectoryClient jobs;
    private final CandidateNamesClient names;
    private final NotificationService notifications;
    private final TransactionTemplate transaction;
    private final Clock clock;

    /** Events to come, soonest first, with the place of the candidate. */
    @Transactional(readOnly = true)
    public List<EventResponse> upcoming(UUID candidateId) {
        List<RecruitmentEvent> found = events.findTop100ByCancelledAtIsNullAndStartsAtAfterOrderByStartsAtAsc(clock.instant());
        Map<UUID, List<EventRegistration>> byEvent = registrationsOf(found);
        return found.stream().map(event -> forCandidate(event, byEvent.getOrDefault(event.getId(), List.of()), candidateId)).toList();
    }

    /** Events of the recruiter's company, latest first, cancelled ones included. */
    public List<EventResponse> ofCompany(UUID recruiterId) {
        List<RecruitmentEvent> found = events.findByCompanyIdOrderByStartsAtDesc(companyOf(recruiterId).id());
        Map<UUID, List<EventRegistration>> byEvent = registrationsOf(found);
        return found.stream().map(event -> EventResponse.of(event, byEvent.getOrDefault(event.getId(), List.of()).size(), null, true)).toList();
    }

    public EventResponse create(UUID recruiterId, EventRequest request) {
        CompanySummary company = companyOf(recruiterId);
        check(company.id(), request);
        RecruitmentEvent event = RecruitmentEvent.builder().id(UUID.randomUUID()).companyId(company.id()).companyName(company.name())
                .createdAt(clock.instant()).build();
        apply(event, request);
        return EventResponse.of(events.save(event), 0, null, true);
    }

    /** More seats let the first waiting candidates in. Fewer seats than people already in are refused (409). */
    public EventResponse update(UUID recruiterId, UUID eventId, EventRequest request) {
        UUID companyId = companyOf(recruiterId).id();
        check(companyId, request);
        return transaction.execute(status -> {
            RecruitmentEvent event = open(owned(companyId, eventId));
            List<EventRegistration> list = registrations.findByEventIdOrderByRegisteredAtAscIdAsc(eventId);
            int seated = Math.min(list.size(), event.getCapacity());
            if (request.capacity() < seated) {
                throw new ApiException(HttpStatus.CONFLICT, "%d personnes ont déjà une place : gardez au moins autant de places".formatted(seated));
            }
            boolean moved = !event.getStartsAt().equals(request.startsAt());
            apply(event, request);
            events.save(event);
            for (int i = 0; i < Math.min(list.size(), event.getCapacity()); i++) {
                if (i >= seated) {
                    seatFreed(event, list.get(i).getCandidateId());
                } else if (moved) {
                    notifications.notify(list.get(i).getCandidateId(), "EVENT_MOVED", "Nouvelle date pour « " + event.getTitle() + " »", "/candidate/events");
                }
            }
            return EventResponse.of(event, list.size(), null, true);
        });
    }

    /** Idempotent; every registered or waiting candidate is told. */
    public EventResponse cancel(UUID recruiterId, UUID eventId) {
        UUID companyId = companyOf(recruiterId).id();
        return transaction.execute(status -> {
            RecruitmentEvent event = owned(companyId, eventId);
            List<EventRegistration> list = registrations.findByEventIdOrderByRegisteredAtAscIdAsc(eventId);
            if (event.getCancelledAt() == null) {
                event.setCancelledAt(clock.instant());
                events.save(event);
                list.forEach(r -> notifications.notify(r.getCandidateId(), "EVENT_CANCELLED",
                        "L'événement « " + event.getTitle() + " » est annulé", "/candidate/events"));
            }
            return EventResponse.of(event, list.size(), null, true);
        });
    }

    public List<Registration> registrations(UUID recruiterId, UUID eventId) {
        UUID companyId = companyOf(recruiterId).id();
        RecruitmentEvent event = events.findById(eventId).filter(e -> e.getCompanyId().equals(companyId))
                .orElseThrow(RecruitmentEventService::unknown);
        List<EventRegistration> list = registrations.findByEventIdOrderByRegisteredAtAscIdAsc(eventId);
        Set<UUID> hidden = applications.hiddenCandidates(companyId);
        // ponytail: one call per name, a batch endpoint if events reach hundreds of people
        return IntStream.range(0, list.size()).mapToObj(i -> {
            UUID candidateId = list.get(i).getCandidateId();
            if (hidden.contains(candidateId)) {
                return new Registration(null, null, true, list.get(i).getRegisteredAt(), place(i, event));
            }
            String name = names.find(candidateId).map(n -> n.firstName() + " " + n.lastName()).orElse(null);
            return new Registration(candidateId, name, false, list.get(i).getRegisteredAt(), place(i, event));
        }).toList();
    }

    /** Idempotent. */
    @Transactional
    public EventResponse register(UUID candidateId, UUID eventId) {
        RecruitmentEvent event = open(locked(eventId));
        List<EventRegistration> list = registrations.findByEventIdOrderByRegisteredAtAscIdAsc(eventId);
        if (list.stream().noneMatch(r -> r.getCandidateId().equals(candidateId))) {
            registrations.saveAndFlush(EventRegistration.builder().id(UUID.randomUUID()).eventId(eventId).candidateId(candidateId)
                    .registeredAt(clock.instant()).build());
            list = registrations.findByEventIdOrderByRegisteredAtAscIdAsc(eventId);
        }
        return forCandidate(event, list, candidateId);
    }

    /** Idempotent; the first candidate waiting gets the seat given up. */
    @Transactional
    public EventResponse unregister(UUID candidateId, UUID eventId) {
        RecruitmentEvent event = locked(eventId);
        return forCandidate(event, leave(event, candidateId), candidateId);
    }

    /** Right to be forgotten (BE-SEC-02). */
    @Transactional
    public void eraseCandidate(UUID candidateId) {
        registrations.findByCandidateIdOrderByRegisteredAtDesc(candidateId)
                .forEach(r -> events.lock(r.getEventId()).ifPresent(event -> leave(event, candidateId)));
    }

    /** @return the registrations left */
    private List<EventRegistration> leave(RecruitmentEvent event, UUID candidateId) {
        List<EventRegistration> list = registrations.findByEventIdOrderByRegisteredAtAscIdAsc(event.getId());
        int index = indexOf(list, candidateId);
        if (index < 0) {
            return list;
        }
        registrations.delete(list.get(index));
        boolean seatGivenUp = index < event.getCapacity() && list.size() > event.getCapacity();
        if (seatGivenUp && event.getCancelledAt() == null && event.getStartsAt().isAfter(clock.instant())) {
            seatFreed(event, list.get(event.getCapacity()).getCandidateId());
        }
        return list.stream().filter(r -> !r.getCandidateId().equals(candidateId)).toList();
    }

    private void seatFreed(RecruitmentEvent event, UUID candidateId) {
        notifications.notify(candidateId, "EVENT_SEAT_FREED", "Une place s'est libérée pour « " + event.getTitle() + " » : vous êtes inscrit·e", "/candidate/events");
    }

    private static EventResponse forCandidate(RecruitmentEvent event, List<EventRegistration> list, UUID candidateId) {
        int index = indexOf(list, candidateId);
        Place mine = index < 0 ? null : place(index, event);
        return EventResponse.of(event, list.size(), mine, mine == Place.REGISTERED);
    }

    private static int indexOf(List<EventRegistration> list, UUID candidateId) {
        return IntStream.range(0, list.size()).filter(i -> list.get(i).getCandidateId().equals(candidateId)).findFirst().orElse(-1);
    }

    private static Place place(int index, RecruitmentEvent event) {
        return index < event.getCapacity() ? Place.REGISTERED : Place.WAITING;
    }

    private Map<UUID, List<EventRegistration>> registrationsOf(List<RecruitmentEvent> found) {
        return found.isEmpty() ? Map.of() : registrations.findByEventIdInOrderByRegisteredAtAscIdAsc(found.stream().map(RecruitmentEvent::getId).toList())
                .stream().collect(Collectors.groupingBy(EventRegistration::getEventId));
    }

    private RecruitmentEvent open(RecruitmentEvent event) {
        if (event.getCancelledAt() != null || !event.getStartsAt().isAfter(clock.instant())) {
            throw new ApiException(HttpStatus.CONFLICT, "Cet événement est annulé ou déjà passé");
        }
        return event;
    }

    private RecruitmentEvent locked(UUID eventId) {
        return events.lock(eventId).orElseThrow(RecruitmentEventService::unknown);
    }

    /** 404 for the event of another company, so that its existence is not revealed. */
    private RecruitmentEvent owned(UUID companyId, UUID eventId) {
        return events.lock(eventId).filter(event -> event.getCompanyId().equals(companyId)).orElseThrow(RecruitmentEventService::unknown);
    }

    private static ApiException unknown() {
        return new ApiException(HttpStatus.NOT_FOUND, "Événement introuvable");
    }

    /** The linked offers must be those of the company. */
    private void check(UUID companyId, EventRequest request) {
        if (blankToNull(request.location()) == null && blankToNull(request.onlineUrl()) == null) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Indiquez un lieu ou un lien de visioconférence");
        }
        for (UUID jobId : request.jobIds() == null ? List.<UUID>of() : request.jobIds()) {
            if (jobs.find(jobId).filter(job -> companyId.equals(job.companyId())).isEmpty()) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Une des offres liées n'appartient pas à votre entreprise");
            }
        }
    }

    private static void apply(RecruitmentEvent event, EventRequest request) {
        event.setTitle(request.title().strip());
        event.setDescription(blankToNull(request.description()));
        event.setStartsAt(request.startsAt());
        event.setLocation(blankToNull(request.location()));
        event.setOnlineUrl(blankToNull(request.onlineUrl()));
        event.setCapacity(request.capacity());
        event.setJobIds(request.jobIds() == null ? List.of() : request.jobIds().stream().distinct().toList());
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private CompanySummary companyOf(UUID recruiterId) {
        return companies.findByMember(recruiterId)
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Rejoignez d'abord une entreprise"));
    }
}
