package com.smartrecruit.job.service;

import com.smartrecruit.job.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.job.dto.JobCreateRequest;
import com.smartrecruit.job.dto.JobLanguageRequest;
import com.smartrecruit.job.dto.JobPatchRequest;
import com.smartrecruit.job.dto.JobResponse;
import com.smartrecruit.job.dto.JobSkillRequest;
import com.smartrecruit.job.dto.RecruitmentStepRequest;
import com.smartrecruit.job.dto.ScreeningQuestionRequest;
import com.smartrecruit.job.exception.ApiException;
import com.smartrecruit.job.exception.RequestValidationException;
import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobCategory;
import com.smartrecruit.job.model.JobCover;
import com.smartrecruit.job.model.JobSections;
import com.smartrecruit.job.model.JobSkill;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.model.ScreeningQuestion;
import com.smartrecruit.job.model.WorkMode;
import com.smartrecruit.job.repository.JobCoverRepository;
import com.smartrecruit.job.repository.JobRepository;
import com.smartrecruit.job.repository.TechnicalTestRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * Recruiter write operations on offers: publish (BE-JOB-01), edit (BE-JOB-02), status (BE-JOB-03),
 * duplicate (EXT-JOB-01). Salary range, deadline, work mode and positions follow EXT-JOB-01.
 */
@Service
@RequiredArgsConstructor
public class JobService {

    private final JobRepository jobRepository;
    private final JobCoverRepository covers;
    private final TechnicalTestRepository tests;
    private final RecruiterCompanies recruiterCompanies;
    private final Clock clock;
    private final TransactionTemplate transaction;
    private final ApplicationEventPublisher events;
    private final JobNotifier notifier;

    private static final String COPY_SUFFIX = " (copie)";
    private static final int TITLE_MAX = 255;
    private static final int DESCRIPTION_MAX = 20000;

    /**
     * Publishes an offer for the recruiter's company straight away; it stays in DRAFT when it is scheduled
     * (BE-JOB-14) or waits for the approval of an owner (BE-JOB-15).
     */
    public JobResponse publish(UUID recruiterId, JobCreateRequest request) {
        Map<String, String> errors = new LinkedHashMap<>();
        checkDeadline(request.getApplicationDeadline(), errors);
        checkSalaryRange(request.getSalaryMin(), request.getSalaryMax(), errors);
        JobSections sections = request.sections();
        checkSections(sections, errors);
        checkMandatorySkill(request.getRequiredSkills(), errors);
        checkLanguages(request.getRequiredLanguages(), errors);
        checkDuration(request.getContractType(), request.getDurationMonths(), errors);
        checkSchedule(request.getPublishAt(), request.getApplicationDeadline(), errors);
        if (!errors.isEmpty()) {
            throw new RequestValidationException(errors);
        }
        CompanySummary company = recruiterCompanies.requireMembership(recruiterId);
        UUID companyId = company.id();
        UUID contact = request.getContactRecruiterId() == null ? recruiterId : request.getContactRecruiterId();
        if (!contact.equals(recruiterId)) {
            recruiterCompanies.requireContact(companyId, contact);
        }
        String location = request.getSiteId() == null ? request.getLocation()
                : recruiterCompanies.locationOfSite(companyId, request.getSiteId());
        Instant now = clock.instant();
        boolean scheduled = request.getPublishAt() != null && request.getPublishAt().isAfter(now);
        boolean waiting = company.needsApproval();
        boolean online = !scheduled && !waiting;
        Job job = Job.builder()
                .id(UUID.randomUUID())
                .companyId(companyId)
                .title(request.getTitle())
                .requiredSkills(new ArrayList<>(JobSkillRequest.toSkills(request.getRequiredSkills())))
                .experienceLevel(request.getExperienceLevel())
                .contractType(request.getContractType())
                .location(location)
                .siteId(request.getSiteId())
                .workMode(request.getWorkMode() == null ? WorkMode.ON_SITE : request.getWorkMode())
                .salaryMin(request.getSalaryMin())
                .salaryMax(request.getSalaryMax())
                .applicationDeadline(request.getApplicationDeadline())
                .positions(request.getPositions() == null ? 1 : request.getPositions())
                .requiredLanguages(new ArrayList<>(JobLanguageRequest.toLanguages(request.getRequiredLanguages())))
                .minEducation(request.getMinEducation())
                .startDate(request.getStartDate())
                .durationMonths(request.getDurationMonths())
                .recruitmentSteps(new ArrayList<>(RecruitmentStepRequest.toSteps(request.getRecruitmentSteps())))
                .category(nameOf(request.getCategory()))
                .tags(new ArrayList<>(orEmpty(request.getTags())))
                .benefits(new ArrayList<>(orEmpty(request.getBenefits())))
                .anonymous(Boolean.TRUE.equals(request.getAnonymous()))
                .screeningQuestions(ScreeningQuestionRequest.toQuestions(request.getScreeningQuestions()))
                .contactRecruiterId(contact)
                .publishAt(scheduled ? request.getPublishAt() : null)
                .approvalRequestedAt(waiting ? now : null)
                .approvalRequestedBy(waiting ? recruiterId : null)
                .status(online ? JobStatus.PUBLISHED : JobStatus.DRAFT)
                .publishedAt(online ? now : null)
                .updatedAt(now)
                .build();
        sections.applyTo(job);
        // The company lookup above is a remote call: keep it outside the transaction.
        JobResponse response = transaction.execute(status -> {
            if (online) {
                checkQuota(companyId, company.isPremium());
            }
            jobRepository.save(job);
            events.publishEvent(JobAnalysisRequested.of(job));
            if (online) {
                events.publishEvent(new JobPublished(job.getId()));
            }
            return JobResponse.from(job, true);
        });
        if (waiting) {
            notifier.approvalRequested(job);
        }
        return response;
    }

