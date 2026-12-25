package com.smartrecruit.application.repository;

import com.smartrecruit.application.model.InterviewEvaluation;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Interview evaluations of the hiring team (BE-INT-03). */
public interface InterviewEvaluationRepository extends JpaRepository<InterviewEvaluation, UUID> {

    List<InterviewEvaluation> findByApplicationIdAndRoundOrderByCreatedAtAsc(UUID applicationId, int round);

    Optional<InterviewEvaluation> findByApplicationIdAndAuthorIdAndRound(UUID applicationId, UUID authorId, int round);

    @Modifying
    @Query("delete from InterviewEvaluation e where e.applicationId in :applicationIds")
    int deleteByApplicationIds(Collection<UUID> applicationIds);
}
