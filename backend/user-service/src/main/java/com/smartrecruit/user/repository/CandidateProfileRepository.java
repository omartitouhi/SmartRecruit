package com.smartrecruit.user.repository;

import com.smartrecruit.user.model.CandidateProfile;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

public interface CandidateProfileRepository extends JpaRepository<CandidateProfile, UUID>,
        JpaSpecificationExecutor<CandidateProfile> {

    /** Candidates who opted in to the talent search, last updated first. */
    @Query("select p.id from CandidateProfile p where p.searchable = true order by p.updatedAt desc")
    List<UUID> findSearchableIds(Pageable page);

    /** Rows of {@code [id, location]}, then {@code [id, degree]} and {@code [id, start, end]} of the jobs (BE-FAIR-02). */
    @Query("select p.id, p.location from CandidateProfile p where p.id in :ids")
    List<Object[]> locationsOf(@Param("ids") Collection<UUID> ids);

    @Query("select p.id, e.degree from CandidateProfile p join p.education e where p.id in :ids")
    List<Object[]> degreesOf(@Param("ids") Collection<UUID> ids);

    @Query("select p.id, e.startDate, e.endDate from CandidateProfile p join p.experiences e where p.id in :ids")
    List<Object[]> jobPeriodsOf(@Param("ids") Collection<UUID> ids);

    /**
     * Marks the CV as analysed (DONE, with {@code cvParsedAt}) only if {@code storageKey} is still the
     * current one; returns rows updated.
     */
    @Modifying
    @Query("update CandidateProfile p set p.cvParsedAt = :at, p.cvAnalysisStatus = com.smartrecruit.user.model.CvAnalysisStatus.DONE "
            + "where p.id = :id and p.cvStorageKey = :key")
    int markParsed(@Param("id") UUID id, @Param("key") String storageKey, @Param("at") Instant at);

    /** Marks the analysis of the CV stored under {@code storageKey} as FAILED, unless it was replaced since. */
    @Modifying
    @Query("update CandidateProfile p set p.cvAnalysisStatus = com.smartrecruit.user.model.CvAnalysisStatus.FAILED, "
            + "p.cvAnalysisError = :reason "
            + "where p.id = :id and p.cvStorageKey = :key")
    int markAnalysisFailed(@Param("id") UUID id, @Param("key") String storageKey, @Param("reason") String reason);
}