    /**
     * Merge patch of an offer of the recruiter's company. Closed and moderated offers are frozen;
     * a change of title, description or skills asks for a new AI analysis.
     */
    public JobResponse update(UUID recruiterId, UUID jobId, JobPatchRequest patch) {
        CompanySummary company = recruiterCompanies.requireMembership(recruiterId);
        UUID companyId = company.id();
        String siteLocation = locationOfNewSite(jobId, companyId, patch);
        if (patch.contactRecruiterId() != null && !patch.contactRecruiterId().equals(recruiterId)) {
            recruiterCompanies.requireContact(companyId, patch.contactRecruiterId());
        }
        return transaction.execute(status -> {
            Job job = editableJob(jobId, companyId);
            checkPatchedRules(job, patch);
            JobAnalysisRequested analysedBefore = JobAnalysisRequested.of(job);
            boolean analysedContentChanged = applyAnalysedContent(job, patch);
            boolean detailsChanged = applyPlace(job, patch, siteLocation) | applyDetails(job, patch);
            if (analysedContentChanged || detailsChanged) {
                scheduledOfferChanged(job, company, recruiterId);
                job.setUpdatedAt(clock.instant());
                jobRepository.save(job);
            }
            // Text, skills, or a fact compared with candidate preferences (AI-REC-05), or the languages and education (BE-JOB-19) changed.
            JobAnalysisRequested analysedAfter = JobAnalysisRequested.of(job);
            if (analysedContentChanged || !analysedAfter.equals(analysedBefore)) {
                events.publishEvent(analysedAfter);
            }
            return JobResponse.from(job, true);
        });
    }

