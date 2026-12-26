package com.smartrecruit.application.repository;

import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import org.springframework.data.domain.Limit;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

public interface ApplicationRepository extends JpaRepository<Application, UUID> {

    boolean existsByJobIdAndCandidateIdAndStatusNot(UUID jobId, UUID candidateId, ApplicationStatus excluded);

    List<Application> findByCandidateIdOrderByAppliedAtDesc(UUID candidateId);

    List<Application> findByJobIdAndStatusNot(UUID jobId, ApplicationStatus excluded);

    List<Application> findByJobIdAndStatusIn(UUID jobId, Collection<ApplicationStatus> statuses);

    List<Application> findByCompanyIdAndStatusIn(UUID companyId, Collection<ApplicationStatus> statuses);

    Optional<Application> findFirstByJobIdAndCandidateIdAndStatusNot(UUID jobId, UUID candidateId, ApplicationStatus excluded);

    /** Rows of {@code [jobId, count]} for the jobs that have at least one application of another status than {@code excluded}. */
    @Query("select a.jobId, count(a) from Application a where a.jobId in :jobIds and a.status <> :excluded group by a.jobId")
    List<Object[]> countByJob(Collection<UUID> jobIds, ApplicationStatus excluded);

    /** Rows of {@code [status, matchScore]} of the applications other than {@code excluded} made in {@code [from, to)}. */
    @Query("select a.status, a.matchScore from Application a where a.status <> :excluded "
            + "and a.appliedAt >= :from and a.appliedAt < :to")
    List<Object[]> statusAndScore(ApplicationStatus excluded, Instant from, Instant to);

    @Query("select a.status, a.matchScore from Application a where a.companyId = :companyId and a.status <> :excluded "
            + "and a.appliedAt >= :from and a.appliedAt < :to")
    List<Object[]> statusAndScoreOfCompany(UUID companyId, ApplicationStatus excluded, Instant from, Instant to);

    /**
     * AI-COPILOT-01: those who reached the interviews of another offer of the company and were not hired, latest application
     * first. Left out: whoever already applied to {@code jobId}, or was hired by the company since.
     */
    @Query("select a from Application a where a.companyId = :companyId and a.jobId <> :jobId and a.status = :rejected "
            + "and exists (select 1 from Application c join c.statusHistory h where c.id = a.id and h.status = :interview) "
            + "and not exists (select b.id from Application b where b.companyId = :companyId and b.candidateId = a.candidateId "
            + "and (b.status = :accepted or (b.jobId = :jobId and b.status <> :withdrawn))) order by a.appliedAt desc, a.id asc")
    List<Application> pastFinalists(UUID companyId, UUID jobId, ApplicationStatus rejected, ApplicationStatus interview,
                                    ApplicationStatus accepted, ApplicationStatus withdrawn, Limit limit);

    /** Applications in one of {@code statuses} made in {@code [from, to)}, with their history (EXT-DASH-01 decision delay). */
    @Query("select a from Application a where a.status in :statuses and a.appliedAt >= :from and a.appliedAt < :to")
    List<Application> decidedBetween(Collection<ApplicationStatus> statuses, Instant from, Instant to);

    @Query("select a from Application a where a.companyId = :companyId and a.status in :statuses "
            + "and a.appliedAt >= :from and a.appliedAt < :to")
    List<Application> decidedOfCompanyBetween(UUID companyId, Collection<ApplicationStatus> statuses, Instant from, Instant to);

    /** BE-DASH-03. */
    List<Application> findByCompanyIdAndStatusNot(UUID companyId, ApplicationStatus excluded);

    List<Application> findByCompanyIdAndJobIdAndStatusNot(UUID companyId, UUID jobId, ApplicationStatus excluded);

    /**
     * BE-FAIR-02: rows of {@code [id, candidateId, status, matchScore]} of the applications other than {@code excluded} made in
     * {@code [from, to)}; {@code company} or {@code job} equal to {@code any} is no filter.
     */
    @Query("select a.id, a.candidateId, a.status, a.matchScore from Application a where a.status <> :excluded "
            + "and (:company = :any or a.companyId = :company) and (:job = :any or a.jobId = :job) "
            + "and a.appliedAt >= :from and a.appliedAt < :to")
    List<Object[]> fairnessRows(UUID company, UUID job, UUID any, ApplicationStatus excluded, Instant from, Instant to);

