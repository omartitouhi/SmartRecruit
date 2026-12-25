package com.smartrecruit.application.service;

import com.smartrecruit.application.client.AuditClient;
import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.application.client.JobDirectoryClient;
import com.smartrecruit.application.client.JobDirectoryClient.JobSummary;
import com.smartrecruit.application.dto.PipelineDtos.PipelineRequest;
import com.smartrecruit.application.dto.PipelineDtos.RuleRequest;
import com.smartrecruit.application.dto.PipelineDtos.StageRequest;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.Application;
import com.smartrecruit.application.model.ApplicationStatus;
import com.smartrecruit.application.model.Pipeline;
import com.smartrecruit.application.model.PipelineRule;
import com.smartrecruit.application.model.PipelineStage;
import com.smartrecruit.application.repository.ApplicationRepository;
import com.smartrecruit.application.repository.PipelineRepository;
import com.smartrecruit.application.security.AuthenticatedUser;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import java.time.Clock;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

/**
 * BE-PIPE-01: the stages of an offer are its own ones, else the default ones of its company, else the standard ones.
 * Applications keep a status; a stage only details IN_REVIEW and INTERVIEW, so everything built on statuses still holds.
 */
@Service
@RequiredArgsConstructor
public class PipelineService {

    private static final Set<ApplicationStatus> PHASES = Set.of(ApplicationStatus.IN_REVIEW, ApplicationStatus.INTERVIEW);

    private final PipelineRepository pipelines;
    private final ApplicationRepository applications;
    private final CompanyDirectoryClient companies;
    private final JobDirectoryClient jobs;
    private final AuditClient audit;
    private final TransactionTemplate transaction;
    private final Clock clock;

    public Pipeline of(UUID companyId, UUID jobId) {
        return pipelines.findById(jobId).or(() -> pipelines.findById(companyId)).orElseGet(() -> Pipeline.standard(companyId));
    }

    public Pipeline ofCompany(UUID recruiterId) {
        UUID companyId = companyOf(recruiterId).id();
        return pipelines.findById(companyId).orElseGet(() -> Pipeline.standard(companyId));
    }

    /** 404 unknown offer, 403 for a recruiter of another company; an admin sees every offer. */
    public Pipeline ofJob(AuthenticatedUser user, UUID jobId) {
        return of("ADMIN".equals(user.role()) ? job(jobId).companyId() : ownJob(user.id(), jobId), jobId);
    }

    /** Owners only: it applies to every offer without its own pipeline. */
    public Pipeline saveDefault(UUID recruiterId, PipelineRequest request) {
        CompanySummary company = companyOf(recruiterId);
        if (!company.isOwner()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Seul un propriétaire de l'entreprise peut changer son pipeline par défaut");
        }
        return save(recruiterId, company.id(), null, request);
    }

    public Pipeline saveForJob(UUID recruiterId, UUID jobId, PipelineRequest request) {
        return save(recruiterId, ownJob(recruiterId, jobId), jobId, request);
    }

    /** Back to the default pipeline of the company; idempotent. 409 while a candidate is in a stage it does not have. */
    public Pipeline resetJob(UUID recruiterId, UUID jobId) {
        UUID companyId = ownJob(recruiterId, jobId);
        return transaction.execute(status -> {
            Optional<Pipeline> own = pipelines.findById(jobId);
            Pipeline fallback = pipelines.findById(companyId).orElseGet(() -> Pipeline.standard(companyId));
            own.ifPresent(current -> {
                keepPlaces(current, fallback, ofJob(jobId));
                pipelines.delete(current);
                audit.record(recruiterId, "PIPELINE_UPDATED", "JOB", jobId);
            });
            return fallback;
        });
    }

    private Pipeline save(UUID recruiterId, UUID companyId, UUID jobId, PipelineRequest request) {
        Set<UUID> members = request.stages().stream().allMatch(stage -> stage.interviewers() == null || stage.interviewers().isEmpty())
                ? Set.of() : Set.copyOf(companies.members(companyId));
        return transaction.execute(status -> {
            UUID id = jobId == null ? companyId : jobId;
            Pipeline current = jobId == null ? pipelines.findById(companyId).orElseGet(() -> Pipeline.standard(companyId))
                    : of(companyId, jobId);
            List<PipelineStage> stages = stages(request.stages(), current, members);
            Pipeline next = Pipeline.builder().id(id).companyId(companyId).jobId(jobId).stages(stages)
                    .rules(rules(request.rules(), stages)).updatedBy(recruiterId).updatedAt(clock.instant()).build();
            keepPlaces(current, next, jobId == null ? followingDefault(companyId) : ofJob(jobId));
            Pipeline saved = pipelines.save(next);
            audit.record(recruiterId, "PIPELINE_UPDATED", jobId == null ? "COMPANY" : "JOB", id);
            return saved;
        });
    }

