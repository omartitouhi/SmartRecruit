package com.smartrecruit.job.controller;

import com.smartrecruit.job.dto.JobResponse;
import com.smartrecruit.job.exception.ApiException;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobTemplate;
import com.smartrecruit.job.repository.JobRepository;
import com.smartrecruit.job.repository.JobTemplateRepository;
import com.smartrecruit.job.security.AuthenticatedUser;
import com.smartrecruit.job.service.RecruiterCompanies;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Offer templates of a company (BE-JOB-13): saved from an offer, used to pre-fill the form of a new one. */
@RestController
@RequestMapping("/api/v1/jobs")
@PreAuthorize("hasRole('RECRUITER')")
@RequiredArgsConstructor
public class JobTemplateController {

    static final int MAX_PER_COMPANY = 50;

    public record TemplateRequest(@NotBlank(message = "Le nom du modèle est obligatoire")
                                  @Size(max = 150, message = "Le nom ne doit pas dépasser 150 caractères") String name) {
    }

    /** {@code offer}: same shape as {@link JobResponse}. */
    public record TemplateResponse(UUID id, String name, JsonNode offer, Instant createdAt) {
    }

    private final JobTemplateRepository templates;
    private final JobRepository jobs;
    private final RecruiterCompanies recruiterCompanies;
    private final ObjectMapper objectMapper;
    private final Clock clock;

    @GetMapping("/templates")
    public List<TemplateResponse> list(@AuthenticationPrincipal AuthenticatedUser user) {
        return templates.findByCompanyIdOrderByNameAsc(recruiterCompanies.requireCompanyId(user.id())).stream()
                .map(this::response).toList();
    }

    @PostMapping("/{id}/template")
    @ResponseStatus(HttpStatus.CREATED)
    public TemplateResponse save(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                 @Valid @RequestBody TemplateRequest request) {
        UUID companyId = recruiterCompanies.requireCompanyId(user.id());
        Job job = jobs.findById(id).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Offre introuvable"));
        if (!companyId.equals(job.getCompanyId())) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Cette offre appartient à une autre entreprise");
        }
        if (templates.countByCompanyId(companyId) >= MAX_PER_COMPANY) {
            throw new ApiException(HttpStatus.CONFLICT, "Votre entreprise a déjà " + MAX_PER_COMPANY + " modèles : supprimez-en un");
        }
        return response(templates.save(new JobTemplate(UUID.randomUUID(), companyId, request.name().strip(),
                objectMapper.writeValueAsString(JobResponse.from(job, true)), user.id(), clock.instant())));
    }

    @DeleteMapping("/templates/{templateId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID templateId) {
        templates.delete(templates.findByIdAndCompanyId(templateId, recruiterCompanies.requireCompanyId(user.id()))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Modèle introuvable")));
    }

    private TemplateResponse response(JobTemplate template) {
        return new TemplateResponse(template.getId(), template.getName(), objectMapper.readTree(template.getContent()),
                template.getCreatedAt());
    }
}
