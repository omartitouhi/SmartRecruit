package com.smartrecruit.application.service;

import com.smartrecruit.application.client.CompanyDirectoryClient;
import com.smartrecruit.application.dto.MessageDtos.TemplateRequest;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.MessageTemplate;
import com.smartrecruit.application.repository.MessageTemplateRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.time.Clock;
import java.util.List;
import java.util.UUID;

/** BE-COMP-04: message templates, shared by the members of a company. */
@Service
@RequiredArgsConstructor
public class MessageTemplateService {

    private static final int MAX_TEMPLATES = 50;

    private final MessageTemplateRepository templates;
    private final CompanyDirectoryClient companies;
    private final Clock clock;

    public List<MessageTemplate> list(UUID recruiterId) {
        return templates.findByCompanyIdOrderByNameAsc(companyOf(recruiterId));
    }

    public MessageTemplate create(UUID recruiterId, TemplateRequest request) {
        UUID companyId = companyOf(recruiterId);
        if (templates.countByCompanyId(companyId) >= MAX_TEMPLATES) {
            throw new ApiException(HttpStatus.CONFLICT, "Une entreprise a " + MAX_TEMPLATES + " modèles au plus");
        }
        return store(MessageTemplate.builder().id(UUID.randomUUID()).companyId(companyId).build(), request);
    }

    public MessageTemplate update(UUID recruiterId, UUID id, TemplateRequest request) {
        return store(owned(recruiterId, id), request);
    }

    public void delete(UUID recruiterId, UUID id) {
        templates.delete(owned(recruiterId, id));
    }

    private MessageTemplate store(MessageTemplate template, TemplateRequest request) {
        template.setName(request.name().strip());
        template.setContent(request.content().strip());
        template.setUpdatedAt(clock.instant());
        return templates.save(template);
    }

    /** 404 for the template of another company, so that its existence is not revealed. */
    private MessageTemplate owned(UUID recruiterId, UUID id) {
        return templates.findByIdAndCompanyId(id, companyOf(recruiterId))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Modèle introuvable"));
    }

    private UUID companyOf(UUID recruiterId) {
        return companies.findByMember(recruiterId).map(CompanyDirectoryClient.CompanySummary::id)
                .orElseThrow(() -> new ApiException(HttpStatus.FORBIDDEN, "Rejoignez d'abord une entreprise"));
    }
}
