package com.smartrecruit.user.dto;

import java.util.List;
import java.util.UUID;

import com.smartrecruit.user.model.Company;

/** Photo of the company page and where to read it, without a token (BE-COMP-15). */
public record CompanyPhotoResponse(UUID id, String url) {

    /** Photos of the company in the order chosen by its recruiters. */
    public static List<CompanyPhotoResponse> of(Company company) {
        return company.getPhotoIds().stream()
                .map(id -> new CompanyPhotoResponse(id, "/api/v1/users/companies/%s/photos/%s".formatted(company.getId(), id)))
                .toList();
    }
}
