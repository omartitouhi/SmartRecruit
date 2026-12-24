package com.smartrecruit.job.client;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.smartrecruit.job.model.JobLanguage;
import com.smartrecruit.job.model.JobSkill;
import com.smartrecruit.job.security.InternalIdentityVerifier;
import com.smartrecruit.job.service.JobAnalysisRequested;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import java.time.Clock;
import java.util.List;
import java.util.UUID;

/**
 * {@code POST /api/v1/ai/job-analysis/analyze} of ai-service (AI-JOB-01): asks the AI to analyze an
 * offer so it can be matched against CVs. The result is kept by ai-service, job-service ignores it.
 * BE-JOB-17: the three sections are sent along with their concatenation ({@code description}).
 * AI-MATCH-05: the structured skills (weight, mandatory, minimum level) replace the skills found in
 * the text. AI-REC-05: contract, work mode, city and salary are compared with candidate preferences.
 * BE-JOB-19: the required languages and minimum education are part of what the CV is scored on.
 */
@Component
public class AiJobAnalysisClient {

    record Skill(String name, boolean mandatory, int weight, Integer minLevel) {
        static Skill of(JobSkill skill) {
            return new Skill(skill.getName(), skill.isMandatory(), skill.effectiveWeight(), skill.getMinLevel());
        }
    }

    record Language(String language, String minLevel) {
        static Language of(JobLanguage language) {
            return new Language(language.getLanguage(), language.getMinLevel().name());
        }
    }

    /** The last two are left out of the body when the offer does not ask for them (BE-JOB-19). */
    record AnalyzeRequest(UUID jobId, String title, String description, String missions, String profile,
                          String offer, List<Skill> requiredSkills, String contractType, String workMode,
                          String location, Integer salaryMin, Integer salaryMax,
                          @JsonInclude(JsonInclude.Include.NON_EMPTY) List<Language> requiredLanguages,
                          @JsonInclude(JsonInclude.Include.NON_EMPTY) String minEducation) {
    }

    private final RestClient client;

    public AiJobAnalysisClient(ServiceEndpointsProperties endpoints, InternalIdentityVerifier signer, Clock clock) {
        this.client = ServiceRestClients.create(endpoints.aiServiceUri(), signer, clock);
    }

    /** @throws org.springframework.web.client.RestClientException if ai-service fails or is unreachable */
    public void analyze(JobAnalysisRequested job) {
        client.post()
                .uri("/api/v1/ai/job-analysis/analyze")
                .body(body(job))
                .retrieve()
                .toBodilessEntity();
    }

    /** What ai-service needs about the offer, also sent through RabbitMQ (BE-OPS-13). */
    public Object body(JobAnalysisRequested job) {
        var sections = job.sections();
        var facts = job.facts();
        List<Skill> skills = job.skills() == null || job.skills().isEmpty() ? null
                : job.skills().stream().map(Skill::of).toList();
        return new AnalyzeRequest(job.jobId(), job.title(), sections.description(), sections.missions(),
                sections.profile(), sections.offer(), skills,
                facts == null || facts.contractType() == null ? null : facts.contractType().name(),
                facts == null || facts.workMode() == null ? null : facts.workMode().name(),
                facts == null ? null : facts.location(),
                facts == null ? null : facts.salaryMin(), facts == null ? null : facts.salaryMax(),
                job.languages().stream().map(Language::of).toList(),
                job.minEducation() == null ? null : job.minEducation().name());
    }
}
