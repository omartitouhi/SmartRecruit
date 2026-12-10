package com.smartrecruit.job.repository;

import com.smartrecruit.job.model.SkillBadge;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

/** Verified skill badges of the candidates (BE-JOB-12). */
public interface SkillBadgeRepository extends JpaRepository<SkillBadge, UUID> {

    Optional<SkillBadge> findByCandidateIdAndSkillIgnoreCase(UUID candidateId, String skill);

    List<SkillBadge> findByCandidateIdOrderByAwardedAtDesc(UUID candidateId);

    @Modifying
    @Query("delete from SkillBadge b where b.candidateId = :candidateId")
    int deleteByCandidateId(@Param("candidateId") UUID candidateId);
}
