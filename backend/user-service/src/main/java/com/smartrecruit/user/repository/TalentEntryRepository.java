package com.smartrecruit.user.repository;

import com.smartrecruit.user.model.TalentEntry;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface TalentEntryRepository extends JpaRepository<TalentEntry, UUID> {

    List<TalentEntry> findByListIdInOrderByAddedAtDesc(Collection<UUID> listIds);

    Optional<TalentEntry> findByListIdAndCandidateId(UUID listId, UUID candidateId);

    List<TalentEntry> findByCandidateIdOrderByAddedAtDesc(UUID candidateId);

    long countByListId(UUID listId);

    void deleteByListId(UUID listId);

    void deleteByCandidateId(UUID candidateId);
}