    /** Same scope: the applications that went through one of {@code reached}, whatever came next. */
    @Query("select distinct a.id from Application a join a.statusHistory h where h.status in :reached "
            + "and (:company = :any or a.companyId = :company) and (:job = :any or a.jobId = :job) "
            + "and a.appliedAt >= :from and a.appliedAt < :to")
    List<UUID> fairnessReached(UUID company, UUID job, UUID any, Collection<ApplicationStatus> reached, Instant from, Instant to);

    /** BE-DASH-06: rows of {@code [id, appliedAt, source, status, matchScore]}; {@code company} equal to {@code any} is no filter. */
    @Query("select a.id, a.appliedAt, a.source, a.status, a.matchScore from Application a where a.status <> :excluded "
            + "and (:company = :any or a.companyId = :company) and a.appliedAt >= :from and a.appliedAt < :to")
    List<Object[]> trendRows(UUID company, UUID any, ApplicationStatus excluded, Instant from, Instant to);

    /** Same scope: rows of {@code [id, status, changedAt]}, each history in its order. */
    @Query("select a.id, h.status, h.changedAt from Application a join a.statusHistory h where a.status <> :excluded "
            + "and (:company = :any or a.companyId = :company) and a.appliedAt >= :from and a.appliedAt < :to order by a.id, index(h)")
    List<Object[]> trendHistory(UUID company, UUID any, ApplicationStatus excluded, Instant from, Instant to);

    /** Same scope. */
    @Query("select count(a) from Application a where a.status <> :excluded "
            + "and (:company = :any or a.companyId = :company) and a.appliedAt >= :from and a.appliedAt < :to")
    long trendCount(UUID company, UUID any, ApplicationStatus excluded, Instant from, Instant to);

    /** Interviews of a company from {@code from} on, soonest first (EXT-APP-02). */
    @Query("select a from Application a where a.companyId = :companyId and a.status = :status "
            + "and a.interview.scheduledAt >= :from order by a.interview.scheduledAt asc, a.id asc")
    List<Application> upcomingInterviews(UUID companyId, ApplicationStatus status, Instant from, Limit limit);

    @Query("select count(a) from Application a where a.status = :status and a.interview.scheduledAt >= :from")
    long countUpcomingInterviews(ApplicationStatus status, Instant from);

    @Query("select count(a) from Application a where a.companyId = :companyId and a.status = :status "
            + "and a.interview.scheduledAt >= :from")
    long countUpcomingInterviewsOfCompany(UUID companyId, ApplicationStatus status, Instant from);

    /** Public API (BE-API-01). */
    Page<Application> findByCompanyId(UUID companyId, Pageable paging);

    Page<Application> findByCompanyIdAndJobId(UUID companyId, UUID jobId, Pageable paging);

    List<Application> findByCandidateId(UUID candidateId);

    /**
     * BE-APP-09: the candidates this company must not know yet. They have an application under anonymous hiring that
     * has not reached INTERVIEW (even if it was rejected before), and no other one that already made them known.
     */
    default Set<UUID> hiddenCandidates(UUID companyId) {
        return hiddenCandidates(companyId, Application.IDENTITY_KNOWN, ApplicationStatus.WITHDRAWN,
                ApplicationStatus.REJECTED, ApplicationStatus.INTERVIEW);
    }

    @Query("select a.candidateId from Application a where a.companyId = :companyId and a.anonymous = true "
            + "and a.status not in :known and not (a.status = :rejected and exists (select 1 from Application c "
            + "join c.statusHistory h where c.id = a.id and h.status = :interview)) and not exists (select b.id from Application b where b.companyId = :companyId "
            + "and b.candidateId = a.candidateId and b.status <> :withdrawn "
            + "and (b.anonymous is null or b.anonymous = false or b.status in :known "
            + "or (b.status = :rejected and exists (select 1 from Application d join d.statusHistory k "
            + "where d.id = b.id and k.status = :interview))))")
    Set<UUID> hiddenCandidates(UUID companyId, Collection<ApplicationStatus> known, ApplicationStatus withdrawn,
                               ApplicationStatus rejected, ApplicationStatus interview);

    /** Right to be forgotten (EXT-APP-01): the cover letters and screening answers of a deleted candidate. */
    @Modifying
    @Query("update Application a set a.coverLetter = null, a.screeningAnswers = null where a.candidateId = :candidateId")
    int clearCoverLetters(UUID candidateId);
}
