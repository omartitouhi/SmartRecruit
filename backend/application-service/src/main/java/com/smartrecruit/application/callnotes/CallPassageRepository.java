package com.smartrecruit.application.callnotes;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

public interface CallPassageRepository extends JpaRepository<CallPassage, UUID> {

    List<CallPassage> findByNotesIdOrderBySaidAtAscIdAsc(UUID notesId);

    long countByNotesId(UUID notesId);

    @Modifying
    @Query("delete from CallPassage p where p.notesId = :notesId")
    void deleteByNotesId(UUID notesId);

    @Modifying
    @Query("delete from CallPassage p where p.notesId in (select n.id from CallNotes n where n.candidateId = :candidateId)")
    void deleteByCandidateId(UUID candidateId);

    @Modifying
    @Query("delete from CallPassage p where p.notesId in (select n.id from CallNotes n where n.deleteAfter < :now)")
    void deleteExpired(Instant now);
}