    /**
     * BE-JOB-15: a member may neither schedule an offer nor change a scheduled one, its cover and its test included,
     * without an owner. To call in the transaction of the change: the owners are told once it is committed.
     */
    void scheduledOfferChanged(Job job, CompanySummary company, UUID recruiterId) {
        if (!company.needsApproval() || job.getStatus() != JobStatus.DRAFT || job.getPublishAt() == null
                || job.getApprovalRequestedAt() != null) {
            return;
        }
        requestApproval(job, recruiterId);
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                notifier.approvalRequested(job);
            }
        });
    }

    /**
     * Publishes, closes or reopens an offer of the recruiter's company. A moderated offer is out of
     * the recruiter's hands (403); other transitions are limited by {@link JobStatus#canBecome}. When the company
     * asks for it, a member publishing a draft only requests the approval of an owner (BE-JOB-15).
     */
    public JobResponse changeStatus(UUID recruiterId, UUID jobId, JobStatus next) {
        CompanySummary company = recruiterCompanies.requireMembership(recruiterId);
        UUID companyId = company.id();
        Job[] waiting = new Job[1];
        JobResponse response = transaction.execute(status -> {
            Job job = ownedJob(jobId, companyId);
            if (job.getStatus() == JobStatus.MODERATED) {
                throw new ApiException(HttpStatus.FORBIDDEN, "Cette offre a été retirée par modération");
            }
            if (!job.getStatus().canBecome(next)) {
                throw new ApiException(HttpStatus.BAD_REQUEST,
                        "Transition de statut interdite : %s vers %s".formatted(job.getStatus(), next));
            }
            if (next == JobStatus.PUBLISHED && job.isPastDeadline(today())) {
                throw new ApiException(HttpStatus.CONFLICT, job.getStatus() == JobStatus.CLOSED
                        ? "La date limite de candidature est dépassée : dupliquez l'offre pour la republier"
                        : "La date limite de candidature est dépassée : modifiez-la ou supprimez-la avant de publier");
            }
            if (job.getStatus() == JobStatus.DRAFT && company.needsApproval()) {
                if (job.getApprovalRequestedAt() == null) {
                    requestApproval(job, recruiterId);
                    waiting[0] = job;
                }
                return JobResponse.from(jobRepository.save(job), true);
            }
            if (next == JobStatus.PUBLISHED) {
                checkQuota(companyId, company.isPremium());
                putOnline(job);
            } else {
                job.setStatus(next);
                job.setUpdatedAt(clock.instant());
            }
            return JobResponse.from(jobRepository.save(job), true);
        });
        if (waiting[0] != null) {
            notifier.approvalRequested(waiting[0]);
        }
        return response;
    }

    /** Offers a company may have online at once with the free plan (BE-SUB-01). */
    static final int FREE_ACTIVE_OFFERS = 3;

    /** {@code limit}: null when there is none. */
    public record Quota(String plan, long activeOffers, Integer limit) {
    }

    public Quota quota(UUID recruiterId) {
        CompanySummary company = recruiterCompanies.requireMembership(recruiterId);
        return new Quota(company.isPremium() ? "PREMIUM" : "FREE", jobRepository.countByCompanyIdAndStatus(company.id(), JobStatus.PUBLISHED),
                company.isPremium() ? null : FREE_ACTIVE_OFFERS);
    }

    /** ponytail: two publications at the same instant may both pass; lock the company if that matters. */
    private void checkQuota(UUID companyId, boolean premium) {
        if (!premium && jobRepository.countByCompanyIdAndStatus(companyId, JobStatus.PUBLISHED) >= FREE_ACTIVE_OFFERS) {
            throw new ApiException(HttpStatus.PAYMENT_REQUIRED, "L'offre gratuite est limitée à " + FREE_ACTIVE_OFFERS
                    + " offres en ligne : clôturez-en une ou passez à l'offre Premium");
        }
    }

    private void requestApproval(Job job, UUID recruiterId) {
        job.setApprovalRequestedAt(clock.instant());
        job.setApprovalRequestedBy(recruiterId);
        job.setApprovalRefusal(null);
        job.setUpdatedAt(clock.instant());
    }

    /** To call in a transaction. The alerts of the candidates (BE-JOB-07) only follow the first publication. */
    private void putOnline(Job job) {
        Instant now = clock.instant();
        job.setStatus(JobStatus.PUBLISHED);
        job.setPublishAt(null);
        clearApproval(job);
        job.setUpdatedAt(now);
        if (job.getPublishedAt() == null) {
            job.setPublishedAt(now);
            events.publishEvent(new JobPublished(job.getId()));
        }
    }

    private static void clearApproval(Job job) {
        job.setApprovalRequestedAt(null);
        job.setApprovalRequestedBy(null);
        job.setApprovalRefusal(null);
    }

    /** BE-JOB-15: offers of the company waiting for an owner, oldest request first. */
    public List<JobResponse> pendingApproval(UUID recruiterId) {
        UUID companyId = requireOwner(recruiterId).id();
        return transaction.execute(status ->
                jobRepository.findByCompanyIdAndApprovalRequestedAtIsNotNullOrderByApprovalRequestedAt(companyId).stream()
                        .map(job -> JobResponse.from(job, true)).toList());
    }

    /**
     * BE-JOB-15: an owner publishes the offer (or lets it wait for its publication date), or sends it back with a
     * reason. 403 for a member, 409 when the offer is not waiting or its deadline is over.
     */
    public JobResponse decideApproval(UUID recruiterId, UUID jobId, boolean approved, String reason) {
        CompanySummary company = requireOwner(recruiterId);
        UUID companyId = company.id();
        Job[] decided = new Job[1];
        UUID[] requester = new UUID[1];
        JobResponse response = transaction.execute(status -> {
            Job job = ownedJob(jobId, companyId);
            if (job.getStatus() != JobStatus.DRAFT || job.getApprovalRequestedAt() == null) {
                throw new ApiException(HttpStatus.CONFLICT, "Cette offre n'attend pas de validation");
            }
            requester[0] = job.getApprovalRequestedBy();
            clearApproval(job);
            if (!approved) {
                job.setApprovalRefusal(reason.strip());
                job.setPublishAt(null);
                job.setUpdatedAt(clock.instant());
            } else if (job.isPastDeadline(today())) {
                throw new ApiException(HttpStatus.CONFLICT, "La date limite de candidature est dépassée : modifiez-la avant de valider");
            } else if (job.getPublishAt() == null || !job.getPublishAt().isAfter(clock.instant())) {
                checkQuota(companyId, company.isPremium());
                putOnline(job);
            }
            decided[0] = job;
            return JobResponse.from(jobRepository.save(job), true);
        });
        if (requester[0] != null) {
            notifier.approvalDecided(requester[0], decided[0], approved);
        }
        return response;
    }

    private CompanySummary requireOwner(UUID recruiterId) {
        CompanySummary company = recruiterCompanies.requireMembership(recruiterId);
        if (!company.isOwner()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Réservé aux propriétaires de l'entreprise");
        }
        return company;
    }

    /**
     * BE-JOB-14: publishes the scheduled drafts whose date has come, except those still waiting for an owner. One
     * whose deadline is over, or over the quota of the free plan (BE-SUB-01), loses its date and stays a draft.
     *
     * @return number of offers published
     */
    public int publishDue() {
        Instant now = clock.instant();
        Set<UUID> companies = jobRepository.findByStatusAndPublishAtLessThanEqualAndApprovalRequestedAtIsNull(JobStatus.DRAFT, now)
                .stream().map(Job::getCompanyId).collect(Collectors.toSet());
        if (companies.isEmpty()) {
            return 0;
        }
        Set<UUID> premium = recruiterCompanies.premiumAmong(companies);
        return transaction.execute(status -> {
            List<Job> due = jobRepository.findByStatusAndPublishAtLessThanEqualAndApprovalRequestedAtIsNull(JobStatus.DRAFT, now);
            int published = 0;
            for (Job job : due) {
                if (job.isPastDeadline(today()) || !premium.contains(job.getCompanyId())
                        && jobRepository.countByCompanyIdAndStatus(job.getCompanyId(), JobStatus.PUBLISHED) >= FREE_ACTIVE_OFFERS) {
                    job.setPublishAt(null);
                } else {
                    putOnline(job);
                    published++;
                }
            }
            jobRepository.saveAll(due);
            return published;
        });
    }

    /**
     * Deletes a draft offer of the recruiter's company. A draft was never published, so no application
     * or bookmark refers to it; a published or closed offer is closed instead (409).
     */
    public void delete(UUID recruiterId, UUID jobId) {
        UUID companyId = recruiterCompanies.requireCompanyId(recruiterId);
        transaction.executeWithoutResult(status -> {
            Job job = ownedJob(jobId, companyId);
            if (job.getStatus() != JobStatus.DRAFT) {
                throw new ApiException(HttpStatus.CONFLICT,
                        "Seule une offre en brouillon peut être supprimée : clôturez plutôt une offre publiée");
            }
            if (job.getCoverVersion() != null) {
                covers.deleteById(jobId);
            }
            tests.deleteById(jobId);
            jobRepository.delete(job);
        });
    }

    /**
     * Copies an offer of the recruiter's company as a new draft (EXT-JOB-01): title suffixed with
     * "(copie)", no deadline, no publication date, its own copy of the cover image (BE-JOB-23). A moderated offer cannot be copied (409).
     */
    public JobResponse duplicate(UUID recruiterId, UUID jobId) {
        UUID companyId = recruiterCompanies.requireCompanyId(recruiterId);
        return transaction.execute(status -> {
            Job source = ownedJob(jobId, companyId);
            if (source.getStatus() == JobStatus.MODERATED) {
                throw new ApiException(HttpStatus.CONFLICT, "Une offre retirée par modération ne peut pas être dupliquée");
            }
            Instant now = clock.instant();
            Job copy = Job.builder()
                    .id(UUID.randomUUID())
                    .companyId(companyId)
                    .title(copyTitle(source.getTitle()))
                    .requiredSkills(source.getRequiredSkills().stream().map(JobSkill::normalized)
                            .collect(Collectors.toCollection(ArrayList::new)))
                    .experienceLevel(source.getExperienceLevel())
                    .contractType(source.getContractType())
                    .location(source.getLocation())
                    .siteId(source.getSiteId())
                    .workMode(source.getWorkMode() == null ? WorkMode.ON_SITE : source.getWorkMode())
                    .salaryMin(source.getSalaryMin())
                    .salaryMax(source.getSalaryMax())
                    .positions(source.getPositions() == null ? 1 : source.getPositions())
                    .requiredLanguages(new ArrayList<>(source.getRequiredLanguages()))
                    .minEducation(source.getMinEducation())
                    .startDate(source.getStartDate())
                    .durationMonths(source.getDurationMonths())
                    .recruitmentSteps(new ArrayList<>(source.getRecruitmentSteps()))
                    .category(source.getCategory())
                    .tags(new ArrayList<>(source.getTags()))
                    .benefits(new ArrayList<>(source.getBenefits()))
                    .anonymous(source.getAnonymous())
                    .screeningQuestions(source.questions())
                    .contactRecruiterId(source.getContactRecruiterId())
                    .status(JobStatus.DRAFT)
                    .updatedAt(now)
                    .build();
            JobSections.of(source).applyTo(copy);
            covers.findById(jobId).ifPresent(cover -> {
                covers.save(new JobCover(copy.getId(), cover.getContentType(), cover.getContent()));
                copy.setCoverVersion(now.toEpochMilli());
            });
            jobRepository.save(copy);
            events.publishEvent(JobAnalysisRequested.of(copy));
            return JobResponse.from(copy, true);
        });
    }

    private static String copyTitle(String title) {
        String base = title.length() + COPY_SUFFIX.length() > TITLE_MAX
                ? title.substring(0, TITLE_MAX - COPY_SUFFIX.length()).stripTrailing()
                : title;
        return base + COPY_SUFFIX;
    }

    private LocalDate today() {
        return LocalDate.ofInstant(clock.instant(), ZoneOffset.UTC);
    }

    private void checkDeadline(LocalDate deadline, Map<String, String> errors) {
        if (deadline != null && deadline.isBefore(today())) {
            errors.put("applicationDeadline", "La date limite doit être aujourd'hui ou plus tard");
        }
    }

    /** BE-JOB-14: an offer closes after it opens. */
    private static void checkSchedule(Instant publishAt, LocalDate deadline, Map<String, String> errors) {
        if (publishAt != null && deadline != null && LocalDate.ofInstant(publishAt, ZoneOffset.UTC).isAfter(deadline)) {
            errors.putIfAbsent("applicationDeadline", "La clôture doit suivre la date de publication");
        }
    }

    private static void checkSalaryRange(Integer salaryMin, Integer salaryMax, Map<String, String> errors) {
        if (salaryMin != null && salaryMax != null && salaryMin > salaryMax) {
            errors.put("salaryMax", "Le salaire maximum doit être supérieur ou égal au salaire minimum");
        }
    }

    /** The deadline sent must not be past; the salary range and the duration are checked on the values after the patch. */
    private void checkPatchedRules(Job job, JobPatchRequest patch) {
        Map<String, String> errors = new LinkedHashMap<>();
        if (patch.has("applicationDeadline")) {
            checkDeadline(patch.applicationDeadline(), errors);
        }
        Integer salaryMin = patch.has("salaryMin") ? patch.salaryMin() : job.getSalaryMin();
        Integer salaryMax = patch.has("salaryMax") ? patch.salaryMax() : job.getSalaryMax();
        checkSalaryRange(salaryMin, salaryMax, errors);
        checkSchedule(patch.has("publishAt") ? patch.publishAt() : job.getPublishAt(),
                patch.has("applicationDeadline") ? patch.applicationDeadline() : job.getApplicationDeadline(), errors);
        if (patch.publishAt() != null) {
            if (job.getStatus() != JobStatus.DRAFT) {
                errors.put("publishAt", "Seul un brouillon peut être programmé");
            } else if (!patch.publishAt().isAfter(clock.instant()) && !patch.publishAt().equals(job.getPublishAt())) {
                errors.put("publishAt", "La date de publication doit être dans le futur");
            }
        }
        if (patch.hasText()) {
            checkSections(patchedSections(job, patch), errors);
        }
        if (patch.has("requiredSkills")) {
            checkMandatorySkill(patch.requiredSkills(), errors);
        }
        checkLanguages(patch.requiredLanguages(), errors);
        checkDuration(patch.has("contractType") ? patch.contractType() : job.getContractType(),
                patch.has("durationMonths") ? patch.durationMonths() : job.getDurationMonths(), errors);
        if (!errors.isEmpty()) {
            throw new RequestValidationException(errors);
        }
    }

    /** The concatenation is stored in {@code description}, limited to 20000 characters like the sections. */
    private static void checkSections(JobSections sections, Map<String, String> errors) {
        if (sections.description().length() > DESCRIPTION_MAX) {
            errors.put("missions", "L'offre complète (missions, profil, ce que nous offrons) ne doit pas dépasser "
                    + DESCRIPTION_MAX + " caractères");
        }
    }

    private static void checkMandatorySkill(List<JobSkillRequest> skills, Map<String, String> errors) {
        if (!JobSkillRequest.anyMandatory(skills)) {
            errors.put("requiredSkills", "Au moins une compétence doit être obligatoire");
        }
    }

    private static void checkDuration(ContractType contractType, Integer durationMonths, Map<String, String> errors) {
        if (durationMonths != null && !contractType.isFixedTerm()) {
            errors.put("durationMonths", "La durée ne concerne que les CDD, les stages et les alternances");
        }
    }

    private static void checkLanguages(List<JobLanguageRequest> languages, Map<String, String> errors) {
        if (JobLanguageRequest.anyDuplicate(languages)) {
            errors.put("requiredLanguages", "Chaque langue ne peut être demandée qu'une fois");
        }
    }

    /**
     * Sections of the offer once the patch is applied. A {@code description} sent without
     * {@code missions} (clients predating BE-JOB-17) replaces the missions.
     */
    private static JobSections patchedSections(Job job, JobPatchRequest patch) {
        JobSections current = JobSections.of(job);
        String missions = current.missions();
        if (patch.has("missions")) {
            missions = patch.missions();
        } else if (patch.has("description")) {
            missions = patch.description();
        }
        return new JobSections(missions,
                patch.has("profile") ? patch.profile() : current.profile(),
                patch.has("offer") ? patch.offer() : current.offer());
    }

    /** Offer of the company that may still change: 409 once closed or moderated. */
    Job editableJob(UUID jobId, UUID companyId) {
        Job job = ownedJob(jobId, companyId);
        if (job.getStatus() == JobStatus.CLOSED || job.getStatus() == JobStatus.MODERATED) {
            throw new ApiException(HttpStatus.CONFLICT,
                    "Une offre clôturée ou retirée par modération ne peut plus être modifiée");
        }
        return job;
    }

    Job ownedJob(UUID jobId, UUID companyId) {
        Job job = jobRepository.findById(jobId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable"));
        if (!companyId.equals(job.getCompanyId())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette offre appartient à une autre entreprise");
        }
        return job;
    }

    /**
     * @return true if title, text sections or skills changed. A new weight or mandatory flag counts:
     * it bumps {@code updatedAt}, which invalidates the match scores cached by application-service.
     */
    private boolean applyAnalysedContent(Job job, JobPatchRequest patch) {
        boolean changed = false;
        if (patch.has("title") && !patch.title().equals(job.getTitle())) {
            job.setTitle(patch.title());
            changed = true;
        }
        if (patch.hasText()) {
            JobSections next = patchedSections(job, patch);
            if (!next.equals(JobSections.of(job))) {
                next.applyTo(job);
                changed = true;
            }
        }
        if (patch.has("requiredSkills")) {
            // Compared as plain normalized lists: Hibernate's collection wrapper has identity equality,
            // and rows written before BE-JOB-18 have no flag nor weight.
            List<JobSkill> next = JobSkillRequest.toSkills(patch.requiredSkills());
            List<JobSkill> current = job.getRequiredSkills().stream().map(JobSkill::normalized).toList();
            if (!next.equals(current)) {
                job.setRequiredSkills(new ArrayList<>(next));
                changed = true;
            }
        }
        return changed;
    }

    private static String nameOf(JobCategory category) {
        return category == null ? null : category.name();
    }

    private static List<String> orEmpty(List<String> labels) {
        return labels == null ? List.of() : labels;
    }

    /** Replaces the content of a stored collection; untouched (no SQL) when both lists hold the same elements. */
    private static <T> boolean replaceIfChanged(List<T> stored, List<T> next) {
        if (List.copyOf(stored).equals(next)) {
            return false;
        }
        stored.clear();
        stored.addAll(next);
        return true;
    }

    /**
     * BE-COMP-13: location of the site chosen by the patch, asked to user-service outside of the transaction.
     * Null when the patch chooses none, or repeats the site and the location of the offer: these stay valid
     * even if the site was deleted since.
     */
    private String locationOfNewSite(UUID jobId, UUID companyId, JobPatchRequest patch) {
        if (patch.siteId() == null) {
            return null;
        }
        Job job = editableJob(jobId, companyId);
        boolean unchanged = patch.siteId().equals(job.getSiteId())
                && (!patch.has("location") || patch.location().equals(job.getLocation()));
        return unchanged ? null : recruiterCompanies.locationOfSite(companyId, patch.siteId());
    }

    /** A site gives its location; a location typed instead forgets the site. */
    private static boolean applyPlace(Job job, JobPatchRequest patch, String siteLocation) {
        UUID site = job.getSiteId();
        String location = job.getLocation();
        if (siteLocation != null) {
            site = patch.siteId();
            location = siteLocation;
        } else if (patch.siteId() == null) {
            if (patch.has("location") && !patch.location().equals(location)) {
                location = patch.location();
                site = null;
            }
            if (patch.has("siteId")) {
                site = null;
            }
        }
        if (Objects.equals(site, job.getSiteId()) && Objects.equals(location, job.getLocation())) {
            return false;
        }
        job.setSiteId(site);
        job.setLocation(location);
        return true;
    }

    private boolean applyDetails(Job job, JobPatchRequest patch) {
        boolean changed = false;
        if (patch.has("experienceLevel") && !Objects.equals(patch.experienceLevel(), job.getExperienceLevel())) {
            job.setExperienceLevel(patch.experienceLevel());
            changed = true;
        }
        if (patch.has("contractType") && !Objects.equals(patch.contractType(), job.getContractType())) {
            job.setContractType(patch.contractType());
            changed = true;
        }
        if (patch.has("workMode") && !Objects.equals(patch.workMode(), job.getWorkMode())) {
            job.setWorkMode(patch.workMode());
            changed = true;
        }
        if (patch.has("salaryMin") && !Objects.equals(patch.salaryMin(), job.getSalaryMin())) {
            job.setSalaryMin(patch.salaryMin());
            changed = true;
        }
        if (patch.has("salaryMax") && !Objects.equals(patch.salaryMax(), job.getSalaryMax())) {
            job.setSalaryMax(patch.salaryMax());
            changed = true;
        }
        if (patch.has("applicationDeadline") && !Objects.equals(patch.applicationDeadline(), job.getApplicationDeadline())) {
            job.setApplicationDeadline(patch.applicationDeadline());
            changed = true;
        }
        if (patch.has("positions") && !Objects.equals(patch.positions(), job.getPositions())) {
            job.setPositions(patch.positions());
            changed = true;
        }
        if (patch.has("requiredLanguages")) {
            changed |= replaceIfChanged(job.getRequiredLanguages(),
                    JobLanguageRequest.toLanguages(patch.requiredLanguages()));
        }
        if (patch.has("minEducation") && patch.minEducation() != job.getMinEducation()) {
            job.setMinEducation(patch.minEducation());
            changed = true;
        }
        if (patch.has("startDate") && !Objects.equals(patch.startDate(), job.getStartDate())) {
            job.setStartDate(patch.startDate());
            changed = true;
        }
        if (patch.has("durationMonths") && !Objects.equals(patch.durationMonths(), job.getDurationMonths())) {
            job.setDurationMonths(patch.durationMonths());
            changed = true;
        }
        if (patch.has("recruitmentSteps")) {
            changed |= replaceIfChanged(job.getRecruitmentSteps(),
                    RecruitmentStepRequest.toSteps(patch.recruitmentSteps()));
        }
        if (patch.has("category") && !Objects.equals(nameOf(patch.category()), job.getCategory())) {
            job.setCategory(nameOf(patch.category()));
            changed = true;
        }
        if (patch.has("tags")) {
            changed |= replaceIfChanged(job.getTags(), orEmpty(patch.tags()));
        }
        if (patch.has("benefits")) {
            changed |= replaceIfChanged(job.getBenefits(), orEmpty(patch.benefits()));
        }
        if (patch.has("anonymous") && !patch.anonymous().equals(Boolean.TRUE.equals(job.getAnonymous()))) {
            job.setAnonymous(patch.anonymous());
            changed = true;
        }
        if (patch.has("screeningQuestions")) {
            List<ScreeningQuestion> next = ScreeningQuestionRequest.toQuestions(patch.screeningQuestions());
            if (!next.equals(job.questions())) {
                job.setScreeningQuestions(next);
                changed = true;
            }
        }
        if (patch.has("contactRecruiterId") && !Objects.equals(patch.contactRecruiterId(), job.getContactRecruiterId())) {
            job.setContactRecruiterId(patch.contactRecruiterId());
            changed = true;
        }
        if (patch.has("publishAt") && !Objects.equals(patch.publishAt(), job.getPublishAt())) {
            job.setPublishAt(patch.publishAt());
            changed = true;
        }
        return changed;
    }
}
