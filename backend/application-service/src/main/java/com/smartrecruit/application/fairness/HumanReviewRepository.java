package com.smartrecruit.application.fairness;

import com.smartrecruit.application.model.ApplicationStatus;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface HumanReviewRepository extends JpaRepository<HumanReview, UUID> {

    Optional<HumanReview> findFirstByApplicationIdOrderByRequestedAtDesc(UUID applicationId);

    List<HumanReview> findByCandidateIdOrderByRequestedAtDesc(UUID candidateId);

    /**
     * Requests about the applications made in {@code [from, to)}, oldest first; {@code company} or {@code job} equal to
     * {@code any} is no filter. A request still waiting when the candidate withdraws has nothing left to review.
     */
    @Query("select r from HumanReview r, Application a where a.id = r.applicationId "
            + "and (:company = :any or r.companyId = :company) and (:job = :any or r.jobId = :job) "
            + "and (r.answeredAt is not null or a.status <> :withdrawn) and a.appliedAt >= :from and a.appliedAt < :to "
            + "order by r.requestedAt, r.id")
    List<HumanReview> inScope(UUID company, UUID job, UUID any, ApplicationStatus withdrawn, Instant from, Instant to);

    @Modifying
    @Query("delete from HumanReview r where r.candidateId = :candidateId")
    int deleteByCandidateId(UUID candidateId);
}