    private static List<PipelineStage> stages(List<StageRequest> requested, Pipeline current, Set<UUID> members) {
        List<PipelineStage> stages = new ArrayList<>();
        Set<String> names = new HashSet<>();
        Set<UUID> ids = new HashSet<>();
        for (StageRequest stage : requested) {
            String name = stage.name().strip();
            if (!PHASES.contains(stage.phase())) {
                throw invalid("Une étape correspond à IN_REVIEW ou INTERVIEW");
            }
            if (!names.add(name.toLowerCase(Locale.ROOT))) {
                throw invalid("Deux étapes portent le nom « " + name + " »");
            }
            if (!stages.isEmpty() && stages.getLast().phase() == ApplicationStatus.INTERVIEW && stage.phase() == ApplicationStatus.IN_REVIEW) {
                throw invalid("Les étapes d'examen viennent avant les étapes d'entretien");
            }
            List<String> criteria = stage.criteria() == null ? List.of() : stage.criteria().stream().map(String::strip).toList();
            if (criteria.stream().map(criterion -> criterion.toLowerCase(Locale.ROOT)).distinct().count() != criteria.size()) {
                throw invalid("L'étape « " + name + " » a deux fois le même critère");
            }
            List<UUID> interviewers = stage.interviewers() == null ? List.of() : stage.interviewers().stream().distinct().toList();
            if (!members.containsAll(interviewers)) {
                throw invalid("Un intervenant de l'étape « " + name + " » ne fait pas partie de l'entreprise");
            }
            // Only an id of the current pipeline is kept: any other one could belong to someone else.
            UUID id = stage.id() != null && current.stage(stage.id()).isPresent() && ids.add(stage.id()) ? stage.id() : UUID.randomUUID();
            stages.add(new PipelineStage(id, name, stage.phase(), criteria, interviewers));
        }
        for (ApplicationStatus phase : PHASES) {
            if (stages.stream().noneMatch(stage -> stage.phase() == phase)) {
                throw invalid("Gardez au moins une étape d'examen et une étape d'entretien");
            }
        }
        return stages;
    }

    private static List<PipelineRule> rules(List<RuleRequest> requested, List<PipelineStage> stages) {
        if (requested == null) {
            return List.of();
        }
        if (requested.stream().map(RuleRequest::trigger).distinct().count() != requested.size()) {
            throw invalid("Une règle au plus par déclencheur");
        }
        return requested.stream().map(rule -> {
            if (rule.targetStage() < 0 || rule.targetStage() >= stages.size()) {
                throw invalid("Une règle vise une étape qui n'existe pas");
            }
            return new PipelineRule(rule.trigger(), stages.get(rule.targetStage()).id(), ApplicationService.blankToNull(rule.message()));
        }).toList();
    }

    /** 409 if a stage with candidates disappears or changes phase; the others are written down, whatever their new order. */
    private static void keepPlaces(Pipeline current, Pipeline next, List<Application> affected) {
        for (Application application : affected) {
            current.stageOf(application).ifPresent(stage -> {
                if (next.stage(stage.id()).filter(kept -> kept.phase() == stage.phase()).isEmpty()) {
                    throw new ApiException(HttpStatus.CONFLICT, "Des candidats sont à l'étape « " + stage.name()
                            + " » : déplacez-les avant de la supprimer ou d'en changer le type");
                }
                application.setStageId(stage.id());
            });
        }
    }

    private List<Application> ofJob(UUID jobId) {
        return applications.findByJobIdAndStatusIn(jobId, PHASES);
    }

    private List<Application> followingDefault(UUID companyId) {
        Set<UUID> own = pipelines.findByCompanyIdAndJobIdNotNull(companyId).stream().map(Pipeline::getJobId).collect(Collectors.toSet());
        return applications.findByCompanyIdAndStatusIn(companyId, PHASES).stream()
                .filter(application -> !own.contains(application.getJobId())).toList();
    }

    private JobSummary job(UUID jobId) {
        return jobs.find(jobId).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable"));
    }

    /** @return the company of the offer */
    private UUID ownJob(UUID recruiterId, UUID jobId) {
        UUID companyId = job(jobId).companyId();
        if (companies.findByMember(recruiterId).filter(company -> company.id().equals(companyId)).isEmpty()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette offre n'appartient pas à votre entreprise");
        }
        return companyId;
    }

    private CompanySummary companyOf(UUID recruiterId) {
        return companies.findByMember(recruiterId)
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Rejoignez d'abord une entreprise"));
    }

    private static ApiException invalid(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, message);
    }
}
