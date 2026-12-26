package com.smartrecruit.application.callnotes;

import jakarta.persistence.LockModeType;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface CallNotesRepository extends JpaRepository<CallNotes, UUID> {

    Optional<CallNotes> findByApplicationIdAndRound(UUID applicationId, int round);

    List<CallNotes> findByCandidateIdOrderByRequestedAtDesc(UUID candidateId);

    @Query("select n.round from CallNotes n where n.applicationId = :applicationId and n.lastPassageAt is not null order by n.round")
    List<Integer> roundsWithText(UUID applicationId);

    /** Every change goes through here: a passage never lands after the candidate erased the notes. */
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("select n from CallNotes n where n.id = :id")
    Optional<CallNotes> findLocked(UUID id);

    /** Asked but never obtained, or never asked although the room is closed. */
    @Query("""
            select n.id from CallNotes n where n.lastPassageAt is not null and n.status <> :erased
            and ((n.draftPending = true and n.draftRequestedAt < :stale)
              or (n.draftPending = false and n.draft is null and n.closesAt < :now))""")
    List<UUID> withoutDraft(CallNotes.Status erased, Instant stale, Instant now);

    @Modifying
    @Query("delete from CallNotes n where n.candidateId = :candidateId")
    void deleteByCandidateId(UUID candidateId);

    @Modifying
    @Query("delete from CallNotes n where n.deleteAfter < :now")
    void deleteExpired(Instant now);
}
