package com.smartrecruit.application.tracker;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TrackedApplicationRepository extends JpaRepository<TrackedApplication, UUID> {

    List<TrackedApplication> findByCandidateIdOrderByCreatedAtDesc(UUID candidateId);

    Optional<TrackedApplication> findByIdAndCandidateId(UUID id, UUID candidateId);

    /** Offers with a reminder to send (BE-TRACK-04), the oldest first. */
    List<TrackedApplication> findTop200ByNextReminderAtLessThanEqualOrderByNextReminderAt(Instant now);

    long countByCandidateId(UUID candidateId);

    @Modifying
    @Query("delete from TrackedApplication t where t.candidateId = :candidateId")
    int deleteByCandidateId(UUID candidateId);
}
