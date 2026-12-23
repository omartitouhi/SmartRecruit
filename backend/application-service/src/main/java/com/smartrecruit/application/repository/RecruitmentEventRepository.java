package com.smartrecruit.application.repository;

import com.smartrecruit.application.model.RecruitmentEvent;
import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface RecruitmentEventRepository extends JpaRepository<RecruitmentEvent, UUID> {

    List<RecruitmentEvent> findTop100ByCancelledAtIsNullAndStartsAtAfterOrderByStartsAtAsc(Instant now);

    List<RecruitmentEvent> findByCompanyIdOrderByStartsAtDesc(UUID companyId);

    /** One registration at a time per event: two people leaving together must not promote the same waiting one twice. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select e from RecruitmentEvent e where e.id = :id")
    Optional<RecruitmentEvent> lock(UUID id);
}
