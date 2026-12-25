package com.smartrecruit.application.aiinterview;

import com.smartrecruit.application.aiinterview.AiInterview.Mode;
import com.smartrecruit.application.aiinterview.AiInterview.Status;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface AiInterviewRepository extends JpaRepository<AiInterview, UUID> {

    List<AiInterview> findByJobId(UUID jobId);

    List<AiInterview> findByCandidateIdOrderByInvitedAtDesc(UUID candidateId);

    List<AiInterview> findByDeleteAfterBeforeAndStatusNot(Instant now, Status status);

    /** Answered with the AI but still without notes: ai-service did not reply. */
    @Query("select i from AiInterview i where i.status = :status and i.mode = :mode and i.notes is null and i.completedAt < :before")
    List<AiInterview> withoutNotes(Status status, Mode mode, Instant before);

    @Modifying
    @Query("delete from AiInterview i where i.candidateId = :candidateId")
    int deleteByCandidateId(UUID candidateId);
}
