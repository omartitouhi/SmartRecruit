package com.smartrecruit.application.repository;

import com.smartrecruit.application.model.EventRegistration;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface EventRegistrationRepository extends JpaRepository<EventRegistration, UUID> {

    List<EventRegistration> findByEventIdOrderByRegisteredAtAscIdAsc(UUID eventId);

    List<EventRegistration> findByEventIdInOrderByRegisteredAtAscIdAsc(Collection<UUID> eventIds);

    List<EventRegistration> findByCandidateIdOrderByRegisteredAtDesc(UUID candidateId);
}
