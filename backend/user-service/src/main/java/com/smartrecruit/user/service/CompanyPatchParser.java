package com.smartrecruit.user.service;

import com.smartrecruit.user.ai.SkillCatalogueClient;
import com.smartrecruit.user.dto.CompanyPatchRequest;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.exception.RequestValidationException;
import jakarta.validation.ConstraintViolation;
import jakarta.validation.Validator;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Clock;
import java.time.Year;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;

/**
 * Turns a raw company POST or PATCH body into a validated {@link CompanyPatchRequest}; the raw JSON is needed
 * to know which keys were sent (same approach as {@link CandidateProfilePatchParser}). Technologies take the
 * spelling of the skills catalogue (BE-COMP-16).
 */
@Component
@RequiredArgsConstructor
public class CompanyPatchParser {

    private final ObjectMapper objectMapper;
    private final Validator validator;
    private final SkillCatalogueClient skillCatalogue;
    private final Clock clock;

    /** Body of a creation (BE-COMP-01): the mandatory fields must be there. */
    public CompanyPatchRequest parseNew(JsonNode body) {
        return parse(body, true);
    }

    public CompanyPatchRequest parse(JsonNode body) {
        return parse(body, false);
    }

    private CompanyPatchRequest parse(JsonNode body, boolean creation) {
        if (body == null || !body.isObject()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Le corps de la requête doit être un objet JSON");
        }
        Set<String> present = body.propertyNames().stream().collect(Collectors.toSet());

        CompanyPatchRequest request;
        try {
            request = objectMapper.treeToValue(body, CompanyPatchRequest.class).withPresentFields(present);
        } catch (JacksonException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Corps de requête illisible ou mal formé");
        }

        Map<String, String> errors = new TreeMap<>();
        for (String field : CompanyPatchRequest.MANDATORY_FIELDS) {
            if (present.contains(field) ? body.get(field).isNull() : creation) {
                errors.put(field, "Ce champ est obligatoire et ne peut pas être supprimé");
            }
        }
        for (ConstraintViolation<CompanyPatchRequest> violation : validator.validate(request)) {
            // benefits[0].<list element> → benefits[0], same names as @Valid binding errors
            errors.putIfAbsent(violation.getPropertyPath().toString().replace(".<list element>", ""), violation.getMessage());
        }
        if (request.foundedYear() != null && request.foundedYear() > Year.now(clock).getValue()) {
            errors.putIfAbsent("foundedYear", "L'année de création ne peut pas être dans le futur");
        }
        if (present.contains("slug") && request.slug() == null) {
            errors.putIfAbsent("slug", "Ce champ est obligatoire et ne peut pas être supprimé");
        }
        checkSocialLinks(request.socialLinks(), errors);
        if (!errors.isEmpty()) {
            throw new RequestValidationException(new LinkedHashMap<>(errors));
        }
        return request.technologies() == null ? request
                : request.withTechnologies(skillCatalogue.canonical(request.technologies()));
    }

    /** Errors are named {@code socialLinks.linkedin}; an empty address removes the network. */
    private static void checkSocialLinks(Map<String, String> links, Map<String, String> errors) {
        if (links == null) {
            return;
        }
        links.forEach((network, url) -> {
            if (!CompanyPatchRequest.NETWORKS.contains(network)) {
                errors.put("socialLinks." + network, "Réseau social inconnu");
            } else if (url != null && !url.isBlank()
                    && (url.length() > 300 || !url.strip().matches(CompanyPatchRequest.HTTPS))) {
                errors.put("socialLinks." + network, "L'adresse doit commencer par https:// et tenir en 300 caractères");
            }
        });
    }
}
