package com.smartrecruit.job.dto;

import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.EducationLevel;
import com.smartrecruit.job.model.ExperienceLevel;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobSections;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.model.ScreeningQuestion;
import com.smartrecruit.job.model.WorkMode;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

@Getter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class JobResponse {

    private UUID id;
    private UUID companyId;
    private String title;
    /** Concatenation of the sections, kept for older clients (BE-JOB-17). */
    private String description;
    /** BE-JOB-17: never null; an offer created before the sections exposes its description here. */
    private String missions;
    private String profile;
    private String offer;
    /** BE-JOB-18: mandatory and desired skills with their weight. */
    private List<JobSkillResponse> requiredSkills;
    private ExperienceLevel experienceLevel;
    private ContractType contractType;
    private String location;
    /** BE-COMP-13: site of the company the location comes from, or null. */
    private UUID siteId;
    private JobStatus status;
    private Instant publishedAt;
    private Instant updatedAt;
    /** Only shown to the owning company and admins; null for everybody else. */
    private String moderationReason;
    /** EXT-JOB-01: never null, ON_SITE for offers created before the field existed. */
    private WorkMode workMode;
    private Integer salaryMin;
    private Integer salaryMax;
    private LocalDate applicationDeadline;
    /** EXT-JOB-01: never null, 1 for offers created before the field existed. */
    private Integer positions;
    /** BE-JOB-19: never null, empty when the offer asks for no language. */
    private List<JobLanguageResponse> requiredLanguages;
    private EducationLevel minEducation;
    private LocalDate startDate;
    /** BE-JOB-20: in months, always null for a CDI or a FREELANCE offer. */
    private Integer durationMonths;
    /** BE-JOB-21: never null, in order. */
    private List<RecruitmentStepResponse> recruitmentSteps;
    /** BE-JOB-22: name of a {@link com.smartrecruit.job.model.JobCategory}, or null. */
    private String category;
    /** BE-JOB-22: never null. */
    private List<String> tags;
    /** BE-JOB-23: the offer's own benefits, never null; empty = those of the company apply. */
    private List<String> benefits;
    /** BE-JOB-23: where to read the cover image, null without one. */
    private String coverUrl;

    /** BE-APP-09: candidates stay anonymous until the interview. */
    private boolean anonymous;

    /** BE-JOB-09: never null; the expected answers are only given to the owning company. */
    private List<ScreeningQuestion> screeningQuestions;

    /** BE-JOB-16: recruiter to turn to, see {@code GET /api/v1/users/recruiters/{id}}; null when none was chosen. */
    private UUID contactRecruiterId;

    /** BE-JOB-14: planned publication of a draft. */
    private Instant publishAt;

    /** BE-JOB-15: the draft waits for an owner of the company. */
    private boolean pendingApproval;

    /** BE-JOB-15: why an owner refused the offer, only for the company and admins. */
    private String approvalRefusal;

    /** This answer as anyone but the company may read it, once the offer is published. */
    public JobResponse withoutExpectedAnswers() {
        screeningQuestions = screeningQuestions.stream().map(ScreeningQuestion::withoutExpectedAnswer).toList();
        return this;
    }

    /** Public view of the offer: without the moderation reason nor the expected answers. */
    public static JobResponse from(Job job) {
        return from(job, false);
    }

    /** @param forTeam true for the owning company and admins */
    public static JobResponse from(Job job, boolean forTeam) {
        JobSections sections = JobSections.of(job);
        return JobResponse.builder()
                .id(job.getId())
                .companyId(job.getCompanyId())
                .title(job.getTitle())
                .description(job.getDescription())
                .missions(sections.missions())
                .profile(sections.profile())
                .offer(sections.offer())
                .requiredSkills(job.getRequiredSkills().stream().map(JobSkillResponse::from).toList())
                .experienceLevel(job.getExperienceLevel())
                .contractType(job.getContractType())
                .location(job.getLocation())
                .siteId(job.getSiteId())
                .status(job.getStatus())
                .publishedAt(job.getPublishedAt())
                .updatedAt(job.getUpdatedAt())
                .moderationReason(forTeam ? job.getModerationReason() : null)
                .workMode(job.getWorkMode() == null ? WorkMode.ON_SITE : job.getWorkMode())
                .salaryMin(job.getSalaryMin())
                .salaryMax(job.getSalaryMax())
                .applicationDeadline(job.getApplicationDeadline())
                .positions(job.getPositions() == null ? 1 : job.getPositions())
                .requiredLanguages(job.getRequiredLanguages().stream().map(JobLanguageResponse::from).toList())
                .minEducation(job.getMinEducation())
                .startDate(job.getStartDate())
                .durationMonths(job.getDurationMonths())
                .recruitmentSteps(job.getRecruitmentSteps().stream().map(RecruitmentStepResponse::from).toList())
                .category(job.getCategory())
                .tags(List.copyOf(job.getTags()))
                .benefits(List.copyOf(job.getBenefits()))
                .coverUrl(job.getCoverVersion() == null ? null
                        : "/api/v1/jobs/%s/cover?v=%d".formatted(job.getId(), job.getCoverVersion()))
                .anonymous(Boolean.TRUE.equals(job.getAnonymous()))
                .screeningQuestions(forTeam ? job.questions()
                        : job.questions().stream().map(ScreeningQuestion::withoutExpectedAnswer).toList())
                .contactRecruiterId(job.getContactRecruiterId())
                .publishAt(job.getPublishAt())
                .pendingApproval(job.getApprovalRequestedAt() != null)
                .approvalRefusal(forTeam ? job.getApprovalRefusal() : null)
                .build();
    }
}
