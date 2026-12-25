package com.smartrecruit.application.offer;

import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.client.CompanyDirectoryClient.CompanySummary;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.offer.OfferDtos.TemplateRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.util.List;
import java.util.UUID;

/** Letters and checklist of a company, shared by its members (BE-OFFER-01, BE-OFFER-04). */
@Service
@RequiredArgsConstructor
class OfferTemplateService {

    private static final int MAX_TEMPLATES = 30;

    private final OfferTemplateRepository templates;
    private final OnboardingTemplateRepository checklists;
    private final CompanyDirectoryClient companies;
    private final Clock clock;

    List<OfferTemplate> list(UUID recruiterId) {
        return templates.findByCompanyIdOrderByNameAsc(companyOf(recruiterId).id());
    }

    OfferTemplate create(UUID recruiterId, TemplateRequest request) {
        UUID companyId = companyOf(recruiterId).id();
        if (templates.countByCompanyId(companyId) >= MAX_TEMPLATES) {
            throw new ApiException(HttpStatus.CONFLICT, "Une entreprise a " + MAX_TEMPLATES + " modèles au plus");
        }
        return store(OfferTemplate.builder().id(UUID.randomUUID()).companyId(companyId).build(), request);
    }

    OfferTemplate update(UUID recruiterId, UUID id, TemplateRequest request) {
        return store(owned(recruiterId, id), request);
    }

    void delete(UUID recruiterId, UUID id) {
        templates.delete(owned(recruiterId, id));
    }

    List<OnboardingTemplate.Item> checklist(UUID recruiterId) {
        return checklistOf(companyOf(recruiterId).id());
    }

    List<OnboardingTemplate.Item> checklistOf(UUID companyId) {
        return checklists.findById(companyId).map(OnboardingTemplate::getItems).orElse(OnboardingTemplate.STANDARD);
    }

    /** 403 for a member who is not an owner: it applies to every arrival. 400 for an assignee of another company. */
    List<OnboardingTemplate.Item> saveChecklist(UUID recruiterId, List<OnboardingTemplate.Item> items) {
        CompanySummary company = companyOf(recruiterId);
        if (!company.isOwner()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Seul un propriétaire de l'entreprise peut changer la liste d'arrivée");
        }
        if (items.stream().anyMatch(item -> item.assigneeId() != null)) {
            List<UUID> members = companies.members(company.id());
            if (items.stream().anyMatch(item -> item.assigneeId() != null && !members.contains(item.assigneeId()))) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Une tâche est confiée à une personne qui n'est pas dans l'entreprise");
            }
        }
        List<OnboardingTemplate.Item> kept = items.stream().map(item -> {
            boolean forCandidate = item.forCandidate() || item.kind() == OnboardingItem.Kind.DOCUMENT;
            return new OnboardingTemplate.Item(item.kind(), item.title().strip(), item.description(), forCandidate,
                    forCandidate ? null : item.assigneeId(), item.dueDays());
        }).toList();
        checklists.save(new OnboardingTemplate(company.id(), kept, clock.instant()));
        return kept;
    }

    private OfferTemplate store(OfferTemplate template, TemplateRequest request) {
        template.setName(request.name().strip());
        template.setContent(request.content().strip());
        template.setUpdatedAt(clock.instant());
        return templates.save(template);
    }

    /** 404 for the template of another company, so that its existence is not revealed. */
    private OfferTemplate owned(UUID recruiterId, UUID id) {
        return templates.findByIdAndCompanyId(id, companyOf(recruiterId).id())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Modèle introuvable"));
    }

    private CompanySummary companyOf(UUID recruiterId) {
        return companies.findByMember(recruiterId)
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Rejoignez d'abord une entreprise"));
    }
}
